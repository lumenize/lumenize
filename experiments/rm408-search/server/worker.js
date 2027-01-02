/**
 * A Durable Object that stores entries as a Star does and finds a word in them, with one way to
 * search ("arm") per object. The `Snapshots` table, its indexes and the two statements of a save
 * are copied from `packages/resources/src/snapshots.ts`, since what they cost is the comparison.
 * It takes no time itself: a Worker's clock stands still while it computes, so `bench.mjs` does.
 */
import { DurableObject } from 'cloudflare:workers';
import { stringify, parse } from '@lumenize/structured-clone';

const END = '9999-01-01T00:00:00.000Z';
const CLAIMS = JSON.stringify({ sub: '3b0c8f0e-6f0f-4b43-9c9f-0f6f6f1f7a11', profileId: '5f3ad1d2-3f5e-4b59-8f0c-9f1c0b7c2d10', aud: 'acme.crm.dev', access: { authScope: 'acme.crm', admin: true } });
const FTS = {
  words: `tokenize='unicode61'`,
  wordsLean: `tokenize='unicode61', detail=none`,
  inside: `tokenize='trigram'`,
};
const INDEXED = { index1: ['title'], index2: ['title', 'note'] };

/** Every string a value holds, with no knowledge of its type's fields. */
const strings = (v) => typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : [];
const textOf = (value) => strings(value).join('\n');
/** `word` as a pattern of FTS5's: each of its words, the last one a beginning. */
const wordsPattern = (q) => (q.match(/[\p{L}\p{N}]+/gu) ?? []).map((w, i, all) => `"${w}"${i === all.length - 1 ? '*' : ''}`).join(' ');

export class SearchDO extends DurableObject {
  #written = 0;
  #read = 0;
  #arm;
  #sql(text, ...args) {
    const cursor = this.ctx.storage.sql.exec(text, ...args);
    const rows = cursor.toArray();
    this.#written += cursor.rowsWritten;
    this.#read += cursor.rowsRead;
    return rows;
  }

  #create() {
    this.#sql(`CREATE TABLE Snapshots (
        resourceId TEXT NOT NULL, nodeId TEXT NOT NULL, typeName TEXT NOT NULL, ontologyVersion TEXT NOT NULL,
        validFrom TEXT NOT NULL, validTo TEXT NOT NULL, recordedClaims TEXT NOT NULL,
        deleted INTEGER NOT NULL CHECK (deleted IN (0, 1)), latest INTEGER NOT NULL CHECK (latest IN (0, 1)),
        value TEXT NOT NULL, PRIMARY KEY (resourceId, validFrom)) WITHOUT ROWID`);
    this.#sql(`CREATE INDEX idx_Snapshots_node ON Snapshots(nodeId, typeName, deleted) WHERE latest = 1`);
    this.#sql(`CREATE INDEX idx_Snapshots_written ON Snapshots(typeName, validFrom)`);
    this.#sql(`CREATE INDEX idx_Snapshots_orgNodes ON Snapshots(resourceId, deleted) WHERE typeName = '_OrgNode' AND latest = 1`);
    for (const field of INDEXED[this.#arm] ?? []) {
      this.#sql(`CREATE INDEX "query:Entry:${field}" ON Snapshots(json_extract(value, '$.${field}'), deleted) WHERE typeName = 'Entry' AND latest = 1`);
    }
    if (this.#arm === 'copy') this.#sql(`CREATE TABLE SearchText (resourceId TEXT PRIMARY KEY, nodeId TEXT NOT NULL, text TEXT NOT NULL) WITHOUT ROWID`);
    if (FTS[this.#arm]) {
      // An FTS5 table is keyed by a whole number, and a snapshot by its resource's id.
      this.#sql(`CREATE TABLE SearchIds (id INTEGER PRIMARY KEY, resourceId TEXT NOT NULL UNIQUE)`);
      this.#sql(`CREATE VIRTUAL TABLE Search USING fts5(text, content='', contentless_delete=1, ${FTS[this.#arm]})`);
    }
  }

  #write(resourceId, value, moment, before) {
    const stored = stringify(value);
    if (before !== undefined) this.#sql(`UPDATE Snapshots SET validTo = MIN(validTo, ?), latest = 0 WHERE resourceId = ? AND validFrom = ?`, moment, resourceId, before);
    this.#sql(`INSERT INTO Snapshots (resourceId, nodeId, typeName, ontologyVersion, validFrom, validTo, recordedClaims, deleted, latest, value)
       VALUES (?, ?, 'Entry', 'v1', ?, ?, ?, 0, 1, ?)`, resourceId, 'almanac', moment, END, CLAIMS, stored);
    if (this.#arm === 'copy') {
      if (before === undefined) this.#sql(`INSERT INTO SearchText VALUES (?, 'almanac', ?)`, resourceId, textOf(value).toLowerCase());
      else this.#sql(`UPDATE SearchText SET text = ? WHERE resourceId = ?`, textOf(value).toLowerCase(), resourceId);
    }
    if (FTS[this.#arm]) {
      if (before === undefined) {
        const [{ id }] = this.#sql(`INSERT INTO SearchIds (resourceId) VALUES (?) RETURNING id`, resourceId);
        this.#sql(`INSERT INTO Search (rowid, text) VALUES (?, ?)`, id, textOf(value));
      } else {
        const [{ id }] = this.#sql(`SELECT id FROM SearchIds WHERE resourceId = ?`, resourceId);
        this.#sql(`UPDATE Search SET text = ? WHERE rowid = ?`, textOf(value), id);
      }
    }
  }

  /** The ids that match, and the values of the first 50. `how` is the arm's own way unless named. */
  #search(q, how) {
    const latest = `s.nodeId = 'almanac' AND s.typeName = 'Entry' AND s.deleted = 0 AND s.latest = 1`;
    const word = q.toLowerCase();
    // What the stored JSON would hold for the word, without its quotation marks.
    const inJson = JSON.stringify(word).slice(1, -1);
    let ids;
    if (how === 'scanRough') ids = this.#sql(`SELECT s.resourceId FROM Snapshots s WHERE ${latest} AND instr(lower(s.value), ?) > 0`, inJson);
    else if (how === 'copy') ids = this.#sql(`SELECT resourceId FROM SearchText WHERE nodeId = 'almanac' AND instr(text, ?) > 0`, word);
    else if (FTS[how] && (how !== 'inside' || [...q].length >= 3)) {
      const pattern = how === 'inside' ? `"${q.replaceAll('"', '""')}"` : wordsPattern(q);
      ids = this.#sql(`SELECT s.resourceId FROM Search JOIN SearchIds i ON i.id = Search.rowid JOIN Snapshots s ON s.resourceId = i.resourceId
        WHERE Search MATCH ? AND ${latest}`, pattern);
    } else {
      // The rough test throws out most entries. The exact one reads the value itself, because the
      // stored JSON also holds field names, and `@lumenize/structured-clone` writes a long list of
      // distinct strings as the keys of an object, where `json_tree` finds them as no text.
      ids = this.#sql(`SELECT s.resourceId, s.value FROM Snapshots s WHERE ${latest} AND instr(lower(s.value), ?) > 0`, inJson)
        .filter(({ value }) => strings(parse(value)).some((t) => t.toLowerCase().includes(word)));
    }
    const values = ids.slice(0, 50).map(({ resourceId }) =>
      this.#sql(`SELECT value FROM Snapshots WHERE resourceId = ? ORDER BY validFrom DESC LIMIT 1`, resourceId)[0].value);
    return { ids: ids.map((r) => r.resourceId), values };
  }

  /**
   * Every row of the tables FTS5 keeps for itself, by key, with a hash of what it holds. FTS5 writes
   * them when the save commits, after its statement, so a save is counted from the next request.
   */
  #shadow() {
    const rows = new Map();
    for (const [table, key, held] of [['Search_data', 'id', 'block'], ['Search_idx', `segid || '/' || hex(term)`, 'pgno'], ['Search_docsize', 'id', `hex(sz) || '/' || origin`]]) {
      for (const { k, v } of this.ctx.storage.sql.exec(`SELECT ${key} AS k, ${held} AS v FROM ${table}`)) {
        let hash = v;
        if (v instanceof ArrayBuffer) { hash = v.byteLength; for (const byte of new Uint8Array(v)) hash = Math.imul(hash ^ byte, 16777619); }
        rows.set(`${table}:${k}`, hash);
      }
    }
    return rows;
  }
  #last;

  async fetch(request) {
    const { arm, op, ...a } = await request.json();
    this.#arm = arm;
    this.#written = this.#read = 0;
    let out = {};
    if (op === 'create') this.#create();
    if (op === 'fill') this.ctx.storage.transactionSync(() => { for (const { id, value } of a.entries) this.#write(id, value, a.moment); });
    if (op === 'save') {
      this.ctx.storage.transactionSync(() => {
        const [now] = this.#sql(`SELECT value, validFrom FROM Snapshots WHERE resourceId = ? ORDER BY validFrom DESC LIMIT 1`, a.id);
        const value = parse(now.value);
        value.note += ` ${a.add}`;
        this.#write(a.id, value, a.moment, now.validFrom);
      });
    }
    if (op === 'audit') {
      const before = this.#last, after = this.#last = this.#shadow();
      let rows = 0;
      if (before) for (const [k, v] of after) if (before.get(k) !== v) rows++;
      if (before) for (const k of before.keys()) if (!after.has(k)) rows++;
      out.rows = rows;
    }
    if (op === 'search') out = this.#search(a.q, a.how ?? arm);
    if (op === 'restart') this.ctx.abort('restart');
    return Response.json({ ...out, size: this.ctx.storage.sql.databaseSize },
      { headers: { written: String(this.#written), read: String(this.#read) } });
  }
}

export default {
  fetch: (request, env) => env.SEARCH.getByName(new URL(request.url).pathname).fetch(request),
};
