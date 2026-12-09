# X-Bot (private gate)

A password gate in front of [X-Bot](https://xbot.x-network.lol/), with the same
gate design as `blooket-play`.

## How it works

1. GitHub Pages serves `index.html`, `gate.js`.
2. `gate.js` checks the password against a salted PBKDF2-SHA256 verifier (600,000
   iterations). Only the salt and the hash are in this repository.
3. After the password matches, a short warning step must be acknowledged.
4. The page then loads the X-Bot tunnel in an iframe:
   `https://xbot-xn.surge.sh/` (`xbot-surge`). That static site forwards every
   request to `https://xbot.x-network.lol` through a Wisp relay in the browser.
   The real origin sends `X-Frame-Options: SAMEORIGIN`, so it cannot be framed;
   the tunnel removes that header.
5. A successful unlock lasts for the tab's session.

## Limits

This is a client-side gate, not real access control. The files, the tunnel URL
and X-Bot itself are public. The gate stops casual visitors only. Use Cloudflare
Access or a server-side login if the page needs a real boundary.

This project is not affiliated with Blooket or X-Network.
