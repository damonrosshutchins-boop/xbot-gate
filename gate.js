// Access gate and warning step.
//
// Only a salted PBKDF2-SHA256 verifier is stored here; the access password is
// not in this repository. The iframe does not start until the password matches
// and the third-party warning is acknowledged. A successful unlock lasts for
// the tab's session, so reloads stay open.
(function () {
  'use strict';

  var unlockKeyEl = document.querySelector('meta[name="x-gate-unlock-key"]');
  var STORAGE_KEY = unlockKeyEl ? unlockKeyEl.content : 'x-gate-unlocked';
  var ITERATIONS = 600000;
  var SALT = '9f1804968cc8621a71b9bb67c662cc5e';
  var HASH = 'c5c36ac9aa786147635a3f0ce91b0861eefa6ccf7366e58b29bb5c41b0a560cc';

  var gate = document.getElementById('gate');
  var site = document.getElementById('site');
  var frame = document.getElementById('game');
  var loading = document.getElementById('loading');
  var statusEl = document.getElementById('status');
  var passwordStep = document.getElementById('gate-password-step');
  var warningStep = document.getElementById('gate-warning-step');
  var warningTitle = document.getElementById('gate-warning-title');
  var form = document.getElementById('gate-form');
  var input = document.getElementById('gate-password');
  var errorEl = document.getElementById('gate-error');
  var submit = document.getElementById('gate-submit');
  var ack = document.getElementById('gate-ack');
  var openButton = document.getElementById('gate-open');
  var backButton = document.getElementById('gate-back');

  var busy = false;
  var appLoaded = false;

  function showError(message) {
    if (!errorEl) return;
    errorEl.textContent = message;
    errorEl.hidden = false;
  }

  function clearError() {
    if (!errorEl) return;
    errorEl.textContent = '';
    errorEl.hidden = true;
  }

  function setStatus(message) {
    if (statusEl) statusEl.textContent = message || '';
  }

  function showWarningStep() {
    passwordStep.hidden = true;
    warningStep.hidden = false;
    gate.setAttribute('aria-labelledby', 'gate-warning-title');
    clearError();
    setStatus('');
    ack.checked = false;
    openButton.disabled = true;
    warningTitle.focus();
  }

  function showPasswordStep() {
    warningStep.hidden = true;
    passwordStep.hidden = false;
    gate.setAttribute('aria-labelledby', 'gate-title');
    clearError();
    setStatus('');
    input.value = '';
    input.focus();
  }

  function setLocked(locked) {
    document.documentElement.classList.toggle('unlocked', !locked);
    gate.hidden = !locked;
    if (locked) {
      site.setAttribute('inert', '');
      site.setAttribute('aria-hidden', 'true');
    } else {
      site.removeAttribute('inert');
      site.setAttribute('aria-hidden', 'false');
    }
  }

  function loadApp() {
    if (appLoaded || !frame) return;
    appLoaded = true;
    var src = frame.getAttribute('data-src');
    if (!src) {
      setStatus('This page has no target set.');
      return;
    }
    frame.addEventListener('load', function () {
      if (loading) loading.classList.add('done');
      setStatus('');
    });
    // A frame opened in a background tab can finish loading before this
    // handler is attached, which would leave the overlay up for good.
    setTimeout(function () {
      if (loading) loading.classList.add('done');
      setStatus('');
    }, 8000);
    frame.src = src;
  }

  function openSite(remember) {
    setLocked(false);
    if (remember) {
      try { sessionStorage.setItem(STORAGE_KEY, '1'); } catch (e) { /* private mode */ }
    }
    var main = site.querySelector('main');
    if (main) main.focus();
    loadApp();
  }

  function hexToBytes(hex) {
    var bytes = new Uint8Array(hex.length / 2);
    for (var i = 0; i < bytes.length; i++) {
      bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }
    return bytes;
  }

  function toHex(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i++) {
      out += bytes[i].toString(16).padStart(2, '0');
    }
    return out;
  }

  async function verify(password) {
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error('Web Crypto is unavailable');
    }
    var key = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(password),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    var bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: hexToBytes(SALT), iterations: ITERATIONS, hash: 'SHA-256' },
      key,
      256
    );
    return toHex(new Uint8Array(bits)) === HASH;
  }

  function setBusy(value) {
    busy = value;
    submit.disabled = value;
    submit.textContent = value ? 'Checking\u2026' : 'Continue';
  }

  async function attemptUnlock() {
    if (busy) return;
    if (!input.value) {
      showError('Enter the access password.');
      input.focus();
      return;
    }
    clearError();
    setBusy(true);
    try {
      if (await verify(input.value)) {
        input.value = '';
        showWarningStep();
        return;
      }
      showError('Incorrect password. Try again.');
      input.value = '';
      input.focus();
    } catch (e) {
      input.value = '';
      showError('This browser cannot verify the password. Try a current browser.');
      input.focus();
      console.error('Access gate error:', e);
    } finally {
      setBusy(false);
    }
  }

  if (!gate || !site || !frame || !passwordStep || !warningStep || !form || !input || !submit || !ack || !openButton) {
    showError('The access gate is unavailable. Reload the page.');
    return;
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    attemptUnlock();
  });

  submit.addEventListener('click', function (event) {
    event.preventDefault();
    attemptUnlock();
  });

  input.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      attemptUnlock();
    }
  });

  ack.addEventListener('change', function () {
    openButton.disabled = !ack.checked;
  });

  openButton.addEventListener('click', function () {
    if (!ack.checked) return;
    setStatus('Opening\u2026');
    openSite(true);
  });

  if (backButton) backButton.addEventListener('click', showPasswordStep);

  gate.addEventListener('keydown', function (event) {
    if (event.key !== 'Tab') return;
    var nodes = gate.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
    );
    var list = [];
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].offsetParent !== null) list.push(nodes[i]);
    }
    if (!list.length) return;
    var first = list[0];
    var last = list[list.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  if (document.documentElement.classList.contains('unlocked')) {
    openSite(false);
  } else {
    input.focus();
  }

  window.__xGateLoaded = true;
})();
