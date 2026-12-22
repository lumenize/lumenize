import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/** Every person's almanac is a node of its own beneath this one. */
export const ALMANACS_NODE_ID = 'b7d3a1f2-5c4e-4a9b-8e6d-2f1c0a9b7e53';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANACS_NODE_ID, rootNodeId, 'almanacs', 'Almanacs'),
  ]);
}
