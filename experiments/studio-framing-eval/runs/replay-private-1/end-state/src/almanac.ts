import { computed } from 'vue';
import { client, store } from './nebula';
import { ALMANACS_NODE_ID } from './ontology';

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

export const STAGES = ['imagining', 'learning', 'preparing', 'remembering', 'reflecting'] as const;
export type Stage = (typeof STAGES)[number];

export const ARCHETYPES = ['dream', 'grow', 'drift', 'roam', 'gather', 'celebrate', 'explore', 'rest'] as const;
export type Archetype = (typeof ARCHETYPES)[number];

export const SEASON_LABEL: Record<Season, string> = {
  spring: 'Spring', summer: 'Summer', autumn: 'Autumn', winter: 'Winter',
};

export const STAGE_LABEL: Record<Stage, string> = {
  imagining: 'Imagining',
  learning: 'Learning',
  preparing: 'Preparing',
  remembering: 'Remembering',
  reflecting: 'Reflecting',
};

export const STAGE_INVITE: Record<Stage, string> = {
  imagining: 'What is it, and what made you think of it?',
  learning: 'The recipe, and what you have picked up along the way.',
  preparing: 'A plan for the day — the recipe, what to buy, who is coming.',
  remembering: 'How it went, and what you would do differently.',
  reflecting: 'Looking back over the years, and what it has come to mean.',
};

export const ARCHETYPE_LABEL: Record<Archetype, string> = {
  dream: 'Dream', grow: 'Grow', drift: 'Drift', roam: 'Roam',
  gather: 'Gather', celebrate: 'Celebrate', explore: 'Explore', rest: 'Rest',
};

/** Soft tinted badge for an entry's season. */
export const SEASON_TINT: Record<Season, string> = {
  spring: 'bg-spring/15 text-spring border-spring/30',
  summer: 'bg-summer/15 text-summer border-summer/30',
  autumn: 'bg-autumn/15 text-autumn border-autumn/30',
  winter: 'bg-winter/15 text-winter border-winter/30',
};

/** Solid season colour, for the spine of a card. */
export const SEASON_BAR: Record<Season, string> = {
  spring: 'bg-spring', summer: 'bg-summer', autumn: 'bg-autumn', winter: 'bg-winter',
};

/** The season a date falls in, read for the hemisphere the person chose. */
export function seasonOf(date: Date, hemisphere: 'northern' | 'southern'): Season {
  const m = date.getMonth();
  const north: Season = m === 11 || m <= 1 ? 'winter' : m <= 4 ? 'spring' : m <= 7 ? 'summer' : 'autumn';
  if (hemisphere === 'northern') return north;
  const flip: Record<Season, Season> = { spring: 'autumn', summer: 'winter', autumn: 'spring', winter: 'summer' };
  return flip[north];
}

export function formatDay(d: Date | string): string {
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

/** The current user's id. Read through a function: claims are not there at module load. */
const me = () => client.claims.sub;

/**
 * The node of the person's own almanac: the one under `almanacs` where they hold
 * `admin` through a grant of their own. `undefined` until the page holds the tree,
 * `null` when they have none yet.
 */
export const myAlmanacNodeId = computed<string | null | undefined>(() => {
  const nodes = store.resources._OrgNode;
  if (!nodes || Object.keys(nodes).length === 0) return undefined;
  for (const [id, node] of Object.entries(nodes)) {
    const v = node?.value;
    if (!v || node.meta?.deleted) continue;
    if (!v.parents?.includes(ALMANACS_NODE_ID)) continue;
    if (v.grants?.[me()] === 'admin' && client.resources.permissionAt(id) === 'admin') return id;
  }
  return null;
});

/**
 * Make the person's own almanac node when they have none and may make one — the
 * person who runs the workspace holds no grant and may do everything.
 */
export async function ensureMyAlmanac(): Promise<string | null> {
  if (myAlmanacNodeId.value) return myAlmanacNodeId.value;
  if (client.resources.permissionAt(ALMANACS_NODE_ID) !== 'admin') return null;
  const nodeId = crypto.randomUUID();
  await client.orgTree.ensureNode(nodeId, ALMANACS_NODE_ID, `almanac-${me().slice(0, 8)}`, 'My almanac');
  await client.orgTree.setPermission(nodeId, me(), 'admin');
  return nodeId;
}

/** The person's own almanac settings, kept at the id of the person. */
export const myAlmanac = computed(() => store.resources.Almanac?.[me()]);

export const hemisphere = computed<'northern' | 'southern'>(() => myAlmanac.value?.value?.hemisphere ?? 'northern');

export async function ensureAlmanac(nodeId: string): Promise<void> {
  if (await client.resources.read('Almanac', me()) !== null) return;
  try {
    await client.resources.transaction({
      [me()]: { op: 'create', typeName: 'Almanac', nodeId, value: { hemisphere: 'northern' } },
    });
  } catch (err) {
    if (await client.resources.read('Almanac', me()) === null) throw err;
  }
}

export async function setHemisphere(next: 'northern' | 'southern'): Promise<void> {
  const snap = store.resources.Almanac[me()];
  if (!snap?.value) return;
  await client.resources.transaction({
    [me()]: { op: 'update', typeName: 'Almanac', value: { ...snap.value, hemisphere: next } },
  });
}

/** The entries of the person's own almanac, as a live query at their node. */
export function useEntries() {
  const query = computed(() => {
    const nodeId = myAlmanacNodeId.value;
    if (!nodeId) return null;
    return store.queryCurrent({ typeName: 'Entry', nodeId, allowScan: true });
  });
  const ids = computed(() => query.value?.ids);
  const readError = computed(() => query.value?.readError);
  const rows = computed(() => (ids.value ?? []).flatMap((id) => {
    const snap = store.resources.Entry[id];
    return snap?.value ? [{ id, snap }] : [];
  }));
  return { ids, readError, rows };
}

/** When an entry last moved, as a number for sorting. */
export function lastMovedAt(snap: { value?: { moves?: { at: Date }[] } }): number {
  const moves = snap?.value?.moves ?? [];
  const last = moves[moves.length - 1];
  const at = last?.at;
  if (!at) return 0;
  const t = new Date(at).getTime();
  return Number.isNaN(t) ? 0 : t;
}
