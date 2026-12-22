// Whose almanac this is, its settings, and round-making, shared by the pages.
import { client, store } from './nebula';
import { ALMANAC_NODE_ID } from './ontology';
import type { Hemisphere } from './seasons';

/**
 * The person's own almanac: the node under `almanac` that grants them `admin`.
 * Each keeper has one, so the page they open is theirs. A workspace admin holds no
 * grant until they begin their own, which `beginAlmanac` makes.
 */
export function myAlmanacNodeId(): string | undefined {
  const me = client.claims.sub;
  const nodes = store.resources._OrgNode as Record<string, { value?: { parents: string[]; grants: Record<string, string> }; meta?: { deleted?: boolean } } | undefined>;
  return Object.entries(nodes).find(([, n]) =>
    n?.value && !n.meta?.deleted && n.value.parents.includes(ALMANAC_NODE_ID) && n.value.grants[me] === 'admin')?.[0];
}

/** Whether the person may make an almanac of their own under `almanac` (a workspace admin may). */
export function mayBeginAlmanac(): boolean | undefined {
  const p = client.resources.permissionAt(ALMANAC_NODE_ID);
  return p === undefined ? undefined : p === 'admin';
}

/** Make the person's own almanac: a fresh node under `almanac`, granting them `admin`. */
export async function beginAlmanac(): Promise<string> {
  const id = crypto.randomUUID();
  const profile = store.lmz.profiles[client.claims.profileId]?.value;
  const who = profile?.name ?? profile?.nickname;
  await client.orgTree.ensureNode(
    id, ALMANAC_NODE_ID, `keeper-${id.slice(0, 8)}`, who ? `${who}'s almanac` : 'My almanac',
    [{ sub: client.claims.sub, permission: 'admin' }],
  );
  return id;
}

let beginning: Promise<string> | null = null;
/** The person's own almanac, made on first need (their first recipe, or their hemisphere). */
export async function ensureMyAlmanac(): Promise<string> {
  const existing = myAlmanacNodeId();
  if (existing) return existing;
  beginning ??= beginAlmanac().finally(() => { beginning = null; });
  return beginning;
}

/** Each almanac's one settings record. */
export function settingsId(nodeId: string): string {
  return `settings-${nodeId}`;
}

export function hemisphere(): Hemisphere {
  const node = myAlmanacNodeId();
  return (node ? store.resources.AlmanacSettings[settingsId(node)]?.value?.hemisphere : undefined) ?? 'northern';
}

export async function setHemisphere(h: Hemisphere) {
  const node = await ensureMyAlmanac();
  const entry = store.resources.AlmanacSettings[settingsId(node)];
  if (entry?.value) {
    entry.value.hemisphere = h;
    return;
  }
  await client.resources.transaction({
    [settingsId(node)]: { op: 'create', typeName: 'AlmanacSettings', nodeId: node, value: { hemisphere: h } },
  });
}

type List = { name: string; items: { text: string; done: boolean }[] };

/**
 * Start a round of a recipe. Copied from an earlier round, it keeps that round's learning
 * and preparing notes and its lists (each item unticked), and remembers where it came from.
 */
export async function startRound(
  recipeId: string,
  nodeId: string,
  from?: { id: string; learning: string; preparing: string; lists: List[] },
): Promise<string> {
  const id = crypto.randomUUID();
  const lists: List[] = from
    ? from.lists.map((l) => ({ name: l.name, items: l.items.map((i) => ({ text: i.text, done: false })) }))
    : [{ name: 'Shopping', items: [] }, { name: "Who's coming", items: [] }];
  await client.resources.transaction({
    [id]: {
      op: 'create', typeName: 'Round', nodeId,
      value: {
        recipe: recipeId,
        stage: 'imagining',
        moves: [{ stage: 'imagining', at: new Date().toISOString() }],
        ...(from ? { copiedFrom: from.id } : {}),
        imagining: { notes: '' },
        learning: { notes: from?.learning ?? '' },
        preparing: { notes: from?.preparing ?? '' },
        remembering: { notes: '' },
        reflecting: { notes: '' },
        lists,
      },
    },
  });
  return id;
}
