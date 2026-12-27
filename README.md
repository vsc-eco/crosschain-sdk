# Magi cross-chain SDK

OsaSwap's swaps for other apps: the swap card for your site, or the same swaps with no UI for apps and bots. HIVE, HBD, BTC, ETH, USDC and the Magi tokens, between Hive, Magi, Bitcoin and Ethereum.

Both packages are built from OsaSwap's own code: `packages/widget/osaswap/` is a byte-for-byte copy of osaswap.com's source at one commit (`OSASWAP_COMMIT`). What they quote, refuse and ask the wallet to sign is what osaswap.com does for the same swap, and new Magi tokens appear without a new release.

## Packages

| Package | |
|---|---|
| [`@vsc.eco/crosschain-widget`](packages/widget) | OsaSwap's swap card: `<osaswap-swap>` (one script tag) and a React component. |
| [`@vsc.eco/crosschain-sdk`](packages/sdk) | The same swaps with no UI: quotes, checks, the operations to sign, Bitcoin deposit addresses. |
| [`@vsc.eco/crosschain-core`](packages/core) | OsaSwap's swap math (pure functions) and the 0.0.x configs and types. |

## Which one

| You want | Use |
|---|---|
| A swap on your page, nothing to build | `<osaswap-swap fee-account="yourapp" fee-bps="25">` ([widget](packages/widget)) |
| The swap inside a React app | `<OsaSwap feeAccount="yourapp" feeBps={25} />` ([widget](packages/widget)) |
| The swap in an app that already logs users in | `<OsaSwap aioha={aioha} />`, or `username` + `onBroadcast` for any signer ([widget](packages/widget#your-apps-login)) |
| A light page | `theme="light"` ([widget](packages/widget)) |
| Your own UI, a wallet's swap tab, a bot | `createMagi({ fee }).quote() / check() / buildSwap()` ([sdk](packages/sdk)) |
| Swaps paid with Bitcoin from any wallet | `createMagi().btcSwapAddress()` ([sdk](packages/sdk)) |

```html
<script type="module" src="/path/to/osaswap-swap.js"></script>
<osaswap-swap fee-account="yourapp" fee-bps="25"></osaswap-swap>
```

```ts
import { createMagi } from '@vsc.eco/crosschain-sdk';

const magi = createMagi({ fee: { account: 'yourapp', bps: 25 } });
const { ops, keyType } = await magi.buildSwap({
  username: 'alice',
  from: { asset: 'hbd', network: 'hive' },
  to: { asset: 'btc', network: 'btc' },
  amount: '10',
  recipient: 'bc1q...'
});
// sign and broadcast `ops` with your wallet, or pass `aioha` and call swap()
```

## Routes

| Paid with | Widget | SDK |
|---|---|---|
| HIVE or HBD from a Hive wallet | yes | yes |
| A Magi balance (any asset) | yes | yes (signed by a Hive account) |
| BTC from Bitcoin | yes | yes (a deposit address to pay from any wallet) |
| ETH or USDC from Ethereum | yes | not yet |

Every route pays out on Hive (HIVE, HBD), on Magi (any asset, Magi tokens included), on Bitcoin (BTC) or on Ethereum (ETH, USDC). The minimums, the refusals and what happens to a swap that does not complete are OsaSwap's; the package READMEs list them.

## Your fee

Set an account and a rate: `fee-account` / `fee-bps` on the widget, `fee: { account, bps }` in the SDK. It is charged on every swap, as OsaSwap charges its own: the router takes it once, at the HBD point of the route. 1 to 1000 bps. The account must be an existing Hive account.

## Development

```bash
pnpm install
pnpm build        # every package
pnpm test         # offline; MAGI_LIVE=1 pnpm test adds the mainnet read-only tests
pnpm typecheck
pnpm demo         # the SDK page at localhost:5173
pnpm site         # the SDK page as a static site: examples/demo/dist (serve it from any static host)
```

Updating to a newer OsaSwap: `node scripts/sync-osaswap.mjs --repo <OsaSwap clone (vsc-eco/altera-app)> --ref <commit>`, then build and test. The widget's changes to OsaSwap live in `packages/widget/shims/` and are re-applied on every build; a change on OsaSwap's side that one of them no longer matches fails the build. Then run `packages/sdk/ab/ab-osaswap.mjs`: it compares the SDK with osaswap.com, and the widget with the SDK, path by path, with wallet stubs that sign nothing (see the SDK README), and `packages/sdk/ab/style-diff.mjs`, which compares the widget's computed styles with osaswap.com's element by element.

## Nodes

The packages use OsaSwap's node lists (Magi API, indexer, Hive) and its node pick: the freshest, fastest node that serves contract state, never one behind the chain tip. The Bitcoin deposit addresses come from the BTC mapping bot and are accepted only when the BTC mapping contract's active key names them. Every node and the mapping bot answer browsers directly: no proxy needed.

## License

MIT. See [LICENSE.md](LICENSE.md).
