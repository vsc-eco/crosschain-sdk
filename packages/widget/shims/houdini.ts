/**
 * `$houdini` for the widget: the ten query stores the swap code uses, built
 * from OsaSwap's own .gql documents, with Houdini's behaviour where the copied
 * code depends on it (houdini 1.5.10 / houdini-svelte 2.1.20, read 22.12):
 *
 * - `new XStore().fetch({ variables, policy })` resolves to
 *   `{ data, errors, fetching, partial, stale, source, variables }`, where
 *   `errors` is null when the server sent none. GraphQL errors do NOT throw
 *   (OsaSwap's client sets no throwOnError); a network failure or a non-JSON
 *   error response does, with Houdini's own message.
 * - The request is what Houdini's defaultFetch sends: POST to the client's
 *   url, `{ operationName, query, variables }`, its Accept/Content-Type
 *   headers, then the client's fetchParams headers on top (x-gql-upstream).
 * - Client-only directives (`@paginate`) are stripped, as Houdini's compiler
 *   strips them before a document reaches the server.
 *
 * Not kept: Houdini's normalized cache. Every fetch goes to the network.
 * 23 of the 25 calls already say NetworkOnly; the other two (the EVM-wallet
 * nonce and transaction submit) are better fresh than cached.
 */
import { writable, get, type Readable } from 'svelte/store';
import { osaFetch } from './fetch';

import AccBalance from '$lib/AccBalance.gql?raw';
import ActiveConsensus from '$lib/ActiveConsensus.gql?raw';
import SimulateContractCalls from '$lib/SimulateContractCalls.gql?raw';
import ContractsBy from '$lib/migrate/ContractsBy.gql?raw';
import GetStateByKeys from '$lib/pools/GetStateByKeys.gql?raw';
import GetAccountNonce from '$lib/magiTransactions/eth/GetAccountNonce.gql?raw';
import SubmitTransactionV1 from '$lib/magiTransactions/eth/SubmitTransactionV1.gql?raw';
import GetTransactions from '$routes/(authed)/transactions/GetTransactions.gql?raw';
import GetLedgerTxs from '$routes/(authed)/transactions/GetLedgerTxs.gql?raw';
import GetTransactionsByIds from '$routes/(authed)/transactions/GetTransactionsByIds.gql?raw';

type FetchParamsFn = () => { headers?: Record<string, string> } | undefined;

let activeClient: HoudiniClient | null = null;

export class HoudiniClient {
	url: string;
	fetchParams?: FetchParamsFn;
	throwOnError_operations: string[] = [];
	constructor(opts: { url: string; fetchParams?: FetchParamsFn }) {
		this.url = opts.url;
		this.fetchParams = opts.fetchParams;
		activeClient = this;
	}
}

/** OsaSwap's `src/client.ts` builds the one client; load it on first use (not
 *  at import, which would make client.ts and this module import each other). */
async function client(): Promise<HoudiniClient> {
	if (activeClient) return activeClient;
	await import('$src/client');
	if (!activeClient) throw new Error('OsaSwap client did not register');
	return activeClient;
}

const CLIENT_DIRECTIVES = /\s@(paginate|list|prepend|append|blocking|blocking_disable|loading|cache|manual_load|mask_enable|mask_disable|parentID|allLists|when|when_not|arguments|with|load)\b(\([^)]*\))?/g;

export function serverText(doc: string): string {
	return doc.replace(CLIENT_DIRECTIVES, '');
}

function operationName(doc: string): string {
	const m = doc.match(/\b(query|mutation)\s+([A-Za-z_][A-Za-z0-9_]*)/);
	if (!m) throw new Error('GraphQL document has no named operation');
	return m[2];
}

export interface QueryResult<T = any> {
	data: T | null;
	errors: { message: string }[] | null;
	fetching: boolean;
	partial: boolean;
	stale: boolean;
	source: string | null;
	variables: Record<string, unknown> | null;
}

const IDLE: QueryResult = {
	data: null,
	errors: null,
	fetching: false,
	partial: false,
	stale: false,
	source: null,
	variables: null
};

class QueryStore<T = any> implements Readable<QueryResult<T>> {
	private readonly text: string;
	private readonly name: string;
	private readonly state = writable<QueryResult<T>>({ ...IDLE });
	readonly observer = {
		cleanup: async () => {
			/* no cache, nothing held */
		}
	};
	constructor(doc: string) {
		this.text = serverText(doc);
		this.name = operationName(doc);
	}
	subscribe = this.state.subscribe;

	async fetch(
		args: { variables?: Record<string, unknown>; policy?: string } = {}
	): Promise<QueryResult<T>> {
		const c = await client();
		const variables = { ...(args.variables ?? {}) };
		this.state.update((s) => ({ ...s, fetching: true, variables }));
		const extra = c.fetchParams?.() ?? {};
		const res = await osaFetch(c.url, {
			method: 'POST',
			body: JSON.stringify({ operationName: this.name, query: this.text, variables }),
			...extra,
			headers: {
				Accept: 'application/graphql+json, application/json',
				'Content-Type': 'application/json',
				...(extra.headers ?? {})
			}
		});
		const ct = res.headers.get('content-type') ?? '';
		if (!res.ok && !ct.startsWith('application/json') && !ct.startsWith('application/graphql+json')) {
			this.state.update((s) => ({ ...s, fetching: false }));
			throw new Error(
				`Failed to fetch: server returned invalid response with error ${res.status}: ${res.statusText}`
			);
		}
		const body = (await res.json()) as { data?: T; errors?: { message: string }[] };
		const result: QueryResult<T> = {
			data: body.data ?? null,
			errors: !body.errors || body.errors.length === 0 ? null : body.errors,
			fetching: false,
			partial: false,
			stale: false,
			source: 'network',
			variables
		};
		this.state.set(result);
		return get(this.state);
	}
}

export class GetAccountBalanceStore extends QueryStore {
	constructor() {
		super(AccBalance);
	}
}
export class ActiveConsensusStore extends QueryStore {
	constructor() {
		super(ActiveConsensus);
	}
}
export class SimulateContractCallsStore extends QueryStore {
	constructor() {
		super(SimulateContractCalls);
	}
}
export class ContractsByStore extends QueryStore {
	constructor() {
		super(ContractsBy);
	}
}
export class GetStateByKeysStore extends QueryStore {
	constructor() {
		super(GetStateByKeys);
	}
}
export class GetAccountNonceStore extends QueryStore {
	constructor() {
		super(GetAccountNonce);
	}
}
export class SubmitTransactionV1Store extends QueryStore {
	constructor() {
		super(SubmitTransactionV1);
	}
}
export class GetTransactionsStore extends QueryStore {
	constructor() {
		super(GetTransactions);
	}
}
export class GetLedgerTxsStore extends QueryStore {
	constructor() {
		super(GetLedgerTxs);
	}
}
export class GetTransactionsByIdsStore extends QueryStore {
	constructor() {
		super(GetTransactionsByIds);
	}
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type GetTransactions$result = any;
