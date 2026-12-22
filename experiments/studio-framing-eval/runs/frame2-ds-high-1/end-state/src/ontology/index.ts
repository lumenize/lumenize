import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/** The node every person's almanac hangs beneath. */
export const ALMANACS_NODE_ID = '7a3f1c2e-9b4d-4e6a-8c1f-2d5b8e0a4c93';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANACS_NODE_ID, rootNodeId, 'almanacs', 'Almanacs'),
  ]);
}
