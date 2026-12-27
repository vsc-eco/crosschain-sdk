/** The Integrate section: one tab per way in, each with the code to copy. */
export interface Snippet {
	id: string;
	tab: string;
	blurb: string;
	code: string;
}

export const SNIPPETS: Snippet[] = [
	{
		id: 'script',
		tab: 'Script tag',
		blurb:
			'Any page, no framework, no build step. The element loads its own stylesheet, fonts and chunks from beside the script, so serve the whole dist/ folder of @vsc.eco/crosschain-widget (or use a CDN that serves npm packages). Your users connect their wallet in the card.',
		code: `<script type="module" src="/osaswap/osaswap-swap.js"></script>

<osaswap-swap
  fee-account="yourapp"
  fee-bps="25"
  theme="dark"
></osaswap-swap>

<!-- That is all. 0.25% of every swap goes to @yourapp's Magi balance. -->`
	},
	{
		id: 'react',
		tab: 'React',
		blurb: 'The same card as a component. Props are the attributes in camelCase, plus the three events as callbacks.',
		code: `import { OsaSwap } from '@vsc.eco/crosschain-widget';

export function SwapPage() {
  return (
    <OsaSwap
      feeAccount="yourapp"
      feeBps={25}
      feeLabel="YourApp fee"
      theme="light"
      from="hive"
      to="btc"
      onSubmitted={(txId) => console.log('sent', txId)}
      onError={(message) => console.warn(message)}
      onDepositAddress={(address) => console.log('BTC to', address)}
    />
  );
}`
	},
	{
		id: 'aioha',
		tab: 'Your login: Aioha',
		blurb:
			"Your app already logs users in with Aioha? Pass the instance: the card shows that user's balances and signs every swap through it (active key), with no second Connect. It follows your app's login, account switch and logout.",
		code: `import { OsaSwap } from '@vsc.eco/crosschain-widget';
import type { Aioha } from '@aioha/aioha';

export function Swap({ aioha }: { aioha: Aioha }) {
  return <OsaSwap aioha={aioha} feeAccount="yourapp" feeBps={25} />;
}

// Without React: set it as a property (objects do not fit attributes).
// document.querySelector('osaswap-swap').aioha = aioha;`
	},
	{
		id: 'keychain',
		tab: 'Your login: Keychain',
		blurb:
			'No Aioha: onBroadcast hands you the finished operations and the key they need; you sign them however your app signs (here Hive Keychain) and return the transaction id. The card does everything else: quote, checks, Review, receipt.',
		code: `const el = document.querySelector('osaswap-swap');
el.username = 'alice';
el.onBroadcast = (ops, keyType) =>
  new Promise((resolve, reject) => {
    if (!window.hive_keychain) return reject(new Error('Hive Keychain is not installed'));
    window.hive_keychain.requestBroadcast(
      'alice',
      ops,
      keyType === 'posting' ? 'Posting' : 'Active',
      (res) => (res.success ? resolve(res.result.id) : reject(new Error(res.message)))
    );
  });

// React: <OsaSwap username="alice" onBroadcast={...} />`
	},
	{
		id: 'signer',
		tab: 'Your login: own signer',
		blurb:
			'onBroadcast takes any signer: a backend, a hardware wallet, @hiveio/dhive. It wins over aioha when both are set. Never ask users to type a private key into a web page; this pattern is for your own keys, held where your app keeps secrets.',
		code: `import { Client, PrivateKey, type Operation } from '@hiveio/dhive';

const client = new Client(['https://api.hive.blog', 'https://api.deathwing.me']);
const key = PrivateKey.fromString(process.env.HIVE_ACTIVE_WIF!); // never hard-code it

<OsaSwap
  username="yourbot"
  onBroadcast={async (ops) => {
    // A key with no popup signs whatever it is handed: refuse anything but the swap.
    const call = ops.at(-1) as [string, { json: string }] | undefined;
    if (call?.[0] !== 'custom_json' || JSON.parse(call[1].json).action !== 'execute') throw new Error('not a swap');
    const r = await client.broadcast.sendOperations(ops as Operation[], key);
    return r.id; // or { txId: r.id }
  }}
/>`
	},
	{
		id: 'sdk',
		tab: 'SDK (no card)',
		blurb:
			"Your own UI, a wallet's swap tab or a bot: the same quotes, refusals and operations as osaswap.com, with no card. Nothing is signed unless you call swap() with an Aioha instance.",
		code: `import { createMagi } from '@vsc.eco/crosschain-sdk';

const magi = createMagi({ fee: { account: 'yourapp', bps: 25 } });

const req = {
  username: 'alice',
  from: { asset: 'hbd', network: 'hive' },
  to: { asset: 'btc', network: 'btc' },
  amount: '10',
  recipient: 'bc1q...'
};

const quote = await magi.quote(req);     // expectedOutput, minAmountOut (sats), route
const why = await magi.check(req);       // null, or OsaSwap's reason to hold it
const { ops, keyType } = await magi.buildSwap(req); // sign with your wallet

// or let the SDK sign and send:
// const { txId } = await createMagi({ fee, aioha }).swap(req);`
	},
	{
		id: 'btc',
		tab: 'Bitcoin address',
		blurb:
			'A swap paid with Bitcoin from any wallet: no Hive login needed. Show the address (or the bitcoin: URI as a QR code); the swap pays out on Hive, Magi or Ethereum. If it does not complete, the BTC goes back to the address that sent it.',
		code: `import { createMagi } from '@vsc.eco/crosschain-sdk';

const magi = createMagi({ fee: { account: 'yourapp', bps: 25 } });
const { address, uri, amountBtc, quote } = await magi.btcSwapAddress({
  to: { asset: 'hive', network: 'hive' },
  amount: '0.001',      // the BTC the user sends (at least 0.0001)
  recipient: 'alice'    // who gets the HIVE
});
// The instruction carries the minimum output: send this amount, or ask again.`
	},
	{
		id: 'tokens',
		tab: 'Token list',
		blurb:
			"Magi tokens are read live from the indexer's token registry and the router's pools, in the widget and the SDK alike. A token listed on Magi today is in your card today, without a release.",
		code: `import { createMagi } from '@vsc.eco/crosschain-sdk';

const assets = await createMagi().assets();
// [{ symbol: 'HIVE', asset: 'hive', decimals: 3, custom: false, ... },
//  { symbol: 'BTC', asset: 'btc', ... },
//  { symbol: '3SP', asset: '3sp', custom: true, contractId: 'vsc1...', ... }, ...]`
	},
	{
		id: 'legacy',
		tab: 'From 0.0.x',
		blurb:
			'Code written for 0.0.x keeps working: <MagiQuickSwap> and <magi-quickswap> render the new card. aioha, username and onBroadcast work as before; config.referral becomes your fee, now on every swap. pools, prices and keyType are not read: the card reads its own.',
		code: `// Unchanged 0.0.x code, now OsaSwap's card:
import { MagiQuickSwap } from '@vsc.eco/crosschain-widget';

<MagiQuickSwap
  aioha={aioha}
  username={username}
  config={{ network: 'vsc-mainnet', referral: { beneficiary: 'yourapp', bps: 25 } }}
  defaultAssetIn="HBD"
  defaultAssetOut="BTC"
  onSuccess={(txId) => console.log(txId)}
/>

// New code: <OsaSwap aioha={aioha} feeAccount="yourapp" feeBps={25} from="hbd" to="btc" />`
	}
];
