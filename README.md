<p align="center"><img src=".github/banner.jpg" alt="QuarkScan: split the bundle" width="100%"></p>

# QuarkScan

**Split the bundle.** QuarkScan is a launch bundle checker for Pons coins on Robinhood Chain. Paste a coin and it shows how much of the supply linked wallets bought in the first five seconds, and how much of it they have already let go.

- Site: https://quarkscan.xyz
- X: https://x.com/quarkscan
- Fixed rules, no AI, no score. Every line in a report links to the transaction behind it.
- Read only: the server holds no keys and signs nothing.

## How it decides two wallets are linked

1. **One transaction, several wallets.** A single buy that hands coins to more than one wallet.
2. **One signer, several buys.** Separate transactions signed by the same address, each paying a different wallet.
3. **Paid by the launch.** The launch transaction buys coins and sends them to a wallet that is not the deployer's.
4. **Named by the launcher.** Wallets the launcher freed from the snipe tax; those names are in the launch transaction.

It reads the launch block and the 50 blocks after it (about five seconds). Linked wallets are not proof of fraud, and a clean result is not advice to buy.

## API

JSON over HTTPS, no key, 20 checks a minute per address.

    GET https://quarkscan.xyz/api/scan?token=0x...   one coin
    GET https://quarkscan.xyz/api/launches           every checked launch
    GET https://quarkscan.xyz/api/repeat             wallets seen in several launches
    GET https://quarkscan.xyz/api/stats              totals

## Docs

- [How it decides](docs/METHOD.md): the rules, the result names, and what it cannot see
- [API](docs/API.md): every endpoint and every error
- [Deploying](docs/DEPLOY.md): running it on your own server, and all settings
- [Security](SECURITY.md): how to report a problem

## Run it yourself

    npm install
    npm start            # http://127.0.0.1:5510
    npm test             # engine rules on a made-up chain
    node test/site.cjs   # real browser, needs playwright and a running server
    python build.py https://your.domain   # rebuild the pages

The crystal pictures in `site/assets` are cut from the source images in `src/art` by `src/art/make.py`.

The 3D atom lives in `src/scene.js`. After changing it: `npx esbuild src/scene.js --bundle --minify --format=esm --outfile=site/scene.js`. The other scripts and `style.css` are used as they are.

Settings: `RPC_URL`, `RPC_GAP_MS`, `PORT`, `HOST`, `DATA_DIR`, `BACKFILL_BLOCKS`, `TRUST_PROXY=1` behind nginx (reads X-Real-IP).

## Wallets that came back

`engine/crew.mjs` remembers the deployer, the linked wallets and the bundle signers of every checked launch, and groups launches that share one. Contracts are left out. `GET /api/repeat` lists the groups, `/repeat` shows them, and each coin check carries `seen`. Tests: `node test/crew.test.mjs`. Site tests run in parts: `node test/site.cjs <url> 0|1|2|common`.

## Owner panel

Off unless `OWNER_PATH` is set to `/owner-` followed by 16 to 64 hex characters; then the panel is served at that address only, by the same server, and everything else answers "not found". Keep the address private. The first wallet that signs in there becomes the only owner (`DATA_DIR/panel/owner.json`); set `OWNER_WALLET=0x...` to lock it to one wallet instead. `BURN_MAX_USD` caps one buy back (default 500).

The panel posts the coin's contract address (only a coin the Pons v2 factory launched is accepted), prepares a buy back whose coins go straight to `0x…dEaD`, and prepares a dev burn. The owner's wallet signs every transaction in the browser; the server holds no key and records a burn only after reading its receipt. `GET /api/token` gives the posted address and the recorded burns to everyone, and the front page shows them. `engine/panel.mjs` is the logic, `engine/owner.mjs` the door, `owner/` the page.

Tests: `node test/panel.test.mjs` (made-up chain, part of `npm test`) and `PLAYWRIGHT=<path> node test/panel-site.mjs` (real browser with a stand-in wallet; starts and stops its own server).
