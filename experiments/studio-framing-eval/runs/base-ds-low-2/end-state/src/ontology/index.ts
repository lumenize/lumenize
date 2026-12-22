import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/** The node every person's own almanac hangs beneath. */
export const ALMANACS_NODE_ID = '7c1f4a52-9b3d-4e6a-8f20-1d5c8b7e4a91';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANACS_NODE_ID, rootNodeId, 'almanacs', 'Almanacs'),
  ]);
}
