import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

/** The node every almanac entry attaches to. */
export const ALMANAC_NODE_ID = '7a3c1e50-0000-4000-8000-0000000a1b01';

export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await Promise.allSettled([
    orgTree.ensureNode(ALMANAC_NODE_ID, rootNodeId, 'almanac', 'Almanac'),
  ]);
}
