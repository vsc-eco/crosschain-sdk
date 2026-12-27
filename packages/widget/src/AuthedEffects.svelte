<!--
  What OsaSwap's (authed)/+layout.svelte does for the swap route, '/', which
  is a public route there (redesign/publicRoutes.ts): poll the connected
  account's balances, remember the wallet kind, and reconnect a Reown wallet
  once on load. On a public route a failed reconnect only sets the cooldown;
  it never opens a dialog or navigates. Rendered inside AuthInjector, whose
  context getAuth() reads.
-->
<script lang="ts">
	import { onDestroy } from 'svelte';
	import { getAuth, loginRetry } from '$lib/auth/store';
	import { startAccountPolling, stopAccountPolling } from '$lib/stores/currentBalance';
	import { ensureWalletConnection } from '$lib/auth/reown/reconnect';
	import { osaLocalStorage } from '../shims/storage';

	let auth = $derived(getAuth()());

	$effect(() => {
		if (!auth.value) return;
		startAccountPolling(auth);
		osaLocalStorage.setItem('last_connection', auth.value.provider);
	});

	let reconnectTried = false;
	$effect(() => {
		if ($loginRetry === 'logout') return;
		if ($loginRetry === 'cooldown') {
			if (auth.value) loginRetry.set('retry');
			return;
		}
		if (auth.value || reconnectTried) return;
		if (osaLocalStorage.getItem('last_connection') !== 'reown') return;
		reconnectTried = true;
		(async () => {
			const success = await ensureWalletConnection();
			if (!success) loginRetry.set('cooldown');
		})();
	});

	onDestroy(() => stopAccountPolling());
</script>
