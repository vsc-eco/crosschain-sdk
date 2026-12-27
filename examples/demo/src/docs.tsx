/** The docs, on the page (the READMEs say the same, at more length). */
export function Docs({ repo }: { repo: string }) {
	return (
		<section className="wrap docs" id="docs">
			<h2>Docs</h2>
			<p className="muted">
				Two packages: <code>@vsc.eco/crosschain-widget</code> (the card) and <code>@vsc.eco/crosschain-sdk</code> (the
				same swaps with no UI). Both are built from OsaSwap&apos;s own code, pinned to one OsaSwap commit: what they
				quote, refuse and ask the wallet to sign is what osaswap.com does for the same swap. Full READMEs:{' '}
				<a href={`${repo}/tree/main/packages/widget`} target="_blank" rel="noreferrer">
					widget
				</a>
				,{' '}
				<a href={`${repo}/tree/main/packages/sdk`} target="_blank" rel="noreferrer">
					SDK
				</a>
				.
			</p>

			<h3>Install</h3>
			<div className="code">
				<pre>
					<code>{`pnpm add @vsc.eco/crosschain-widget react react-dom   # the card (React optional: see Script tag)
pnpm add @vsc.eco/crosschain-sdk                      # headless`}</code>
				</pre>
			</div>

			<h3>What it swaps</h3>
			<div className="table-scroll">
				<table>
					<thead>
						<tr>
							<th>Paid with</th>
							<th>Paid out</th>
							<th>The user signs</th>
							<th>If it does not complete</th>
						</tr>
					</thead>
					<tbody>
						<tr>
							<td>HIVE or HBD from a Hive wallet</td>
							<td>HIVE/HBD on Hive, BTC on Bitcoin, ETH/USDC on Ethereum, any asset or Magi token on Magi</td>
							<td>a transfer to vsc.gateway and the router call, active key</td>
							<td>sent back to the Hive account</td>
						</tr>
						<tr>
							<td>Any Magi balance</td>
							<td>the same</td>
							<td>the router call, active key</td>
							<td>the call fails, the balance stays</td>
						</tr>
						<tr>
							<td>BTC from any Bitcoin wallet</td>
							<td>HIVE/HBD on Hive, any asset on Magi, ETH/USDC on Ethereum</td>
							<td>nothing: the user sends BTC to the address given</td>
							<td>refunded on Bitcoin to the sending address</td>
						</tr>
						<tr>
							<td>ETH or USDC from Ethereum (widget)</td>
							<td>HIVE/HBD on Hive, BTC on Bitcoin, any asset on Magi; ETH can also buy USDC on Ethereum</td>
							<td>the Ethereum deposit (USDC: an approval first)</td>
							<td>refunded to the Ethereum address that sent it</td>
						</tr>
					</tbody>
				</table>
			</div>
			<p>
				The minimums and refusals are OsaSwap&apos;s: a swap paid with Bitcoin needs at least 0.0001 BTC, a Bitcoin
				payout has to clear the dust limit after the miner fee, an Ethereum payout has to clear the bridge&apos;s
				minimum after its proof fee. The card and <code>check()</code> name the minimum when an amount is below it.
			</p>

			<h3>Widget attributes</h3>
			<div className="table-scroll">
				<table>
					<tbody>
						<tr><td><code>fee-account</code></td><td>The Hive account that receives your fee (no @). Without it, no fee.</td></tr>
						<tr><td><code>fee-bps</code></td><td>Your fee in basis points, 1 to 1000 (25 = 0.25%). Needs <code>fee-account</code>.</td></tr>
						<tr><td><code>fee-label</code></td><td>The fee&apos;s name on the card, Review and receipt. Default &quot;App fee&quot;.</td></tr>
						<tr><td><code>theme</code></td><td><code>dark</code> (default) or <code>light</code>: OsaSwap&apos;s two themes.</td></tr>
						<tr><td><code>network</code></td><td><code>mainnet</code> (default) or <code>testnet</code>. Any other value and the widget does not start.</td></tr>
						<tr><td><code>from</code>, <code>to</code></td><td>The pair to open on: <code>btc</code>, <code>eth</code>, <code>usdc</code>, <code>hive</code>, <code>hbd</code> or a Magi token.</td></tr>
						<tr><td><code>reown-project-id</code></td><td>Your Reown (WalletConnect) project id, for phone and QR wallets. Get one at cloud.reown.com; OsaSwap&apos;s may be refused on your domain.</td></tr>
						<tr><td><code>eth-rpc-url</code></td><td>An Ethereum RPC to read balances and gas through.</td></tr>
						<tr><td><code>heading=&quot;on&quot;</code></td><td>osaswap.com&apos;s &quot;POWERED BY MAGI NETWORK / Swap native assets&quot; above the card.</td></tr>
						<tr><td><code>tags=&quot;on&quot;</code></td><td>The three tags under the card.</td></tr>
						<tr><td><code>background=&quot;on&quot;</code></td><td>osaswap.com&apos;s page background behind the card. Without these three the widget is the swap window alone.</td></tr>
						<tr><td><code>stylesheet</code></td><td>The URL of <code>osaswap-swap.css</code> if you host it elsewhere; <code>none</code> if you load it yourself.</td></tr>
					</tbody>
				</table>
			</div>
			<p>React props are the same names in camelCase (<code>feeAccount</code>, <code>feeBps</code>, <code>reownProjectId</code>...); <code>heading</code>, <code>tags</code> and <code>background</code> are booleans.</p>

			<h3>Your app&apos;s login (properties)</h3>
			<div className="table-scroll">
				<table>
					<tbody>
						<tr><td><code>aioha</code></td><td>An Aioha instance with a user logged in. The card shows that user&apos;s balances and signs through it; it follows the instance&apos;s login, account switch and logout.</td></tr>
						<tr><td><code>username</code> + <code>onBroadcast</code></td><td><code>(ops, keyType) =&gt; Promise&lt;txId&gt;</code>: the card hands you the finished operations and the key they need (<code>active</code>); you sign and broadcast, and return the transaction id (a string, or <code>{'{ txId }'}</code>). A rejection shows its message on the card. Wins over <code>aioha</code>.</td></tr>
					</tbody>
				</table>
			</div>
			<p>
				Set them as JavaScript properties (<code>el.aioha = aioha</code>) or React props; objects and functions do not
				fit attributes. Without them the card connects its own wallet. While your login is set, the account above the
				card has no Switch user or Log out: your app owns the login. If your user is logged out, the card offers its
				own Connect.
			</p>

			<h3>Events</h3>
			<div className="table-scroll">
				<table>
					<thead>
						<tr><th>Event</th><th>detail</th><th>React</th></tr>
					</thead>
					<tbody>
						<tr><td><code>osaswap-submitted</code></td><td><code>{'{ txId }'}</code>: a swap was signed and sent</td><td><code>onSubmitted(txId)</code></td></tr>
						<tr><td><code>osaswap-error</code></td><td><code>{'{ message }'}</code>: a send failed, with the card&apos;s message</td><td><code>onError(message)</code></td></tr>
						<tr><td><code>osaswap-deposit-address</code></td><td><code>{'{ address }'}</code>: a swap paid with Bitcoin, the address the user was given</td><td><code>onDepositAddress(address)</code></td></tr>
					</tbody>
				</table>
			</div>

			<h3>Your fee</h3>
			<ul>
				<li>Charged on every swap, as OsaSwap charges its own. The router takes it once, at the HBD point of the route, and pays it to your account on Magi.</li>
				<li>Hive and Magi swaps carry it as <code>beneficiary</code> and <code>ref_bps</code> in the router call; swaps paid with Bitcoin or Ethereum carry the same two keys in their instruction.</li>
				<li>1 to 1000 bps. The account must exist (on testnet: on the Hive testnet); if it does not, nothing is charged.</li>
				<li>The card shows it as its own row, under <code>fee-label</code>, on the card, in Review and on the receipt. SDK quotes are after your fee.</li>
			</ul>

			<h3>SDK</h3>
			<div className="table-scroll">
				<table>
					<thead>
						<tr><th>Method</th><th>Returns</th></tr>
					</thead>
					<tbody>
						<tr><td><code>createMagi({'{ network?, fee?, aioha? }'})</code></td><td>The client. One network per process.</td></tr>
						<tr><td><code>assets()</code></td><td>What it lists today, Magi tokens included: <code>symbol</code>, <code>asset</code>, <code>decimals</code>, <code>custom</code>, <code>contractId</code>, <code>payoutNetwork</code>.</td></tr>
						<tr><td><code>quote(req)</code></td><td><code>expectedOutput</code>, <code>minAmountOut</code> (smallest units, after your fee), <code>route</code>, <code>priceImpactPct</code>, <code>raw</code>. Needs no account.</td></tr>
						<tr><td><code>check(req)</code></td><td><code>null</code>, or the reason OsaSwap would hold the swap. With <code>username</code>, balances are read.</td></tr>
						<tr><td><code>buildSwap(req)</code></td><td><code>{'{ ops, keyType, quote }'}</code>: what OsaSwap would ask the wallet to sign. Nothing is signed.</td></tr>
						<tr><td><code>swap(req)</code></td><td><code>{'{ ops, quote, txId }'}</code>: built, signed with <code>aioha</code>, broadcast.</td></tr>
						<tr><td><code>btcSwapAddress(req)</code></td><td><code>{'{ address, instruction, amountBtc, uri, quote }'}</code> for a swap paid with Bitcoin.</td></tr>
					</tbody>
				</table>
			</div>
			<div className="code">
				<pre>
					<code>{`interface SwapRequest {
  username?: string;      // the Hive account that pays and signs
  from: { asset: string; network: 'hive' | 'magi' | 'btc' | 'eth' };
  to:   { asset: string; network: 'hive' | 'magi' | 'btc' | 'eth' };
  amount: string;         // decimal, in from.asset
  recipient?: string;     // Hive name, Magi address, bc1..., 0x...; default: username for Hive and Magi
  slippageBps?: number;   // 1 to 5000, default 100 (1%)
}`}</code>
				</pre>
			</div>
			<p>
				<code>buildSwap()</code>, <code>swap()</code> and <code>btcSwapAddress()</code> throw <code>SwapRefused</code>{' '}
				with the reason <code>check()</code> would give. When the wallet fails, <code>swap()</code> throws a plain{' '}
				<code>Error</code> that says the swap may already be on chain: check the account history before swapping
				again (only the user&apos;s own refusal, code 4001, is a <code>SwapRefused</code>). Before anything is signed, the operations are checked against
				the request (pair, amount, recipient); anything else is refused unsigned. Swaps paid with ETH or USDC are in
				the widget only for now. That check is the SDK's: with <code>onBroadcast</code> the card does not check the operations,
				your signer gets what the card built, so check them before you sign.
			</p>

			<h3>Look</h3>
			<ul>
				<li>OsaSwap&apos;s own card in its dark or light theme, the window alone by default. The element loads its stylesheet itself.</li>
				<li>Your page&apos;s inherited styles (root font size, <code>text-align</code>, <code>text-transform</code>, ...) stop at the card, and reset stylesheets (Tailwind preflight, Bootstrap) leave it as it is. Two kinds of page rule still reach it: <code>!important</code> on bare elements and <code>*</code> rules; scope those to your own content.</li>
				<li><code>--osaswap-padding</code> sets the space around the card; <code>--osaswap-radius</code> the corners of the background, when it is on.</li>
			</ul>

			<h3>Rules of the page</h3>
			<ul>
				<li>One widget per page: a second one does not start, and says so in the console. The pair, the login, the fee and the dialogs belong to the page.</li>
				<li>One network per page (and per process for the SDK); the widget and the SDK on one page share it.</li>
				<li>Nothing goes through your server. The card talks to Magi, Hive, Bitcoin and Ethereum nodes from the browser, picking nodes that are at the chain tip.</li>
			</ul>

			<h3>Coming from 0.0.x</h3>
			<ul>
				<li><code>&lt;MagiQuickSwap&gt;</code> and <code>&lt;magi-quickswap&gt;</code> still render: they are this card. <code>aioha</code>, <code>username</code> and <code>onBroadcast</code> work as before; <code>config.referral</code> becomes your fee, now on every swap.</li>
				<li><code>pools</code>, <code>prices</code>, <code>keyType</code>, <code>availableBalance</code> and <code>defaultSlippageBps</code> are not read: the card reads its own pools and prices and asks for the key the swap needs.</li>
				<li>The SDK&apos;s <code>buildQuickSwap()</code>, <code>quickSwap()</code>, <code>getBtcDepositAddress()</code>, <code>getBalance()</code> and <code>getAccountRc()</code> still exist and run OsaSwap&apos;s code. <code>--magi-*</code> CSS variables no longer restyle anything.</li>
			</ul>
		</section>
	);
}
