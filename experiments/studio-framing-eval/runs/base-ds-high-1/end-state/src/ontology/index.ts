import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/**
 * The node every keeper's own almanac hangs under. Each person gets a node of
 * their own beneath it, so one notebook is never another's.
 */
export const ALMANACS_NODE_ID = '7a3e9c14-5b2d-4f8a-9c61-2d4e8b7f0a35';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANACS_NODE_ID, rootNodeId, 'almanacs', 'Almanacs'),
  ]);
}
