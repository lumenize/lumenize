import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/** The node every person's almanac hangs beneath. */
export const ALMANACS_NODE_ID = 'a1f2c3d4-5b6e-4f70-8a91-2c3d4e5f6a7b';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANACS_NODE_ID, rootNodeId, 'almanacs', 'Almanacs'),
  ]);
}
