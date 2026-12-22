import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/**
 * The node every person's almanac hangs under. Each person gets a node of their own
 * beneath it, and every recipe they write attaches there.
 */
export const ALMANAC_NODE_ID = '7a3f9c21-5b6e-4d8a-9f10-2c4e6b8d0a13';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANAC_NODE_ID, rootNodeId, 'almanac', 'Almanac'),
  ]);
}
