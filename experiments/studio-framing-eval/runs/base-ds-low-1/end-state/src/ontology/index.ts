import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/**
 * The node every person's own almanac hangs under. One node per person sits beneath it,
 * and a person's entries attach to their own node — so each almanac is theirs alone.
 */
export const ALMANACS_NODE_ID = '3f1a7c20-9b4d-4e62-8a15-6c2d0e9b7f41';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANACS_NODE_ID, rootNodeId, 'almanacs', 'Almanacs'),
  ]);
}
