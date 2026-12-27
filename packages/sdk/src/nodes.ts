/**
 * OsaSwap's node pick (src/lib/nodeSelection/select.ts), loaded on its
 * own before the engine. OsaSwap's GraphQL client and Hive client take their
 * node when they are first evaluated (client.ts `currentGqlUrl`, dhive.ts), from
 * the pick its probes cached on an earlier visit. The SDK runs the same probes
 * first (freshest node within OsaSwap's tolerance, then the fastest), so the
 * engine starts on a node that is current: a node still resyncing is never the
 * one a quote and its minimum come from.
 */
export { refreshNode } from '$lib/nodeSelection/select';
