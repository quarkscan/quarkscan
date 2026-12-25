# Deploying

QuarkScan is one Node process (Node 20 or newer). It serves the pages and the API itself and reads Robinhood Chain over a public RPC. It needs no database: checked launches are kept as JSON files in `DATA_DIR`.

## By hand

    npm ci --omit=dev
    PORT=5520 HOST=127.0.0.1 DATA_DIR=/var/lib/quarkscan TRUST_PROXY=1 node engine/server.mjs

Put nginx (or any TLS proxy) in front and pass the visitor's address in `X-Real-IP`.

## With the script

    DEPLOY_HOST=root@your.server bash deploy/deploy.sh your.domain

`DEPLOY_KEY` picks the SSH key (default `~/.ssh/id_ed25519`). The script copies the code, installs dependencies, writes a systemd unit and an nginx site, and asks Let's Encrypt for a certificate. It was written for a server where port 443 is an nginx SNI router, so read it before running it on a different layout.

## Settings

Copy `.env.example` and change what you need.

| Name | Default | What it does |
|---|---|---|
| `RPC_URL` | public Robinhood Chain RPC | Where the chain is read from. |
| `RPC_GAP_MS`, `RPC_PARALLEL`, `SCAN_LANES` | paced | How hard the RPC is asked. |
| `PORT`, `HOST` | `5510`, `127.0.0.1` | Where the server listens. |
| `DATA_DIR` | `./data` | Where checked launches are kept. |
| `BACKFILL_BLOCKS` | | How far back to read on first start. |
| `KEEP_REPORTS` | `20000` | How many saved reports to keep. |
| `TRUST_PROXY` | off | Set to `1` behind a proxy that sends `X-Real-IP`. |
| `NO_WATCH` | off | Set to `1` to answer checks without watching new launches. |
| `OWNER_PATH` | off | Turns the owner panel on at a private address (see the README). |
| `OWNER_WALLET` | first signer | Locks the owner panel to one wallet. |
| `BURN_MAX_USD` | `500` | Largest single buy back the panel will prepare. |
