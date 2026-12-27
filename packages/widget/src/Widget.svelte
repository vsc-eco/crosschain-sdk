<!--
  The widget: OsaSwap's swap route inside the same wrappers osaswap.com puts
  around it (root layout: AuthInjector + ConnectModal; authed layout: the
  effects in AuthedEffects and SwitchUserPanel; AltShell: .alt-root /
  .alt-page / .alt-mesh, and its header's account chip in AccountChip). The
  rest of the site's header, the footer, floating coins and landing sections
  are not part of it.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import AuthInjector from '$lib/auth/AuthInjector.svelte';
	import ConnectModal from '$lib/auth/ConnectModal.svelte';
	import { refreshAllNodes } from '$lib/nodeSelection/select';
	import { cleanOldLocalStorage } from '$lib/cleanup';
	import SwapScreen from '../generated/SwapScreen.svelte';
	import AuthedEffects from './AuthedEffects.svelte';
	import AccountChip from './AccountChip.svelte';
	import SwitchUserPanel from '$lib/auth/SwitchUserPanel.svelte';
	import { provideHost } from '../shims/events';

	let {
		host,
		showHeading = false,
		showTags = false,
		background = false,
		theme = 'dark'
	}: {
		host: HTMLElement;
		showHeading?: boolean;
		showTags?: boolean;
		background?: boolean;
		theme?: 'dark' | 'light';
	} = $props();
	const light = $derived(theme === 'light');

	// svelte-ignore state_referenced_locally -- the host element never changes
	provideHost(host);

	// The root layout's onMount, in its order. Its console self-XSS warning is
	// left out: the console is the host page's.
	onMount(() => {
		cleanOldLocalStorage();
		refreshAllNodes();
	});
</script>

<!-- The theme as osaswap.com sets it: dark-theme / light-theme (colors.scss)
     and .alt-light on .alt-root (redesign.scss). -->
<div
	class={['osaswap-widget', 'osa-embed', light ? 'light-theme' : 'dark-theme']}
	class:osa-embed-bare={!background}
>
	<!-- As on osaswap.com: AuthInjector around everything; the shell
	     (.alt-root, .alt-page, <main>) inside it; the switch-user panel and the
	     Connect dialog after the shell, outside .alt-root. Inside it they would
	     read .alt-root's --dash-* remaps (overlay, buttons) instead of the
	     theme's own values, and <main>'s entry transform would move their
	     position: fixed off the viewport. -->
	<AuthInjector>
		<AuthedEffects />
		<div class={['alt-root', { 'alt-light': light }]}>
			<div class="alt-page osa-embed-page">
				{#if background}<div class="alt-mesh" aria-hidden="true"></div>{/if}
				<main class="osa-embed-main">
					<AccountChip />
					<SwapScreen {showHeading} {showTags} />
				</main>
			</div>
		</div>
		<SwitchUserPanel />
		<ConnectModal />
	</AuthInjector>
</div>
