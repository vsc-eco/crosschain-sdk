<!--
  The account chip and its menu from OsaSwap's shell header
  (src/lib/redesign/AltShell.svelte at OSASWAP_COMMIT, pinned by hash in
  scripts/sync-osaswap.mjs): who is connected, "Switch user" for a Hive login
  (OsaSwap's SwitchUserPanel, mounted in Widget.svelte as the (authed) layout
  mounts it) and "Log out". The widget leaves the site's header out, and
  without this a reader who connected in the card could not see the account,
  switch it or sign out.

  Taken from AltShell: the account name and picture, isHiveSession,
  openSwitchUser, handleLogout, toggle/closeMenus, the Escape close, the
  avatarChip and accountPopup snippets and their CSS.
  Changed: a press outside the menu closes it through a window listener, not
  AltShell's full-page scrim. The chip sits inside <main>, whose entry
  animation leaves a transform on it, so a position: fixed scrim there would
  cover <main> only (and an embed should not swallow the host page's clicks).
  And scrolling does not close it: AltShell closes on scroll for its phone
  menus, which are position: fixed; this one is absolute and moves with the
  chip, and on a long host page a scroll right after the tap (momentum, or
  the browser bringing the chip into view) closed it as it opened.
  Left out: the redirect after logging out (the swap route is public there,
  so it never runs for it), the hover-opened nav menus, and the rule hiding
  the name below 760px (the site hides it to fit its header's other controls;
  this row has none).
-->
<script lang="ts">
	import { getAuth } from '$lib/auth/store';
	import { getAccountNameFromAuth } from '$lib/getAccountName';
	import { getProfilePicUrl } from '$lib/auth/hive/getProfilePicUrl';
	import { switchUserPanelOpen } from '$lib/auth/switchUserStore';
	import { ChevronDown, LogOut, Users } from '@lucide/svelte';

	const auth = $derived(getAuth()());
	const account = $derived(getAccountNameFromAuth(auth));
	const connected = $derived(!!auth.value);

	let avatarUrl = $state<string | null>(null);
	$effect(() => {
		const did = auth.value?.did;
		avatarUrl = null;
		if (!did) return;
		let live = true;
		getProfilePicUrl(did, 'small')
			.then((url) => {
				if (live) avatarUrl = url;
			})
			.catch(() => {});
		return () => {
			live = false;
		};
	});

	let open = $state(false);
	const isHiveSession = $derived(auth.value?.provider === 'aioha');

	function toggle() {
		open = !open;
	}
	function closeMenus() {
		open = false;
	}
	function openSwitchUser() {
		closeMenus();
		switchUserPanelOpen.set(true);
	}
	async function handleLogout() {
		closeMenus();
		await auth.value?.logout?.();
	}
	function onKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') closeMenus();
	}
	let wrap = $state<HTMLElement>();
	function onPointerDown(e: PointerEvent) {
		if (open && wrap && !(e.target instanceof Node && wrap.contains(e.target))) closeMenus();
	}
</script>

<svelte:window onkeydown={onKeydown} onpointerdown={onPointerDown} />

{#if connected && auth.value?.hostLogin}
	<!-- The host app's login (hostLogin.ts): the app owns it, so no menu. -->
	<div class="osa-account-row">
		<div class="menu-wrap">
			<span class="account account-static">
				{@render avatarChip()}
				<span class="account-name">{account}</span>
			</span>
		</div>
	</div>
{:else if connected}
	<div class="osa-account-row">
		<div class="menu-wrap" bind:this={wrap}>
			<button
				class={['account', { open }]}
				type="button"
				aria-expanded={open}
				aria-haspopup="menu"
				onclick={toggle}
			>
				{@render avatarChip()}
				<span class="account-name">{account}</span>
				<ChevronDown size={14} />
			</button>
			{#if open}
				{@render accountPopup()}
			{/if}
		</div>
	</div>
{/if}

{#snippet avatarChip()}
	<span class="avatar">
		{#if avatarUrl}
			<img src={avatarUrl} alt="" onerror={() => (avatarUrl = null)} />
		{:else}
			{(account ?? '?').charAt(0).toUpperCase()}
		{/if}
	</span>
{/snippet}

{#snippet accountPopup()}
	<div class="popup popup-right">
		<div class="popup-head">
			{@render avatarChip()}
			<span class="popup-account">{account}</span>
		</div>
		{#if isHiveSession}
			<button class="popup-item" type="button" onclick={openSwitchUser}>
				<span class="popup-title"><Users size={14} /> Switch user</span>
				<span class="popup-hint">Add, switch or remove a Hive account</span>
			</button>
		{/if}
		<button class="popup-item" type="button" onclick={handleLogout}>
			<span class="popup-title"><LogOut size={14} /> Log out</span>
			<span class="popup-hint">
				{isHiveSession ? 'Sign out of this account' : 'Disconnect your wallet'}
			</span>
		</button>
	</div>
{/snippet}

<style lang="scss">
	/* The widget's own: where the chip sits. The site has it at the end of its
	   header; here it ends a row above the card, at the card's width, and its
	   menu draws over the card as the site's header menu draws over the page. */
	.osa-account-row {
		position: relative;
		z-index: 5;
		display: flex;
		justify-content: flex-end;
		width: 100%;
		max-width: 470px;
		margin: 0 auto 12px;
	}

	/* From AltShell. */
	.menu-wrap {
		position: relative;
	}
	.popup {
		position: absolute;
		top: calc(100% + 6px);
		left: 0;
		z-index: 20;
		min-width: 240px;
		padding: 6px;
		border-radius: 18px;
		background: var(--alt-modal);
		border: 1px solid var(--alt-card-border);
		box-shadow: 0 16px 48px rgba(0, 0, 0, 0.35);
	}
	.popup-right {
		left: auto;
		right: 0;
	}
	.popup-head {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 12px 10px;
		margin-bottom: 4px;
		border-bottom: 1px solid var(--alt-card-border);
	}
	.popup-account {
		font-size: 14px;
		font-weight: 700;
		color: var(--alt-tx);
		overflow-wrap: anywhere;
	}
	.popup-item {
		display: flex;
		flex-direction: column;
		gap: 1px;
		padding: 10px 12px;
		border-radius: 12px;
		text-decoration: none;
		width: 100%;
		box-sizing: border-box;
		text-align: left;
		background: none;
		border: 0;
		font: inherit;
		cursor: pointer;
	}
	.popup-item:hover {
		background: var(--alt-chip);
	}
	.popup-title {
		display: flex;
		align-items: center;
		gap: 7px;
		font-size: 14px;
		font-weight: 700;
		color: var(--alt-tx);
	}
	.popup-hint {
		font-size: 12px;
		font-weight: 500;
		color: var(--alt-mut);
	}
	.account {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 5px 10px 5px 5px;
		border-radius: 999px;
		background: var(--alt-chip);
		border: 1px solid var(--alt-card-border);
		color: var(--alt-tx);
		text-decoration: none;
		font: inherit;
		cursor: pointer;
	}
	.account:hover,
	.account.open {
		background: var(--alt-chip-hover);
	}
	/* The host app's login: shown, not a menu. */
	.account.account-static {
		cursor: default;
		padding-right: 12px;
	}
	.account.account-static:hover {
		background: var(--alt-chip);
	}
	.avatar {
		width: 28px;
		height: 28px;
		border-radius: 999px;
		background: linear-gradient(135deg, #7b74ff, #5b54e0);
		color: #fff;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-size: 13px;
		font-weight: 800;
		overflow: hidden;
		flex: none;
		img {
			width: 100%;
			height: 100%;
			border-radius: inherit;
			object-fit: cover;
			display: block;
		}
	}
	.account-name {
		font-size: 14px;
		font-weight: 700;
		max-width: 12ch;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	@media (max-width: 560px) {
		.account {
			padding: 3px 7px 3px 3px;
			gap: 5px;
		}
		.avatar {
			width: 26px;
			height: 26px;
			font-size: 12px;
		}
	}
</style>
