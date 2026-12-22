import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/** The node every Recipe and Occasion of the almanac lives under. */
export const ALMANAC_NODE_ID = 'a1f4c2d8-5b6e-4a70-9c31-7d2e8f4b1a05';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANAC_NODE_ID, rootNodeId, 'almanac', 'Almanac'),
  ]);
}
