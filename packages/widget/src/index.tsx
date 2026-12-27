/**
 * React: OsaSwap's swap as a component. It renders <osaswap-swap>, the same
 * element a plain page gets from one script tag, and maps props to its
 * attributes and events.
 *
 *   <OsaSwap feeAccount="myapp" feeBps={25} onSubmitted={(id) => ...} />
 */
import { createElement, useEffect, useRef, type CSSProperties, type ReactElement } from 'react';
import './osaswap-swap.js';

/** Signs and broadcasts the operations; resolves to the transaction id. */
export type OsaSwapBroadcast = (
	ops: unknown[],
	keyType: string
) => Promise<string | { txId?: string; id?: string } | void>;

/** The part of an Aioha instance the card uses (an Aioha instance fits). */
export interface OsaSwapAioha {
	getCurrentUser(): string | undefined;
	isLoggedIn(): boolean;
	signAndBroadcastTx(ops: never[], keyType: never): Promise<unknown>;
	on?(event: never, listener: never): unknown;
	off?(event: never, listener?: never): unknown;
}

export interface OsaSwapProps {
	/** Hive account that receives your fee (no @). Without it, no fee. */
	feeAccount?: string;
	/** Your fee in basis points, 1-1000 (25 = 0.25%). */
	feeBps?: number;
	/** The fee's name on the card, Review and receipt. Default "App fee". */
	feeLabel?: string;
	/** Default mainnet. One network per page. */
	network?: 'mainnet' | 'testnet';
	/** Your Reown (WalletConnect) project id, for phone/QR wallets. */
	reownProjectId?: string;
	/** An Ethereum RPC to read balances and gas through. */
	ethRpcUrl?: string;
	/** Pair to open on: btc, eth, usdc, hive, hbd or a Magi token. */
	from?: string;
	to?: string;
	/** OsaSwap's dark (default) or light theme. */
	theme?: 'dark' | 'light';
	/** osaswap.com's "POWERED BY MAGI NETWORK / Swap native assets" above the card. Default false. */
	heading?: boolean;
	/** The three tags under the card. Default false. */
	tags?: boolean;
	/** osaswap.com's page panel behind the card. Default false: the swap window alone. */
	background?: boolean;
	/** Your app's Aioha instance, with the user logged in: the card signs as that user. */
	aioha?: OsaSwapAioha | null;
	/** With onBroadcast: the Hive account it signs for. */
	username?: string;
	/** Your own signer (Keychain, HiveSigner, a backend...). Wins over aioha. */
	onBroadcast?: OsaSwapBroadcast;
	/** URL of osaswap-swap.css when you host it yourself; "none" if you load it. */
	stylesheet?: string;
	/** A swap was signed and sent; the id its receipt shows. */
	onSubmitted?: (txId: string) => void;
	/** A send failed; the message the card shows. */
	onError?: (message: string) => void;
	/** A swap paid with Bitcoin: the address the user was given to send to. */
	onDepositAddress?: (address: string) => void;
	className?: string;
	style?: CSSProperties;
}

const flag = (v: boolean | undefined) => (v === true ? 'on' : undefined);

export function OsaSwap(props: OsaSwapProps): ReactElement {
	const ref = useRef<HTMLElement | null>(null);
	const { onSubmitted, onError, onDepositAddress, aioha, username, onBroadcast } = props;
	// The host login is set as properties (objects and functions do not fit attributes).
	useEffect(() => {
		const el = ref.current as (HTMLElement & Record<string, unknown>) | null;
		if (!el) return;
		el.aioha = aioha ?? null;
		el.username = username ?? null;
		el.onBroadcast = onBroadcast ?? null;
	}, [aioha, username, onBroadcast]);
	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		const sub = (e: Event) => onSubmitted?.(String((e as CustomEvent).detail?.txId ?? ''));
		const err = (e: Event) => onError?.(String((e as CustomEvent).detail?.message ?? ''));
		const dep = (e: Event) =>
			onDepositAddress?.(String((e as CustomEvent).detail?.address ?? ''));
		el.addEventListener('osaswap-submitted', sub);
		el.addEventListener('osaswap-error', err);
		el.addEventListener('osaswap-deposit-address', dep);
		return () => {
			el.removeEventListener('osaswap-submitted', sub);
			el.removeEventListener('osaswap-error', err);
			el.removeEventListener('osaswap-deposit-address', dep);
		};
	}, [onSubmitted, onError, onDepositAddress]);
	return createElement('osaswap-swap', {
		ref,
		'fee-account': props.feeAccount,
		'fee-bps': props.feeBps === undefined ? undefined : String(props.feeBps),
		'fee-label': props.feeLabel,
		network: props.network,
		'reown-project-id': props.reownProjectId,
		'eth-rpc-url': props.ethRpcUrl,
		from: props.from,
		to: props.to,
		theme: props.theme,
		heading: flag(props.heading),
		tags: flag(props.tags),
		background: flag(props.background),
		stylesheet: props.stylesheet,
		className: props.className,
		style: { display: 'block', ...props.style }
	});
}

// ---- 0.0.x names, kept so existing code still compiles -----------------------

/** @deprecated The 0.0.x props. Use OsaSwap / OsaSwapProps. */
export interface MagiQuickSwapProps {
	/** Your Aioha instance with the user logged in (as 0.0.x). */
	aioha?: OsaSwapAioha | null;
	/** The logged-in user, for onBroadcast. */
	username?: string;
	/** network and referral are read; the rest is OsaSwap's own now. */
	config?: { network?: 'vsc-mainnet' | 'vsc-testnet'; referral?: { beneficiary: string; bps: number } | null };
	pools?: unknown;
	prices?: unknown;
	keyType?: unknown;
	defaultAssetIn?: string;
	defaultAssetOut?: string;
	defaultSlippageBps?: number;
	availableBalance?: bigint;
	onSuccess?: (txId: string) => void;
	onError?: (err: Error) => void;
	/** Your own signer, as 0.0.x: resolves to { txId }. Wins over aioha. */
	onBroadcast?: OsaSwapBroadcast;
	className?: string;
}

let warned = false;

/** @deprecated Renders OsaSwap with the 0.0.x props mapped onto it. */
export function MagiQuickSwap(p: MagiQuickSwapProps): ReactElement {
	const ignored = (['pools', 'prices', 'keyType', 'availableBalance', 'defaultSlippageBps'] as const).filter(
		(k) => p[k] !== undefined
	);
	if (ignored.length && !warned) {
		warned = true;
		console.warn(
			`MagiQuickSwap: ${ignored.join(', ')} no longer apply. The widget is OsaSwap's swap and brings its own wallets, pools and prices. See OsaSwap / OsaSwapProps.`
		);
	}
	const referral = p.config?.referral ?? null;
	return OsaSwap({
		// The element takes vsc-mainnet / vsc-testnet as they are and refuses any
		// other value (never mainnet by default).
		network: (p.config?.network ?? 'mainnet') as 'mainnet' | 'testnet',
		feeAccount: referral?.beneficiary,
		feeBps: referral?.bps,
		from: p.defaultAssetIn?.toLowerCase(),
		to: p.defaultAssetOut?.toLowerCase(),
		onSubmitted: p.onSuccess,
		onError: p.onError ? (m) => p.onError!(new Error(m)) : undefined,
		aioha: p.aioha,
		username: p.username,
		onBroadcast: p.onBroadcast,
		className: p.className
	});
}
