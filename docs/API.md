# API

JSON over HTTPS at `https://quarkscan.xyz`. No key. Each address can run 20 checks a minute.

## Check one coin

    GET /api/scan?token=0xcc63147c67e2d7e1831422bd0ea399a786250d9b

- `level` is `heavy`, `found`, `small` or `none`.
- `linked.share` is the percent of supply linked wallets bought at launch. `linked.held` is what they still hold.
- `batches` lists transactions that bought for several wallets, with their hashes.
- `list` has every linked wallet, why it is linked, and what it bought, holds, sold, burned and moved.
- `seen` lists other launches with the same wallets.
- `complete` is `false` until the first 50 blocks have passed. Ask again before you act on it.

## List launches

    GET /api/launches?show=linked&sort=share&limit=50

Leave out `show` for every launch. The limit is 1,000.

## Wallets that came back

    GET /api/repeat

`launchers` are groups the launches themselves point at. `buyers` only share a buyer.

## Totals

    GET /api/stats

## The coin

    GET /api/token

The contract address the owner posted, and the burns recorded after their receipts were read. Empty until a coin is posted.

## When there is no answer

An error is never a clean result. `400` means the address is malformed, `404` means Pons v2 did not launch it, `429` means slow down, and `502` or `503` means the chain or the server was too busy to check. The reason is in `error`.

## Example

    curl -s "https://quarkscan.xyz/api/scan?token=0xcc63147c67e2d7e1831422bd0ea399a786250d9b"
