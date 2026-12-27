import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

// One node for each set of entries the experiment measures. An app would have one.
export const SETS = {
  '5000x2k': '10000000-0000-4000-8000-000000000001',
  '5000x500': '10000000-0000-4000-8000-000000000002',
  '1000x2k': '10000000-0000-4000-8000-000000000003',
  empty: '10000000-0000-4000-8000-000000000004',
} as const;

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  for (const [name, id] of Object.entries(SETS)) await orgTree.ensureNode(id, rootNodeId, `almanac-${name}`, `Almanac ${name}`);
}
