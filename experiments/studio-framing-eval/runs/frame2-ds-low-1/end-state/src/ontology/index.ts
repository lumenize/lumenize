import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/** The node every person's own almanac hangs under. */
export const ALMANAC_NODE_ID = '7c1e4a52-9b3d-4f6a-8e21-5d0b7c9a3e14';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANAC_NODE_ID, rootNodeId, 'almanac', 'Almanacs'),
  ]);
}
