import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/** The node every person's almanac sits under. */
export const ALMANACS_NODE_ID = '7a3e5c21-9b4d-4f6a-8c2e-1d5b7f9a3c40';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANACS_NODE_ID, rootNodeId, 'almanacs', 'Almanacs'),
  ]);
}
