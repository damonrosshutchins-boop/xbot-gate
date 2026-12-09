// Keep links inside the proxied page.
//
// Dynamic rewrites a click that the site's own router handles, but a plain
// link to "/bot" still points at the raw site, and a new tab opens the raw
// site too. This script sends every link to the proxied address instead, so
// the page loads through the proxy and stays in the gate.
(function () {
  "use strict";

  var cfg = self.__dynamic$config;
  var dyn = self.__dynamic;
  if (!cfg || !cfg.prefix) return;

  var prefix = cfg.prefix;
  var proxyOrigin = location.origin;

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
    try {
      return new URL(document.baseURI).origin;
    } catch (error) {
      return null;
    }
  }

  // Make the proxied address for a link, or null when the link is external.
  function proxyUrlFor(href) {
    var url;
    try {
      url = new URL(href, document.baseURI);
    } catch (error) {
      return null;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;

    var origin = targetOrigin();
    if (!origin || url.origin !== origin) return null;
    if (url.href.indexOf(proxyOrigin + prefix) === 0) return url.href;

    return proxyOrigin + prefix + encode(url.href);
  }

  function linkFrom(target) {
    var node = target;
    while (node) {
      if (node.nodeType === 1 && node.tagName === "A") {
        return node.hasAttribute("href") ? node : null;
      }
      node = node.parentNode;
    }
    return null;
  }

  function openLink(event, newTab) {
    if (event.defaultPrevented) return;
    if (event.type === "click" && event.button !== 0) return;

    var link = linkFrom(event.target);
    if (!link) return;

    var href = link.getAttribute("href");
    // "#" links only scroll this page; javascript: links are page buttons.
    if (!href || href.charAt(0) === "#" || /^\s*javascript:/i.test(href)) return;
    if (link.hasAttribute("download")) return;

    var proxied = proxyUrlFor(link.href);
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
