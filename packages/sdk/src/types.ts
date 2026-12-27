/**
 * The SDK's public types. Kept apart from the engine (OsaSwap's code), so the
 * published declarations name only these.
 */

/** Where a side of the swap is: Hive mainnet, Magi, Bitcoin or Ethereum. */
export type Chain = 'hive' | 'magi' | 'btc' | 'eth';

/** An asset on a chain. `asset` is OsaSwap's lowercase symbol: hive, hbd,
 *  btc, eth, usdc, or a Magi token's symbol (from `assets()`). */
export interface Side {
	asset: string;
	network: Chain;
}

/** A swap signed by a Hive account: paid from its Hive wallet (HIVE, HBD) or
 *  from its Magi balance (any asset it holds there). */
export interface SwapRequest {
	/** The Hive account that signs and pays. Optional for `quote`/`check`. */
	username?: string;
	from: Side;
	to: Side;
	/** Decimal amount of `from.asset`, e.g. "10" or "0.5". */
	amount: string;
	/** Who is paid: a Hive name (Hive, Magi), a Bitcoin address (Bitcoin), a 0x
	 *  address (Ethereum), or an EVM/Bitcoin address or DID (Magi). Defaults to
	 *  `username` when the output settles on Hive or Magi, as OsaSwap fills it. */
	recipient?: string;
	/** Default 100 (1%), OsaSwap's default. 1 to 5000. */
	slippageBps?: number;
}

/** A swap paid with Bitcoin: the user sends BTC to the address returned. */
export interface BtcSwapRequest {
	to: Side;
	/** Decimal BTC, e.g. "0.0002". At least 0.0001 (so a refund can pay its fee). */
	amount: string;
	recipient?: string;
	/** Where the BTC goes back if the swap does not complete. */
	refundTo?: string;
	/** A Hive login, if any: fills the default recipient. It is not a refund
	 *  target (OsaSwap drops a hive: refund); the BTC goes back to the address that
	 *  sent it, or to `refundTo`. */
	username?: string;
	slippageBps?: number;
}

export interface Quote {
	assetIn: string;
	assetOut: string;
	/** Smallest units of the input. */
	amountIn: bigint;
	/** What the recipient gets, after the integrator fee (smallest units). */
	expectedOutput: bigint;
	/** The least the swap pays out, after the integrator fee. The router is held
	 *  to this before the fee (`raw.minAmountOut`). */
	minAmountOut: bigint;
	slippageBps: number;
	/** The pools' own fee for this size, in bps (OsaSwap's fee guard reads it). */
	poolFeeBps: number;
	priceImpactPct: number;
	/** The assets the route passes through, e.g. ["hive", "hbd", "btc"]. */
	route: string[];
	/** OsaSwap's calculateRouteSwap result, before the integrator fee. */
	raw: {
		expectedOutput: bigint;
		minAmountOut: bigint;
		baseFee: bigint;
		clpFee: bigint;
		totalFee: bigint;
		feeBps: number;
	};
}

export interface AssetInfo {
	/** As OsaSwap shows it (TESTS/TBD on testnet). */
	symbol: string;
	/** The value to pass as `Side.asset`. */
	asset: string;
	name: string;
	decimals: number;
	/** A Magi token from the token registry (exists on Magi only). */
	custom: boolean;
	contractId?: string;
	/** Where it is paid out when the swap settles on a mainnet. */
	payoutNetwork: Chain;
}

export interface BtcSwapAddress {
	/** The Bitcoin address to pay, checked against the BTC contract's own. */
	address: string;
	/** The mapping-bot instruction the address is bound to. */
	instruction: string;
	amountBtc: string;
	/** BIP21, for a QR code. */
	uri: string;
	quote: Quote;
}

/** Signs and broadcasts Hive operations; returns the transaction id. */
export type SignFn = (operations: unknown[], keyType: unknown) => Promise<string>;

/** Aioha, or anything with its `signAndBroadcastTx`. */
export interface AiohaLike {
	signAndBroadcastTx(
		operations: unknown[],
		keyType: unknown
	): Promise<{
		success: boolean;
		result?: string;
		error?: string;
		/** Aioha's code; 4001 is the user's own refusal (nothing broadcast). */
		errorCode?: number;
	}>;
}

export interface Fee {
	/** The Hive account paid the fee (`name`, `@name` or `hive:name`). */
	account: string;
	/** Basis points, 1-1000 (the router's cap). 25 = 0.25%. */
	bps: number;
}
