# X-Bot (private gate)

A password gate in front of [X-Bot](https://xbot.x-network.lol/). It uses the
same password, the same gate, and the same proxy as `kahoot-gate`.

## How it works

1. `index.html` is the gate. `gate.js` checks the password against a salted
   PBKDF2-SHA256 verifier (600,000 rounds). Only the salt and the hash are in
   this repository.
2. A risk warning must be ticked before the page continues.
3. The page registers `sw.js` (scope `classes/`) and asks it to unlock for 12
   hours. The service worker is the proxy: it runs the Dynamic client on a Bare
   v3 transport.
4. The page then opens `classes/english/route?url=https://xbot.x-network.lol/`.
   Every request under that prefix is fetched through
   `https://private-kahoot-bare.damonrosshutchins.workers.dev/` and returned as
   if it came from this page, so X-Bot's router, its same-origin `/api/*` calls
   and its cookies keep working. WebSocket upgrades go through the same worker.
5. The worker drops frame-denying headers, so the site can also be framed.

## Files

| File | Purpose |
| --- | --- |
| `index.html`, `gate.js` | the password gate and the warning step |
| `config.js` | the page base and the Bare worker URL |
| `sw.js` | the proxy: unlock state, routes, HTML rewrite |
| `work/dynamic.*.js` | the Dynamic v3 proxy client (`services/dynamic` copy) |
| `404.html` | deep-link fallback |

## Limits

This is a client-side gate, not real access control. The files, the worker and
X-Bot itself are public. The gate stops casual visitors only.

This project is not affiliated with Blooket or X-Network.
