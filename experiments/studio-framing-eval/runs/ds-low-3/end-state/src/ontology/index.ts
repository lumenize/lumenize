import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/**
 * The node every person's almanac hangs beneath. One node per person sits under it,
 * with that person holding `admin` there, so nobody reads anyone else's almanac.
 */
export const ALMANACS_NODE_ID = 'a1b2c3d4-0000-4000-8000-00000000a001';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANACS_NODE_ID, rootNodeId, 'almanacs', 'Almanacs'),
  ]);
}
