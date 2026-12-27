# @vsc.eco/crosschain-widget

OsaSwap's swap card, for your site: one script tag, or a React component.

It is osaswap.com's swap, built from OsaSwap's own code (a copy pinned to one OsaSwap commit, `osaswap/OSASWAP_COMMIT`), with your fee on it. Same card, same wallets, same routes, same checks and words, in OsaSwap's dark or light theme. New Magi tokens show up by themselves. By default it is the swap window alone, to sit in your page.

## One script tag

```html
<script type="module" src="/path/to/osaswap-swap.js"></script>
<osaswap-swap fee-account="yourapp" fee-bps="25"></osaswap-swap>
```

`osaswap-swap.js` is `dist/osaswap-swap.js` of this package. Serve the whole `dist/` folder (the script loads `osaswap-swap.css`, its fonts and its chunks from beside it), or load it from a CDN that serves npm packages.

## React

```sh
pnpm add @vsc.eco/crosschain-widget react react-dom
```

```tsx
import { OsaSwap } from '@vsc.eco/crosschain-widget';

<OsaSwap
  feeAccount="yourapp"
  feeBps={25}
  onSubmitted={(txId) => console.log('sent', txId)}
/>
```

## Attributes

Client only: the widget needs a browser, so with server rendering (Next.js and the like) load it on the client, in a 'use client' component or with dynamic(() => import('@vsc.eco/crosschain-widget'), { ssr: false }).

All optional. React props are the same names in camelCase (`feeAccount`, `feeBps`, `reownProjectId`...); `heading`, `tags` and `background` are booleans there.

| Attribute | |
|---|---|
| `fee-account` | The Hive account that receives your fee (no @). Without it, no fee. Use a constant, your own account: never take it from the URL, a query string or other page input (anyone could put theirs there and take up to 10% of every swap). |
| `fee-bps` | Your fee in basis points, 1 to 1000 (25 = 0.25%). Needs `fee-account`. |
| `fee-label` | The fee's name on the card, Review and receipt. Default "App fee". |
| `network` | `mainnet` (default) or `testnet`; any other value and the widget does not start. |
| `reown-project-id` | Your Reown (WalletConnect) project id, for phone and QR wallets. Without it the widget uses OsaSwap's, which Reown may refuse on your domain: get your own at cloud.reown.com. |
| `eth-rpc-url` | An Ethereum RPC to read balances and gas through. |
| `from`, `to` | The pair to open on: `btc`, `eth`, `usdc`, `hive`, `hbd` or a Magi token. |
| `theme` | `dark` (default) or `light`: OsaSwap's two themes, dialogs included. |
| `heading="on"` | Shows osaswap.com's "POWERED BY MAGI NETWORK / Swap native assets" above the card. |
| `tags="on"` | Shows the three tags under the card. |
| `background="on"` | osaswap.com's page background behind the card. Without these three the widget is the swap window alone. |
| `stylesheet` | The URL of `osaswap-swap.css` if you host it elsewhere; `none` if you load it yourself. |

## Your app's login

By default the user connects a wallet in the card. An app that already has the user's Hive login can hand it over instead; the card then shows that user's balances and signs every swap through it, with no second Connect:

| Property | |
|---|---|
| `aioha` | An Aioha instance with a user logged in. The card signs through it (active key) and follows its login, account switch and logout. |
| `username` + `onBroadcast` | `(ops, keyType) => Promise<txId>`: the card hands over the finished operations and the key they need (`active`); you sign and broadcast them (Keychain, HiveSigner, your backend...) and return the transaction id, as a string or `{ txId }`. Reject only if nothing was broadcast: once the operations are on chain, resolve with the id, as a rejection reads as not done and the user may swap again. A rejection shows its message on the card. Wins over `aioha`. |

```js
const el = document.querySelector('osaswap-swap');
el.username = 'alice';
el.onBroadcast = (ops, keyType) =>
  new Promise((resolve, reject) =>
    window.hive_keychain.requestBroadcast('alice', ops, keyType === 'posting' ? 'Posting' : 'Active', (r) =>
      r.success ? resolve(r.result.id) : reject(new Error(r.message))
    )
  );
```

```tsx
<OsaSwap aioha={aioha} feeAccount="yourapp" feeBps={25} />
```

Set them as properties (objects and functions do not fit attributes) or React props. The login goes where OsaSwap's own Hive login goes, so the swap is built and checked exactly as on osaswap.com; only the signing is yours. A signer with no popup (a backend key) signs whatever it is handed: check the operations before signing, as the card does not. While it is set, the account above the card has no Switch user or Log out (your app owns the login). With no user logged in (or `onBroadcast` without a valid `username`), the card offers its own Connect.

## Events

Dispatched on the element (they bubble):

| Event | `detail` | React prop |
|---|---|---|
| `osaswap-submitted` | `{ txId }`: a swap was signed and sent | `onSubmitted(txId)` |
| `osaswap-error` | `{ message }`: a send failed, with the card's message | `onError(message)` |
| `osaswap-deposit-address` | `{ address }`: a swap paid with Bitcoin, the address the user was given | `onDepositAddress(address)` |

Any script on the page can dispatch these events too, and a forged one looks the same (`isTrusted` is false for both). Use them for the screen only: before you credit, ship or record anything, verify the transaction id on chain (a Hive node or an explorer).

## Your fee

On every swap, as OsaSwap charges its own. The router takes it once, at the HBD point of the route, on Hive, Magi, Bitcoin-paid and Ethereum-paid swaps alike. The card shows it as its own row, under `fee-label`, on the card, in Review and on the receipt. The cap is 1000 bps. The account must exist (on testnet: on the Hive testnet); the widget checks it before it charges anything, and charges nothing if it does not.

## What it does

Everything osaswap.com's swap card does: the user connects a Hive, Ethereum or Bitcoin wallet in the card and swaps HIVE, HBD, BTC, ETH, USDC and the Magi tokens between Hive, Magi, Bitcoin and Ethereum, with OsaSwap's quotes, minimums, refusals, Review and receipt. Once a wallet is connected, its account sits above the card, as in osaswap.com's header, with Switch user (Hive: add, switch or remove an account) and Log out. Nothing goes through your server.

One widget per page. A second `<osaswap-swap>` does not start while the first is on the page, and says so in the console: the pair, the login, the fee and the dialogs belong to the page, so a second card would show one fee and charge another.

## Look

OsaSwap's card in its dark or light theme (`theme`), the window alone unless you turn on `heading`, `tags` or `background`. The element loads its stylesheet itself; it holds both themes. `styles.css`, `themes/osaswap-dark.css` and `themes/altera-dark.css` are that same stylesheet, for pages that import a stylesheet (set `stylesheet="none"` then); `themes/altera-dark.css` is kept so 0.0.x imports keep working. `--osaswap-padding` sets the space around the card, `--osaswap-radius` the corners of the background when it is on.

The card is not in a shadow root. Reset stylesheets leave it as it is (checked with Tailwind's preflight and Bootstrap 5), and what your page passes down by inheritance (root font size, `text-align`, `text-transform`, `direction`, `white-space`, ...) stops at the card. Two kinds of page rule do reach it: `!important` on bare elements (`button { background: red !important }`), and `*` rules for what the card leaves to inheritance (`* { line-height: 2 }`). Scope rules like those to your own content.

## Coming from 0.0.x

`<magi-quickswap>` (import `@vsc.eco/crosschain-widget/webcomponent`) and `<MagiQuickSwap>` still render: they are this card, with `config.network`, `config.referral` (as the fee, now on every swap), `defaultAssetIn`, `defaultAssetOut`, `onSuccess` and `onError` mapped onto it. `aioha`, `username` and `onBroadcast` work as they did (see Your app's login). `keyType`, `pools`, `prices`, `availableBalance` and `defaultSlippageBps` are not read: the card reads its own pools and prices and asks for the key the swap needs. 0.0.x's `--magi-*` CSS variables no longer restyle anything: the card is OsaSwap's own design and stylesheet.

## For maintainers

- `osaswap/` is OsaSwap's source, byte for byte. Never edit it: `node ../../scripts/sync-osaswap.mjs --repo <OsaSwap clone (vsc-eco/altera-app)> --ref <commit>` replaces it.
- What the widget changes is in `shims/` (`patches.ts`: each patch must match exactly once, or the build fails).
- `pnpm test` runs the widget's tests, then OsaSwap's own tests on the copy (`tests/osaswap/known-differences.json` lists the few that differ in a widget, each with its reason).
- `packages/sdk/ab/ab-osaswap.mjs` with `AB_WIDGET=http://127.0.0.1:<port>/test-page/osa.html` (this folder served statically) compares the built widget with the SDK path by path; without it, the SDK with osaswap.com. `packages/sdk/ab/style-diff.mjs` with `AB_WIDGET=http://127.0.0.1:<port>/test-page/clean.html` compares the computed style of every element of the card, the token picker and Review with osaswap.com's, at 1366 and 390 px; with `AB_THEME=light` and `test-page/clean-light.html`, the light theme against osaswap.com set to light. Nothing is signed: the wallets are recording stubs.

## See also

- [`@vsc.eco/crosschain-sdk`](https://github.com/vsc-eco/crosschain-sdk/tree/main/packages/sdk): the same swaps with no UI, for apps and bots.
