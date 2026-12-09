// X-Bot answers 403 {"error":"Origin not allowed"} when an Origin header
// reaches it, and the Dynamic client asks the worker to forward this page's
// Origin. Wrap fetch before the client is imported, so the wrapper is the one
// it calls, and drop those names from the forward list.
(function () {
  var nativeFetch = self.fetch.bind(self);

  function dropOrigin(list) {
    return list
      .split(",")
      .map(function (name) { return name.trim(); })
      .filter(function (name) {
        return name && name.toLowerCase() !== "origin" && name.toLowerCase() !== "referer";
      })
      .join(",");
  }

  // The Origin can arrive two ways: as a name to forward, or already inside
  // the serialised target headers. Strip it from both.
  function dropFromBare(headers) {
    var value = headers.get("x-bare-headers");
    if (!value) return;
    var parsed;
    try { parsed = JSON.parse(value); } catch (_) { return; }
    if (!parsed || typeof parsed !== "object") return;
    var changed = false;
    for (var key in parsed) {
      var lower = key.toLowerCase();
      if (lower === "origin" || lower === "referer" || lower === "host") {
        delete parsed[key];
        changed = true;
      }
    }
    if (changed) headers.set("x-bare-headers", JSON.stringify(parsed));
  }

  function cleanHeaders(headers) {
    if (!headers) return;
    if (typeof headers.get === "function" && typeof headers.set === "function") {
      var value = headers.get("x-bare-forward-headers");
      if (value) headers.set("x-bare-forward-headers", dropOrigin(value));
      dropFromBare(headers);
      return;
    }
    if (typeof headers === "object") {
      for (var key in headers) {
        if (key.toLowerCase() === "x-bare-forward-headers" && typeof headers[key] === "string") {
          headers[key] = dropOrigin(headers[key]);
        }
      }
    }
  }

  self.fetch = function (input, init) {
    if (init && init.headers) {
      try { cleanHeaders(init.headers); } catch (_) { /* leave it alone */ }
    }
    return nativeFetch(input, init);
  };
})();

importScripts("./config.js?v=9");
importScripts("./work/dynamic.config.js?v=9");
importScripts("./work/dynamic.worker.js?v=9");

const dynamic = new Dynamic();
const AUTH_CACHE = "xbot-gate-auth-v1";
const AUTH_KEY = "xbot-gate-unlocked";
const AUTH_TTL = 12 * 60 * 60 * 1000;
const ALLOWED_HOSTS = [
  "x-network.lol",
  "fonts.googleapis.com",
  "fonts.gstatic.com",
  "googletagmanager.com",
  "google-analytics.com",
  "doubleclick.net",
];

self.dynamic = dynamic;

self.addEventListener("install", () => {
  // Take the new proxy at once, so a fix never waits behind an old worker.
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([caches.delete("__dynamic$files"), self.clients.claim()])
  );
});

function encodeTarget(value) {
  return encodeURIComponent(
    value
      .split("")
      .map((character, index) =>
        index % 2
          ? String.fromCharCode(character.charCodeAt(0) ^ 2)
          : character
      )
      .join("")
  );
}

// Load the link guard in every proxied page, so links inside the frame go
// through the proxy and never to the raw site.
function withLinkGuard(html) {
  const base = self.__PRIVATE_KAHOOT_BASE__ || "/";
  const tag = '<script src="' + base + 'work/gate-links.js?v=3"></script>';
  if (html.includes(tag)) return html;

  const head = /<head(\s[^>]*)?>/i.exec(html);
  if (head) {
    const at = head.index + head[0].length;
    return html.slice(0, at) + tag + html.slice(at);
  }

  // No head: keep the doctype first, so the page does not fall into quirks mode.
  const doctype = /<!doctype[^>]*>/i.exec(html);
  if (doctype) {
    const at = doctype.index + doctype[0].length;
    return html.slice(0, at) + tag + html.slice(at);
  }
  return tag + html;
}

function rewriteTargetHtml(response) {
  const type = response.headers.get("content-type") || "";
  if (!type.toLowerCase().includes("text/html")) return response;

  return response.clone().text().then((html) => {
    const prefix = self.__dynamic$config.prefix;
    const body = /(?:x-network\.lol|kahoot\.it|kahoot\.com)/i.test(html)
      ? html.replace(
          /(src|href|action|data)=(["'])(https?:\/\/(?:[^"']*\.)?(?:x-network\.lol|kahoot\.it|kahoot\.com)(?:\/[^"']*)?)\2/gi,
          (match, attribute, quote, url) =>
            attribute + "=" + quote + prefix + encodeTarget(url) + quote
        )
      : html;

    const rewritten = withLinkGuard(body);

    const headers = new Headers(response.headers);
    headers.delete("content-length");
    // The body is text now, so a compressed header would be wrong.
    headers.delete("content-encoding");
    return new Response(rewritten, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  });
}

function allowedHost(value) {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return ALLOWED_HOSTS.some(
      (allowed) => host === allowed || host.endsWith("." + allowed)
    );
  } catch (_) {
    return false;
  }
}

async function requestedTarget(request) {
  const config = self.__dynamic$config;
  if (!config) return null;

  const url = new URL(request.url);
  if (!url.pathname.startsWith(config.prefix)) return null;

  const rest = url.pathname.slice(config.prefix.length);
  if (rest === "route") {
    if (request.method === "GET") return url.searchParams.get("url");
    if (request.method === "POST") {
      try {
        const form = await request.clone().formData();
        return form.get("url");
      } catch (_) {
        return null;
      }
    }
    return null;
  }
  if (!rest || rest.startsWith("caches/") || /%2f/i.test(rest)) return null;

  try {
    return dynamic.url.decode(rest);
  } catch (_) {
    return null;
  }
}

async function unlocked() {
  const cache = await caches.open(AUTH_CACHE);
  const response = await cache.match(AUTH_KEY);
  if (!response) return false;

  try {
    const state = await response.json();
    if (state.expires && state.expires > Date.now()) return true;
  } catch (_) {
    // Old or malformed state must not keep the gate open.
  }

  await cache.delete(AUTH_KEY);
  return false;
}

async function redirectDynamicAsset(event) {
  const config = self.__dynamic$config;
  const rewriter = self.__dynamic;
  if (!config || !rewriter || !rewriter.encoding) return null;

  const prefix = config.prefix;
  const url = new URL(event.request.url);
  if (!url.pathname.startsWith(prefix)) return null;

  const relative = url.pathname.slice(prefix.length);
  if (
    !relative ||
    relative === "route" ||
    relative.startsWith("caches/") ||
    /%2f/i.test(relative)
  ) {
    return null;
  }

  let referrer = event.request.referrer;
  if (!referrer && event.clientId) {
    const client = await self.clients.get(event.clientId);
    if (client) referrer = client.url;
  }
  if (!referrer) return null;

  let target;
  try {
    target = rewriter.url.decode(referrer);
  } catch {
    return null;
  }
  if (!/^https?:\/\//i.test(target)) return null;

  const remote = new URL(relative + url.search, target).href;
  const encoded = rewriter.encoding.encode(remote);
  return Response.redirect(url.origin + prefix + encoded, 302);
}

self.addEventListener("message", (event) => {
  if (!event.data || event.data.type !== "x-gate-unlock") return;

  event.waitUntil(
    caches
      .open(AUTH_CACHE)
      .then((cache) =>
        cache.put(
          AUTH_KEY,
          new Response(JSON.stringify({ expires: Date.now() + AUTH_TTL }), {
            headers: { "content-type": "application/json" },
          })
        )
      )
      .then(() => {
        if (event.source && event.source.postMessage) {
          event.source.postMessage({ type: "x-gate-unlocked" });
        }
      })
  );
});

self.addEventListener("fetch", (event) => {
  event.respondWith(
    (async function () {
      const config = self.__dynamic$config;
      const target = await requestedTarget(event.request);
      if (target && /^https?:\/\//i.test(target) && !allowedHost(target)) {
        return new Response("This proxy is limited to the configured target.", {
          status: 403,
          headers: { "content-type": "text/plain; charset=utf-8" },
        });
      }

      if (
        config &&
        event.request.mode === "navigate" &&
        event.request.url.startsWith(location.origin + config.prefix)
      ) {
        if (!(await unlocked())) {
          return Response.redirect(
            location.origin + self.__PRIVATE_KAHOOT_BASE__ + "index.html",
            302
          );
        }
      }

      const assetRedirect = await redirectDynamicAsset(event);
      if (assetRedirect) return assetRedirect;

      if (await dynamic.route(event)) {
        const response = await dynamic.fetch(event);
        return await rewriteTargetHtml(response);
      }

      return await fetch(event.request);
    })()
  );
});
