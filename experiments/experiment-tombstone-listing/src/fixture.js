/**
 * The data both tables of this experiment hold, as a pure function of a write's index, so the
 * Worker that seeds it and the Node driver that checks it agree without talking.
 *
 * - **Resource `r`** is a `Deal` when `r` is even and a `Contact` when odd, 10,000 of each.
 * - **Writes 0 to 19,999** create every resource. **Writes 20,000 to 39,999** each update one
 *   resource, Deals on even writes and Contacts on odd, so each type has 10,000 changes of history.
 * - **Writes 40,000 on** delete and undelete Deals, picked so that no two picks collide:
 *   Deals 0 to 119 of the pick order are deleted, 95 to 119 are then undeleted, and 95 to 99 are
 *   deleted a second time. So 100 Deals end deleted (95 once, 5 twice), 20 end undeleted, and the
 *   table holds 125 tombstones. A listing that returns 125, or 120, is wrong.
 *
 * A write happens at moment `BASE + i` ms, one moment per write.
 */

export const END_OF_TIME = '9999-01-01T00:00:00.000Z';
export const RESOURCES = 20_000;
export const UPDATES = 20_000;
export const DELETES_AT = RESOURCES + UPDATES;
export const WRITES = DELETES_AT + 500;
export const LISTED = 100;
export const TOMBSTONES = 125;
export const BASE_MS = Date.parse('2026-11-01T00:00:00.000Z');
export const STAGES = ['open', 'qualified', 'proposal', 'won', 'lost'];

/** A 32-bit hash of two integers (murmur3's finalizer over a mix of both). */
export function hash(a, b = 0) {
  let h = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul((b | 0) + 0x7f4a7c15, 0x85ebca6b)) | 0;
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

const hex8 = (n) => n.toString(16).padStart(8, '0');
/** A UUID-shaped id, random-looking and fixed for (kind, n). */
export function uuid(kind, n) {
  const s = hex8(hash(n, kind)) + hex8(hash(n, kind + 101)) + hex8(hash(n, kind + 202)) + hex8(hash(n, kind + 303));
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-4${s.slice(13, 16)}-a${s.slice(17, 20)}-${s.slice(20, 32)}`;
}

export const momentOf = (i) => new Date(BASE_MS + i).toISOString();
export const typeOf = (r) => (r % 2 === 0 ? 'Deal' : 'Contact');
export const resourceId = (r) => uuid(2, r);
export const nodeId = (r) => uuid(1, hash(r, 7) % 400);

/** The Deal the k-th pick deletes. 97 shares no factor with 10,000, so 125 picks never repeat. */
export const pick = (k) => 2 * ((k * 97) % 10_000);

/** What write `i` does: `{ r, kind }`, or null where the sequence has no write. */
export function writeOf(i) {
  if (i < RESOURCES) return { r: i, kind: 'create' };
  if (i < DELETES_AT) {
    const r = (hash(i, 3) % (RESOURCES / 2)) * 2 + (i % 2);
    return { r, kind: 'update' };
  }
  const k = i - DELETES_AT;
  if (k < 120) return { r: pick(k), kind: 'delete' };
  if (k >= 200 && k < 225) return { r: pick(95 + (k - 200)), kind: 'undelete' };
  if (k >= 400 && k < 405) return { r: pick(95 + (k - 400)), kind: 'delete' };
  return null;
}

const FILLER = 'Spoke with the buyer about renewal terms and the rollout plan for the next two quarters. ';

/** The stored text of resource `r` as write `i` leaves it: structured-clone's JSON, a Date wrapped. */
export function valueOf(r, i) {
  const h = hash(r, i);
  const common = { notes: FILLER.repeat(1 + (h % 2)).trimEnd(), updated: { $type: 'date', iso: momentOf(i) } };
  if (typeOf(r) === 'Deal') return JSON.stringify({ title: `Deal ${r}`, stage: STAGES[h % 5], amount: 500 + (h % 20000), ...common });
  return JSON.stringify({ name: `Contact ${r}`, email: `p${r}@example.com`, ...common });
}

/** The claims a write is recorded under (ADR-016), about the size of a real projection. */
export function claimsOf(r) {
  const sub = uuid(3, hash(r, 13) % 200);
  return JSON.stringify({ sub, profileId: uuid(4, hash(r, 13) % 200), aud: 'acme.crm.tenant1', access: { authScope: 'acme.crm.tenant1', admin: false }, act: null });
}
