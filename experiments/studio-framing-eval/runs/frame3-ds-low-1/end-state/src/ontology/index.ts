import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/**
 * The node every almanac hangs under. Each person's own almanac is a node beneath it,
 * granted to that person alone, and their entries attach to it.
 */
export const ALMANACS_NODE_ID = '3b1f7c2e-9a4d-4e6b-8c1f-2d5a7e9b0c31';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANACS_NODE_ID, rootNodeId, 'almanacs', 'Almanacs'),
  ]);
}
