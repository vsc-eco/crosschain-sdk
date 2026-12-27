/**
 * The integrator's fee in every instruction OsaSwap's own builders write, run
 * through the same patched copy the widget ships. Worst case on length: a
 * 16-character Hive account at the router's 1000 bps cap.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { configure } from '../shims/config';
import * as swap from '$lib/magiTransactions/hive/vscOperations/swap';
import {
	buildEvmSwapInstruction,
	MAX_DEPOSIT_RECIPIENT_BYTES,
	MAX_DEPOSIT_RECIPIENT_BYTES_V2
} from '$lib/magiTransactions/eth/evmSwapDeposit';
import { buildBtcSwapInstruction } from '$lib/magiTransactions/bitcoin/swapDeposit';
import { Coin, Network } from '$lib/sendswap/utils/sendOptions';

const applyFee = (swap as unknown as { __osaApplyFee(): void }).__osaApplyFee;
const LONGEST = 'hive:abcdefghijklmnop';
const EVM = '0x1111111111111111111111111111111111111111';
const TAPROOT = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';
const bytes = (s: string) => new TextEncoder().encode(s).length;

function setFee(account: string | null, bps: number) {
	configure({ feeBeneficiary: account, feeBps: bps });
	applyFee();
}

beforeEach(() => setFee(LONGEST, 1000));
afterAll(() => setFee(null, 0));

describe('fee constants follow the element', () => {
	it('reads the configured account and rate', () => {
		expect(swap.ALTERA_FEE_BENEFICIARY).toBe(LONGEST);
		expect(swap.ALTERA_FEE_BPS).toBe(1000);
		expect(swap.swapPaysAlteraFee()).toBe(true);
		expect(swap.applyAlteraFeeBig(100000n)).toBe(90000n);
	});
	it('no account: no fee anywhere', () => {
		setFee(null, 0);
		expect(swap.swapPaysAlteraFee()).toBe(false);
		expect(swap.alteraFeePct()).toBe(0);
	});
});

describe('ETH (calldata, no length bound)', () => {
	it('carries the fee and lowers the floor by it', () => {
		const r = buildEvmSwapInstruction({
			recipient: 'abcdefghijklmnop',
			toCoin: Coin.hive.value,
			toNetwork: Network.hiveMainnet.value,
			minAmountOut: '100000'
		});
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.paysAlteraFee).toBe(true);
		expect(r.instruction).toBe(
			`swap_to=hive:abcdefghijklmnop&asset_out=hive&min_amount_out=90000&destination_chain=HIVE&beneficiary=${LONGEST}&ref_bps=1000`
		);
	});
	it('without a fee, the instruction is the plain swap', () => {
		setFee(null, 0);
		const r = buildEvmSwapInstruction({
			recipient: 'alice',
			toCoin: Coin.hbd.value,
			toNetwork: Network.hiveMainnet.value,
			minAmountOut: '100000'
		});
		expect(r.ok && r.instruction).toBe(
			'swap_to=hive:alice&asset_out=hbd&min_amount_out=100000&destination_chain=HIVE'
		);
	});
});

describe('USDC (MagiDepositV2: 256 bytes) fits the fee for every receiver', () => {
	const cases = [
		['a 16-character Hive name', 'abcdefghijklmnop', Coin.hbd.value, Network.hiveMainnet.value],
		['an Ethereum account on Magi (its full DID)', EVM, Coin.hbd.value, Network.magi.value],
		['a taproot address on Bitcoin', TAPROOT, Coin.btc.value, Network.btcMainnet.value]
	] as const;
	it.each(cases)('%s', (_n, recipient, toCoin, toNetwork) => {
		const r = buildEvmSwapInstruction({
			recipient,
			fromCoin: Coin.usdc.value,
			channel: 'deposit_recipient',
			recipientCap: MAX_DEPOSIT_RECIPIENT_BYTES_V2,
			toCoin,
			toNetwork,
			minAmountOut: '18446744073709551615'
		});
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.paysAlteraFee).toBe(true);
		expect(r.instruction).toMatch(new RegExp(`(beneficiary|b)=${LONGEST}&(ref_bps|r)=1000$`));
		expect(bytes(r.instruction)).toBeLessThanOrEqual(MAX_DEPOSIT_RECIPIENT_BYTES_V2);
	});
});

describe('USDC on a bridge without MagiDepositV2 (128 bytes)', () => {
	const v1 = (recipient: string, toCoin: string, toNetwork: string) =>
		buildEvmSwapInstruction({
			recipient,
			fromCoin: Coin.usdc.value,
			channel: 'deposit_recipient',
			recipientCap: MAX_DEPOSIT_RECIPIENT_BYTES,
			toCoin,
			toNetwork,
			minAmountOut: '18446744073709551615'
		});
	it('an Ethereum account on Magi still fits, at exactly 128 bytes', () => {
		const r = v1(EVM, Coin.hbd.value, Network.magi.value);
		expect(r.ok && r.paysAlteraFee).toBe(true);
		expect(r.ok && bytes(r.instruction)).toBe(MAX_DEPOSIT_RECIPIENT_BYTES);
	});
	it('a taproot payout does not: the fee is dropped, as osaswap.com drops its own', () => {
		const r = v1(TAPROOT, Coin.btc.value, Network.btcMainnet.value);
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.paysAlteraFee).toBe(false);
		expect(r.instruction).not.toMatch(/beneficiary|&b=/);
		expect(bytes(r.instruction)).toBeLessThanOrEqual(MAX_DEPOSIT_RECIPIENT_BYTES);
	});
});

describe('BTC (mapping bot instruction)', () => {
	it('carries the fee', () => {
		const r = buildBtcSwapInstruction({
			recipient: 'abcdefghijklmnop',
			toCoin: Coin.hive.value,
			toNetwork: Network.hiveMainnet.value,
			amountSats: 50000,
			refundTo: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq',
			minAmountOut: '783906',
			testnet: false
		});
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		const q = new URLSearchParams(r.instruction);
		expect(q.get('beneficiary')).toBe(LONGEST);
		expect(q.get('ref_bps')).toBe('1000');
		expect(q.get('swap_to')).toBe('hive:abcdefghijklmnop');
	});
	it('without a fee, no fee keys', () => {
		setFee(null, 0);
		const r = buildBtcSwapInstruction({
			recipient: 'alice',
			toCoin: Coin.hive.value,
			toNetwork: Network.hiveMainnet.value,
			amountSats: 50000,
			refundTo: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq',
			minAmountOut: '783906',
			testnet: false
		});
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.instruction).not.toMatch(/beneficiary|ref_bps/);
	});
});
