import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/**
 * The node every person's own almanac sits under. Each person's almanac is a node of
 * its own beneath this one, and every entry they keep attaches to that node — so a
 * grant on a person's node reaches their entries and nothing else.
 */
export const ALMANACS_NODE_ID = 'a1f0c3d2-5b7e-4a91-9c6d-2e8f4b0a7c11';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANACS_NODE_ID, rootNodeId, 'almanacs', 'Almanacs'),
  ]);
}
