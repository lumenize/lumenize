import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/**
 * The node every person's own almanac hangs beneath. A page never creates it: the
 * hook below does, when the Star moves onto a new ontology version.
 */
export const ALMANACS_NODE_ID = '3a7f1c2e-5b64-4d8a-9e21-6c0f4b7d8a13';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANACS_NODE_ID, rootNodeId, 'almanacs', 'Almanacs'),
  ]);
}
