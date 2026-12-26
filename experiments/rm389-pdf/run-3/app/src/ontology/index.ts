import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/** The node every recipe is created under, and the node the recipe list queries at. */
export const RECIPES_NODE_ID = 'a1c4e7b2-3f5d-4a8e-9b6c-2d7f0e1a4b83';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(RECIPES_NODE_ID, rootNodeId, 'recipes', 'Recipes'),
  ]);
}
