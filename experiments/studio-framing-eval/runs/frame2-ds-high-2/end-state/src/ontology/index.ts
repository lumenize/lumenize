import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/** The node every person's almanac hangs under. */
export const ALMANAC_NODE_ID = '7a3c1d20-4b8e-4f61-9c2a-5d0e8f7b1a34';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANAC_NODE_ID, rootNodeId, 'almanac', 'Almanac'),
  ]);
}
