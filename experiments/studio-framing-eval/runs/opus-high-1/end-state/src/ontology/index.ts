import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/** The node every person's own almanac node sits under. Each almanac is a node of its own beneath it. */
export const ALMANACS_NODE_ID = 'b7e3c1a4-5d2f-4e8a-9c6b-1f0a2d3e4c5b';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANACS_NODE_ID, rootNodeId, 'almanacs', 'Almanacs'),
  ]);
}
