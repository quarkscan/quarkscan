# How QuarkScan decides

Fixed rules, no opinions and no AI. Run them yourself on the same blocks and you get the same numbers.

## What it reads

The launch block and the 50 blocks after it, about five seconds on Robinhood Chain. Every buy on the coin's launch curve in that window is read from the chain itself. If a router receives the coins and passes them on in the same transaction, the final wallet is the one that counts.

## What links two wallets

| Rule | What the chain shows |
|---|---|
| Same transaction | One transaction bought for two or more wallets. |
| Same signer | One address signed separate buys that paid out to different wallets. |
| Paid by the launch | The launch transaction itself bought coins and sent them to a wallet that is not the deployer's. |
| Named by the launcher | The launch transaction freed the wallet from the snipe tax, and the wallet bought in the window. |

The deployer's own buy is reported on its own line and never added to the linked share.

## What the results mean

| Result | Meaning |
|---|---|
| Heavy bundle | Linked wallets bought 20% of supply or more. |
| Bundle found | 5% to 20%. |
| Dev buy elsewhere | 5% or more, bought by the launch transaction for one wallet that is not the deployer's. |
| Pre-cleared buy | 5% or more, but by a single wallet that the launcher freed from the snipe tax. |
| Small trace | Above zero, under 5%. |
| None found | None of the rules matched. |

## Where the coins went

A coin leaving a wallet counts as **sold** when its transaction also traded on the launch curve or sent coins to the pool. It counts as **burned** when it went to a dead address. Anything else is shown as **moved**, because a transfer to another wallet is not a sale.

## Wallets that came back

QuarkScan remembers who deployed each launch, which wallets were linked in it, and who signed the bundle. When one of those addresses turns up in another launch, both reports say so. Contracts are left out, because a router or a bot contract appears in many launches without meaning anything. Wallets the launch itself points at are listed apart from wallets that only bought, since a busy trader can be in many unrelated coins.

## What it cannot see

- A bundle split across separate signers and separate transactions. A clean result does not rule that out.
- Who owns a wallet. A launch service or a group buy can also use one transaction for many wallets.
- Anything bought after the first five seconds.
- Coins that did not launch on Pons v2.

Linked wallets are not proof of fraud, and a clean result is not advice to buy.

The rules live in [`engine/scan.mjs`](../engine/scan.mjs); the repeat-wallet grouping in [`engine/crew.mjs`](../engine/crew.mjs).
