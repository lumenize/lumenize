/**
 * `ontology.md`'s hook block, in a folder laid out as an app's `src/ontology/`. The block is
 * `@check-example`'d against this file, and `ontology-hook.test.ts` runs its hook through the facet
 * and in-process.
 */
import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/** The node every page lists Deals under. */
export const DEALS_NODE_ID = '6f1c2a90-0000-4000-8000-00000000d001';
/** The node closed Deals move to. */
export const ARCHIVE_NODE_ID = '6f1c2a90-0000-4000-8000-00000000d002';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(DEALS_NODE_ID, rootNodeId, 'deals', 'Deals'),
    orgTree.ensureNode(ARCHIVE_NODE_ID, rootNodeId, 'archive', 'Archive'),
  ]);
}
