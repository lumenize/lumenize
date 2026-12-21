import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/** The node every keeper's own almanac hangs under. */
export const ALMANACS_NODE_ID = '7c4a1e02-5b8d-4f3a-9c61-2d8e0f4a7b13';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANACS_NODE_ID, rootNodeId, 'almanacs', 'Almanacs'),
  ]);
}
