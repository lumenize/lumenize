import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/** The node every person's own almanac node sits under. */
export const ALMANACS_NODE_ID = 'b7d3e2a4-5c61-4f8e-9a2b-3e6c1d4f7a90';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANACS_NODE_ID, rootNodeId, 'almanacs', 'Almanacs'),
  ]);
}
