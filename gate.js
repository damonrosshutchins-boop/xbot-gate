// Access gate and warning step.
//
// Only a salted PBKDF2-SHA256 verifier is stored here; the access password is
// not in this repository. The proxy is not unlocked and the frame is not
// loaded until the password matches and the third-party warning is
// acknowledged.
(function () {
  'use strict';

  var unlockKeyEl = document.querySelector('meta[name="x-gate-unlock-key"]');
  var STORAGE_KEY = unlockKeyEl ? unlockKeyEl.content : 'x-gate-unlocked';
  var targetEl = document.querySelector('meta[name="x-gate-target"]');
  var TARGET = targetEl ? targetEl.content : '';
  var ITERATIONS = 600000;
  var SALT = '9f1804968cc8621a71b9bb67c662cc5e';
  var HASH = 'c5c36ac9aa786147635a3f0ce91b0861eefa6ccf7366e58b29bb5c41b0a560cc';

  var path = location.pathname || '/';
  var base = path.slice(0, path.lastIndexOf('/') + 1);

  var gate = document.getElementById('gate');
  var site = document.getElementById('site');
  var frame = document.getElementById('game');
  var loading = document.getElementById('loading');
  var statusLine = document.getElementById('gate-status');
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
  var frameLoaded = false;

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
    if (statusLine) statusLine.textContent = message || '';
  }

  function showWarningStep() {
    passwordStep.hidden = true;
    warningStep.hidden = false;
    gate.setAttribute('aria-labelledby', 'gate-warning-title');
    clearError();
    setStatus('');
    ack.checked = false;
    openButton.disabled = true;
    openButton.textContent = 'Open';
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
    if (!site) return;
    if (locked) {
      site.setAttribute('inert', '');
      site.setAttribute('aria-hidden', 'true');
    } else {
      site.removeAttribute('inert');
      site.setAttribute('aria-hidden', 'false');
    }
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

  function activeWorker(registration) {
    var worker = registration.active || registration.installing || registration.waiting;
    if (!worker) return Promise.reject(new Error('The proxy is not ready yet.'));
    if (worker.state === 'activated') return Promise.resolve(worker);

    return new Promise(function (resolve, reject) {
      worker.addEventListener('statechange', function () {
        if (worker.state === 'activated') resolve(worker);
        if (worker.state === 'redundant') reject(new Error('The proxy failed to start.'));
      });
    });
  }

  function unlockProxy() {
    if (!navigator.serviceWorker) {
      return Promise.reject(new Error('This browser cannot run the proxy.'));
    }
    return navigator.serviceWorker
      .register(base + 'sw.js?v=7', { scope: base + 'classes/' })
      .then(activeWorker)
      .then(function (worker) {
        return new Promise(function (resolve, reject) {
          var timer = setTimeout(function () {
            reject(new Error('The proxy did not unlock. Try again.'));
          }, 5000);

          function onMessage(event) {
            if (!event.data || event.data.type !== 'x-gate-unlocked') return;
            clearTimeout(timer);
            navigator.serviceWorker.removeEventListener('message', onMessage);
            resolve();
          }

          navigator.serviceWorker.addEventListener('message', onMessage);
          worker.postMessage({ type: 'x-gate-unlock' });
        });
      });
  }

  // The frame address is the proxy route for the target link, served from this
  // same origin. The worker address is never put in the page.
  function proxyUrl() {
    return base + 'classes/english/route?url=' + encodeURIComponent(TARGET);
  }

  function openSite() {
    setStatus('Unlocking the proxy\u2026');
    openButton.disabled = true;
    unlockProxy()
      .then(function () {
        if (STORAGE_KEY) {
          try { sessionStorage.setItem(STORAGE_KEY, '1'); } catch (e) { /* private mode */ }
        }
        setStatus('');
        setLocked(false);
        if (!frame) return;
        if (!frameLoaded) {
          frameLoaded = true;
          frame.addEventListener('load', function () {
            if (loading) loading.classList.add('done');
          });
          // A frame that never fires load must not leave the overlay up.
          setTimeout(function () {
            if (loading) loading.classList.add('done');
          }, 12000);
          frame.src = proxyUrl();
        }
        var main = site ? site.querySelector('main') : null;
        if (main) main.focus();
      })
      .catch(function (problem) {
        openButton.disabled = !ack.checked;
        setStatus('');
        showError(problem && problem.message ? problem.message : 'Could not unlock the proxy.');
      });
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

  if (!gate || !passwordStep || !warningStep || !form || !input || !submit || !ack || !openButton) {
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
    openSite();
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

  input.focus();
  window.__xGateLoaded = true;
})();
