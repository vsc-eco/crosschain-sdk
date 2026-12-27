# CLAUDE.md

Guidance for Claude Code in this repository.

## What this is

OsaSwap's swaps for other apps. pnpm workspace (pnpm 10.33), three published packages plus a demo:

```
packages/widget/osaswap/     OsaSwap's source, byte for byte, at osaswap/OSASWAP_COMMIT. Never edit.
packages/widget              @vsc.eco/crosschain-widget: <osaswap-swap> + React <OsaSwap>, built from the copy
packages/sdk                 @vsc.eco/crosschain-sdk: the same swaps headless (quote, check, buildSwap, btcSwapAddress)
packages/core                @vsc.eco/crosschain-core: OsaSwap's calc.ts re-exported, 0.0.x configs and CoinAmount
examples/demo                the SDK page (pnpm demo): what it is, Try it (every login mode), Integrate, docs
```

The rule: take OsaSwap's code, never re-implement it. A quote, refusal or operation that differs from osaswap.com's for the same swap is a bug.

## How the copy is used

- `scripts/sync-osaswap.mjs --repo <OsaSwap clone (vsc-eco/altera-app)> --ref <commit>` replaces `packages/widget/osaswap/` and records the commit. Run the tests after.
- Everything the widget or SDK needs to differ from the site lives in `packages/widget/shims/`:
  - `patches.ts`: text patches applied at build time. Each must match exactly once or the build fails (that is how an OsaSwap change that breaks one is caught).
  - `config.ts`: the integrator fee (`configure()`, cap 1000 bps), the network.
  - `fetch.ts`: answers OsaSwap's server routes in the client (`/api/gql`, `/api/node-probe`, `/api/mapping-bot`, `/api/btcaddress`, `/api/cryptoprices`).
  - `storage.ts`: OsaSwap's localStorage under `osaswap-widget:` (in memory without a window).
  - `headless/`: Reown, reconnect and `$app/environment` stand-ins for the SDK (no UI, `browser = true`).
- OsaSwap reads the network and nodes when its modules first load. The SDK therefore runs `configure({ network })`, then OsaSwap's node probe (`refreshNode`), then imports `src/engine.ts`. Keep that order and keep the SDK build code-split (no `inlineDynamicImports`).
- One network per process (SDK) or page (widget).

## SDK specifics

- `src/engine.ts` calls OsaSwap's modules the way its card does: the checks in the card's order (SwapOptions fromErrors, toErrors, reviewBlocker, destError), then `send()` with a recording signer for Hive-signed swaps, or ReviewSwap's gates plus BtcSwapDeposit's steps for Bitcoin-paid swaps. Calls run one at a time (`serial`), with the client's fee applied first.
- Ethereum-paid swaps are refused ("use the widget") until phase 2.
- The build patches dhive's bundled fetch to use the runtime's fetch where there is no XMLHttpRequest (Node); see `dhiveFetchInNode` in `vite.config.ts`.
- Tests import `dist/`, so `pnpm test` builds first.

## Commands

```bash
pnpm install
pnpm build
pnpm test                 # offline
MAGI_LIVE=1 pnpm test     # plus mainnet read-only tests (nothing signed or broadcast)
pnpm typecheck
pnpm demo
```

- Widget: `pnpm test` runs its own tests, then OsaSwap's tests on the copy (`scripts/osaswap-tests.mjs`); `tests/osaswap/known-differences.json` lists the expected differences, each with its reason. A listed test that starts passing fails the run too.
- After a sync: `packages/sdk/ab/ab-osaswap.mjs` (SDK vs osaswap.com; `AB_WIDGET=<url>` for the widget vs the SDK) and `packages/sdk/ab/style-diff.mjs` (the widget's computed styles vs osaswap.com's, element by element, on `test-page/clean.html`; `AB_THEME=light` with `test-page/clean-light.html` for the light theme). Any verdict other than SAME is a bug to explain.
- SDK typecheck (`scripts/typecheck.mjs`) fails only on errors outside the copy; errors inside OsaSwap's files are listed with `--verbose`.

## Conventions

- Strict TypeScript, ESM, `moduleResolution: "Bundler"`, `.js` extensions on relative imports.
- BigInt for amounts. Assets and networks in requests are OsaSwap's lower-case names.
- The fee account in tests is `hive:altera.app` (OsaSwap's real fee account), not branding.
