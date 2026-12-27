# @vsc.eco/crosschain-core

OsaSwap's swap math as pure functions: no network, no framework.

`calculateSwap`, `calculateTwoHopSwap`, `calculateRouteSwap` and the rest are OsaSwap's own `calc.ts` (re-exported from the copy pinned in `packages/widget/osaswap/`), so a quote made with them is the quote osaswap.com shows for the same pool reserves. BigInt throughout.

## Install

```sh
pnpm add @vsc.eco/crosschain-core
```

## Usage

```ts
import { calculateSwap, CoinAmount } from '@vsc.eco/crosschain-core';

const amount = CoinAmount.fromDecimal('10', 'HBD');

// reserves of the pool, in smallest units: the input side, then the output side
const { expectedOutput, minAmountOut, totalFee, feeBps } = calculateSwap(
  amount.raw,
  reserveIn,
  reserveOut,
  100 // slippage, in bps
);
```

The fee model is the router's: the protocol fee (8 bps of the output, quoted at the stabilizer's 2x cap, so the quote is a floor) and the slip fee, with OsaSwap's rule for how they combine (`slipFeeRuleInForce()`). `tests/math.test.ts` works one real pool state through by hand.

Also exported: `MAINNET_CONFIG` and `TESTNET_CONFIG` (the router, BTC mapping contract, gateway and nodes OsaSwap uses; checked against OsaSwap's source by `tests/config.test.ts`), the bps helpers, the RC sizing OsaSwap's swaps use, and `CoinAmount`.

## Not here any more (0.0.x)

The operation builders (`getHiveDepositOp`, `getHiveSwapOp`, ...) are gone: build swaps with [`@vsc.eco/crosschain-sdk`](https://github.com/vsc-eco/crosschain-sdk/tree/main/packages/sdk)'s `buildSwap()`, which returns OsaSwap's own operations for the swap.

## See also

- [`@vsc.eco/crosschain-sdk`](https://github.com/vsc-eco/crosschain-sdk/tree/main/packages/sdk): quotes, checks and operations for apps and bots.
- [`@vsc.eco/crosschain-widget`](https://github.com/vsc-eco/crosschain-sdk/tree/main/packages/widget): OsaSwap's swap card for your site.
