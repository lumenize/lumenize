/**
 * Stands in for a generated app's `src/nebula.ts`, so the doc's components import `client` and
 * `store` from `./nebula` as an app's do. The test sets both before it mounts anything.
 */
import type { FactoryResult } from '@lumenize/resources/frontend';

export let client: FactoryResult['client'];
export let store: FactoryResult['store'];

export function useNebula(result: Pick<FactoryResult, 'client' | 'store'>): void {
  client = result.client;
  store = result.store;
}
