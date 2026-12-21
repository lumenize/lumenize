import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/** The node every person's own almanac sits under. Each almanac is a node of its own beneath it. */
export const ALMANACS_NODE_ID = 'b7e3c1a2-5d4f-4a8e-9c6b-2f1e0d3a7b58';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANACS_NODE_ID, rootNodeId, 'almanacs', 'Almanacs'),
  ]);
}
