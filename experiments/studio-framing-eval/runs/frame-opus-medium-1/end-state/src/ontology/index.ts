import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/** The node the almanac's recipes, rounds and settings live under. */
export const ALMANAC_NODE_ID = 'b7e3c9a2-4f1d-4a6e-9c8b-2d5f7a1e3c90';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANAC_NODE_ID, rootNodeId, 'almanac', 'Almanac'),
  ]);
}
