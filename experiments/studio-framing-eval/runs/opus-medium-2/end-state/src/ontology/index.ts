import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/** Every person's almanac is a node beneath this one. */
export const ALMANACS_NODE_ID = 'b7e3c1a4-5d2f-4e8a-9c61-3f0a2d7e9b15';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANACS_NODE_ID, rootNodeId, 'almanacs', 'Almanacs'),
  ]);
}
