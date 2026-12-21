import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/**
 * The shelf every person's own almanac hangs under. One node per person is made
 * beneath it — that node is their almanac, and their entries attach to it.
 */
export const ALMANACS_NODE_ID = '3d9f4a21-6c8b-4e2a-9f1d-7b5c8e0a2d43';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANACS_NODE_ID, rootNodeId, 'almanacs', 'Almanacs'),
  ]);
}
