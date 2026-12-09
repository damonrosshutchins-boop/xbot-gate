// Keep links inside the proxied page.
//
// A plain link to "/bot" points at the raw site, so a click, a middle click,
// a new tab or "Copy link address" would leave the proxy. This script puts
// the proxied address into the link itself before the browser uses it, and
// sends a normal click to the same addressed page as a full load.
(function () {
  "use strict";

  var cfg = self.__dynamic$config;
  var dyn = self.__dynamic;
  if (!cfg || !cfg.prefix) return;

  var prefix = cfg.prefix;
  var proxyOrigin = location.origin;
  var siteOrigin = "";

  function encode(value) {
    if (dyn && dyn.encoding && dyn.encoding.encode) {
      return dyn.encoding.encode(value);
    }
    // Same xor scheme as Dynamic: flip every second character, then escape.
    return encodeURIComponent(
      value
        .split("")
        .map(function (character, index) {
          return index % 2
            ? String.fromCharCode(character.charCodeAt(0) ^ 2)
            : character;
        })
        .join("")
    );
  }

  // The address of the site that this page really shows.
  function targetOrigin() {
    if (siteOrigin) return siteOrigin;
    try {
      siteOrigin = new URL(document.baseURI).origin;
    } catch (error) {
      siteOrigin = null;
    }
    return siteOrigin;
  }

  // The proxied address for a link, or null when the link is not that site.
  function proxiedFor(href) {
    var url;
    try {
      url = new URL(href, document.baseURI);
    } catch (error) {
      return null;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;

    if (url.origin === proxyOrigin) {
      // Already inside the proxy. Anything else on our origin is our own page.
      return url.pathname.indexOf(prefix) === 0 ? url.href : null;
    }
    if (url.origin !== targetOrigin()) return null;

    // Leave "#section" as a real fragment, so the page still scrolls to it.
    var address = proxyOrigin + prefix + encode(url.origin + url.pathname + url.search);
    return url.hash ? address + url.hash : address;
  }

  function linkFrom(node) {
    while (node) {
      if (node.nodeType === 1 && node.tagName === "A") {
        return node.hasAttribute("href") ? node : null;
      }
      node = node.parentNode;
    }
    return null;
  }

  function usable(link) {
    var href = link.getAttribute("href");
    // "#" links only scroll this page; javascript: links are page buttons.
    if (!href || href.charAt(0) === "#" || /^\s*javascript:/i.test(href)) return null;
    if (link.hasAttribute("download")) return null;
    return href;
  }

  // Put the proxied address in the link, so the browser menu also uses it.
  function proxify(link) {
    if (!usable(link)) return;
    var proxied = proxiedFor(link.href);
    if (proxied && proxied !== link.getAttribute("href")) {
      link.setAttribute("href", proxied);
    }
  }

  function openLink(event, newTab) {
    if (event.defaultPrevented) return;
    if (event.type === "click" && event.button !== 0) return;

    var link = linkFrom(event.target);
    if (!link || !usable(link)) return;

    var proxied = proxiedFor(link.href);
    if (!proxied) return;

    event.preventDefault();
    event.stopImmediatePropagation();

    var wantsTab =
      newTab ||
      link.target === "_blank" ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey;

    if (wantsTab) {
      var opened = window.open(proxied, "_blank");
      if (opened) {
        try {
          opened.opener = null;
        } catch (error) {
          // The new tab is still proxied; its opener just stays set.
        }
      } else {
        location.assign(proxied);
      }
      return;
    }

    location.assign(proxied);
  }

  function prepare(event) {
    var link = linkFrom(event.target);
    if (link) proxify(link);
  }

  document.addEventListener("pointerdown", prepare, true);
  document.addEventListener("contextmenu", prepare, true);

  document.addEventListener(
    "click",
    function (event) {
      openLink(event, false);
    },
    true
  );

  document.addEventListener(
    "auxclick",
    function (event) {
      if (event.button === 1) openLink(event, true);
    },
    true
  );
})();
