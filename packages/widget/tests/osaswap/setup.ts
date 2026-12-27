/**
 * Setup for OsaSwap's own tests (vitest.osaswap.config.ts).
 *
 * They expect OsaSwap's own fee, 0.25% to hive:altera.app, so the copy is given
 * that fee here, before any OsaSwap module loads (swap.ts reads it when it is
 * evaluated). Nothing from OsaSwap is imported here: a test's vi.mock must
 * still be the first to load the module it mocks.
 */
import { configure } from '../../shims/config';

configure({ feeBeneficiary: 'hive:altera.app', feeBps: 25 });

// OsaSwap's tests read some of its files by a path from the repo root.
process.chdir(new URL('../../osaswap/', import.meta.url).pathname);
