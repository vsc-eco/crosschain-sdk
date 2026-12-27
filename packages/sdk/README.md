# @vsc.eco/crosschain-sdk

OsaSwap's swaps for apps and bots, with no UI.

Every quote, check and operation comes from OsaSwap's own code: the SDK bundles a copy of osaswap.com's source, pinned to one OsaSwap commit (`packages/widget/osaswap/OSASWAP_COMMIT`). For the same swap you get the quote osaswap.com shows, the refusal it gives (in its words), and the operations it asks the wallet to sign. Those were compared op for op against osaswap.com before release.

## Install

```sh
pnpm add @vsc.eco/crosschain-sdk
pnpm add @aioha/aioha   # only if the SDK should sign
```

Runs in Node (tested on 22) and in browsers.

## Quick start

```ts
import { createMagi } from '@vsc.eco/crosschain-sdk';

const magi = createMagi({ fee: { account: 'yourapp', bps: 25 } }); // 0.25% to @yourapp

// What it lists today, Magi tokens included
const assets = await magi.assets();

// A quote, your fee taken off
const q = await magi.quote({
  from: { asset: 'hive', network: 'hive' },
  to: { asset: 'btc', network: 'btc' },
  amount: '100'
});
// q.expectedOutput, q.minAmountOut (sats), q.route = ['hive', 'hbd', 'btc']

// Would OsaSwap let it through? null, or its reason
const req = {
  username: 'alice',
  from: { asset: 'hive', network: 'hive' },
  to: { asset: 'btc', network: 'btc' },
  amount: '100',
  recipient: 'bc1q...'
};
const why = await magi.check(req);

// The operations to sign. Nothing is signed or sent.
const { ops, keyType } = await magi.buildSwap(req);
```

To have the SDK sign and broadcast, pass an Aioha instance and call `swap()`:

```ts
const magi = createMagi({ fee: { account: 'yourapp', bps: 25 }, aioha });
const { txId } = await magi.swap(req);
```

## What it swaps

`network` is where an asset is paid from (`from`) or paid out (`to`): `hive`, `magi`, `btc` or `eth`.

| Paid with | Paid out | The user signs | If it does not complete |
|---|---|---|---|
| HIVE or HBD from the Hive wallet (`hive`) | HIVE/HBD on Hive, BTC on Bitcoin, ETH/USDC on Ethereum, any asset or Magi token on Magi | a transfer to `vsc.gateway` and the router call, active key | sent back to the Hive account (`return_address` in the call) |
| Any Magi balance of a Hive account (`magi`) | the same | the router call, active key | the call fails and the balance stays where it was |
| BTC (`btc`), sent to an address from `btcSwapAddress()` | HIVE/HBD on Hive, any asset on Magi, ETH/USDC on Ethereum | nothing: the user sends BTC from any wallet | refunded on Bitcoin to the address that sent it |
| ETH or USDC from Ethereum | not in the SDK yet | | use the widget |

Assets are named in lower case (`hive`, `hbd`, `btc`, `eth`, `usdc`, or a Magi token's symbol, as `assets()` names it).

The minimums are OsaSwap's: a swap paid with Bitcoin needs at least 0.0001 BTC; a Bitcoin payout has to clear the dust limit after the miner fee; an Ethereum payout has to clear the bridge's minimum after its proof fee (read live). `check()` names the minimum when an amount is below it.

## New tokens

`assets()` reads OsaSwap's token list for the network live (the indexer's token registry and the router's pools). A new Magi token appears without a new SDK release. Each entry has `symbol`, `asset` (the name to use in a request), `decimals`, `custom` (a Magi token), `contractId` and `payoutNetwork`.

## Fees

```ts
createMagi({ fee: { account: 'yourapp', bps: 25 } });
```

- On every swap, as OsaSwap charges its own. The router takes it once, at the HBD point of the route.
- `bps` is a whole number from 1 to 1000 (the router's cap). `account` is a Hive account name (`yourapp`, `@yourapp` or `hive:yourapp`). It must exist (on testnet: on the Hive testnet): the SDK asks Hive once, on the first quote or swap, and refuses every swap call if there is no such account, since a fee paid to it would reach no one.
- `quote.expectedOutput` and `minAmountOut` are after your fee; `quote.raw` holds the pool quote before it.
- A Hive or Magi swap carries it as `beneficiary` and `ref_bps` in the router call; a swap paid with Bitcoin carries the same two keys in its instruction.
- No fee: leave `fee` out, or pass `null`.

## API

### `createMagi(options?)`

| Option | | |
|---|---|---|
| `network` | `'mainnet'` (default) or `'testnet'` | One network per process (see below). |
| `fee` | `{ account, bps }` or `null` | Your fee, on every swap. |
| `aioha` | an Aioha instance | Only for `swap()` / `quickSwap()`. |
| `config` | 0.0.x `MagiConfig` | Only `network` and `referral` (read as the fee) are used. |

### Requests

```ts
interface SwapRequest {
  username?: string;      // the Hive account that pays and signs
  from: { asset: string; network: 'hive' | 'magi' | 'btc' | 'eth' };
  to: { asset: string; network: 'hive' | 'magi' | 'btc' | 'eth' };
  amount: string;         // decimal, in `from.asset`
  recipient?: string;     // Hive name, Magi address, bc1..., 0x...; default: `username` for Hive and Magi payouts
  slippageBps?: number;   // 1 to 5000, default 100 (1%)
}
```

### Methods

| Method | Returns |
|---|---|
| `assets()` | `AssetInfo[]` |
| `quote(req)` | `Quote`. Needs no account. |
| `check(req)` | `null`, or the reason OsaSwap would hold the swap (string). With `username`, the account's balances are read. |
| `buildSwap(req)` | `{ ops, keyType, quote }`: the operations OsaSwap would ask the wallet to sign. Nothing is signed. |
| `swap(req)` | `{ ops, quote, txId }`: built, signed with `aioha`, broadcast. |
| `btcSwapAddress({ to, amount, recipient?, refundTo?, username?, slippageBps? })` | `{ address, instruction, amountBtc, uri, quote }` for a swap paid with Bitcoin. |

`buildSwap()`, `swap()` and `btcSwapAddress()` throw a `SwapRefused` error (exported) with the same reason `check()` would give; other errors (no node answered, a wrong option) are plain `Error`s. When the wallet fails, `swap()` throws a plain `Error` that says the swap may already be on chain (a backend can fail after it broadcast): check the account history before swapping again. Only the user's own refusal (code 4001, nothing broadcast) is a `SwapRefused`. Before the wallet (`aioha`) is called, the operations OsaSwap built are checked against the request: for this pair, this amount, to this recipient, and from Hive the deposit of exactly this input first. Anything else is refused unsigned (OsaSwap's `send()` builds a plain deposit or transfer when a token read fails at that moment). Calls run one at a time, in order: while `swap()` waits for the wallet, the process's other SDK calls wait too. `Quote` has `assetIn`, `assetOut`, `amountIn`, `expectedOutput`, `minAmountOut` (bigint, smallest units), `slippageBps`, `poolFeeBps`, `priceImpactPct`, `route` and `raw`.

### Swaps paid with Bitcoin

```ts
const { address, uri, quote } = await magi.btcSwapAddress({
  to: { asset: 'hive', network: 'hive' },
  amount: '0.001',          // the BTC the user will send; sets the minimum output
  recipient: 'alice'
});
// Show `address` (or the `uri` as a QR code). The user sends `amount` BTC from any wallet.
```

The address is the mapping bot's answer for this swap's instruction, accepted only when the BTC mapping contract's active key names it, read from two nodes. The instruction carries the minimum output: send the amount it was made for, or ask for a new address. A swap that does not complete is refunded on Bitcoin to the sending address; `refundTo` (a Bitcoin address) goes along as a fallback.

## Network and nodes

- One network per process. OsaSwap's modules read the network once, so a second `createMagi()` on the other network is refused. In a browser, the SDK and the widget on one page also share one network.
- Nodes are OsaSwap's lists (Magi API, indexer, Hive). On the first call the SDK runs OsaSwap's probe: a node behind the chain tip is never picked, however fast it answers. The pick holds for the life of the process; restart a long-running bot to pick again.
- In Node the SDK keeps OsaSwap's preferences in memory; in a browser, in `localStorage` under `osaswap-widget:`.

## Upgrading from 0.0.x

- `buildQuickSwap()`, `quickSwap()`, `getBtcDepositAddress()`, `getBalance()` and `getAccountRc()` still exist and now run OsaSwap's code.
- The integrator fee is on every swap (it was BTC payouts only); `usdThreshold` is not read.
- `getBtcDepositAddress()` needs `amount` (the swap needs a minimum output), and `destinationChain` is `'HIVE'`, `'MAGI'` or `'ETH'`: `'BTC'` (a swap paid with BTC paid out on Bitcoin) is refused.
- `quickSwap()`, `buildQuickSwap()` and `getBtcDepositAddress()` still take `@name` and `hive:name` for a Hive recipient; the new calls take the bare name, as osaswap.com does.
- `quickSwap()`'s `keyType` is not read: OsaSwap asks for the key the swap needs.
- Removed: the pool, price and balance providers, `simulateSwap`, `checkSwapRc`, `rcCheck` on `QuickSwapResult`, `AccountRc.maxRcs`, and the core op builders. `MagiConfig` values other than `network` and `referral` are not read: contracts and nodes are OsaSwap's.

## For maintainers

- `pnpm test` builds, then runs the offline tests; `MAGI_LIVE=1 pnpm test` adds the mainnet read-only tests (quotes, checks, built operations, a Bitcoin address, and the node pick with a lagging node listed first).
- `ab/ab-osaswap.mjs` compares the SDK with osaswap.com path by path: the site in headless Chrome with a recording wallet stub that signs nothing, the SDK for the same inputs seconds later, then the operations, instructions, deposit addresses and refusals side by side (`ab/cases.json`, 44 paths, 7 of them paid from Magi in BTC, USDC or a Magi token, which needs those balances on `AB_USER`). Run it after every OsaSwap sync: `AB_USER=<hive account> node ab/ab-osaswap.mjs ab/cases.json`. It needs Playwright (`PLAYWRIGHT=<dir>`) and Chrome (`CHROME=<path>`). With `AB_WIDGET=<url>` it drives the widget instead of the site (serve `packages/widget` and pass `.../test-page/osa.html`), so the widget is checked against the SDK the same way. `ab/style-diff.mjs` (same `AB_USER`, `AB_WIDGET=.../test-page/clean.html`) checks the widget's look: every element's computed style against osaswap.com's in seven states.

## See also

- [`@vsc.eco/crosschain-widget`](https://github.com/vsc-eco/crosschain-sdk/tree/main/packages/widget): the same swaps with OsaSwap's swap card.
- [`@vsc.eco/crosschain-core`](https://github.com/vsc-eco/crosschain-sdk/tree/main/packages/core): OsaSwap's swap math and the 0.0.x configs.
