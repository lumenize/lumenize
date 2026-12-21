// Two edits to one recipe at once keep both people's words in its long text fields.
import { textMerge, type Stored } from '@lumenize/resources/frontend';
import { client } from './nebula';
import type { Recipe } from './ontology';

let registered = false;

export function registerRecipeMerge() {
  if (registered) return;
  registered = true;
  client.resources.onTransactionResourceResolution('Recipe', (_rid, resolution) => {
    if (resolution.kind !== 'conflict-pending') return;
    const server = resolution.server.value as Stored<Recipe>;
    const local = resolution.local.value as Stored<Recipe>;
    const base = resolution.base.value as Stored<Recipe>;
    const merge = (field: 'ingredients' | 'method') =>
      textMerge(server[field] ?? '', local[field] ?? '', base[field] ?? '');
    // The longer history is the one that moved on; keep it.
    const history = local.history.length > server.history.length ? local.history : server.history;
    const stage = history[history.length - 1]?.stage ?? server.stage;
    return {
      kind: 'use-this',
      value: { ...server, ingredients: merge('ingredients'), method: merge('method'), history, stage },
    };
  });
}
