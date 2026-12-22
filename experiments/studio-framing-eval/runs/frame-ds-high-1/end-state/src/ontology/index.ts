import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/** The node every recipe in the almanac lives under. */
export const ALMANAC_NODE_ID = 'a1b2c3d4-0000-4000-8000-0000000a1b2c';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANAC_NODE_ID, rootNodeId, 'almanac', 'Almanac'),
  ]);
}
