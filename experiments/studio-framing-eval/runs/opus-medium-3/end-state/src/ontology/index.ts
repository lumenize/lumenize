import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/** The node every person's almanac hangs under. Each almanac is a node of its own beneath it. */
export const ALMANACS_NODE_ID = '5b0e3c9a-7d41-4f2e-9a6c-1e8d2b4f7a90';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANACS_NODE_ID, rootNodeId, 'almanacs', 'Almanacs'),
  ]);
}
