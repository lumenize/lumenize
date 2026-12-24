/**
 * Profile — the global, per-`profileId` Durable Object that holds a person's PUBLIC OIDC fields
 * (`name`/`nickname`/`picture`), and in private what the agent of each app has noted about them.
 *
 * ⚠️ **Private is DERIVED, not enumerated: the public set is the `PUBLIC_FIELDS` allow-list, and every
 * other field is private by construction** (ADR-012). So a newly added field is private without anyone
 * deciding, and cannot leak by omission. Build the pushed snapshot FROM the allow-list — never by
 * subtracting known-private keys from the stored record, which is the shape that ships a leak the first
 * time someone adds a field and forgets the deny-list.
 *
 * Layer: **an `UnscopedMeshDO`, named by its `profileId`** — it needs the client-facing mesh
 * subscribe AND a raw-RPC read of the raw `AuthRegistry` (the scoped-admin authz check), which
 * reaches the Registry beside the rules it serves (ADR-023). Being unscoped, it runs no passage
 * check and refuses to run under a scope's name, so each method decides who may call it, and it
 * fans updates out with `lmz.broadcast`. Code home is `@lumenize/mesh/auth/profile`; it RUNS in the
 * app's Worker (re-exported there, bound as `PROFILE`).
 *
 * AuthZ (ADR-012):
 *  - **Public read/subscribe is OPEN** — any authenticated caller holding the `profileId` reads the
 *    public fields. No gate, NO registry read on the hot path. AuthN + the `PUBLIC_FIELDS` allow-list
 *    are what carry the trust; unguessability only bounds enumeration (ADR-012, re-weighted 2026-08-20).
 *  - **A built app's page is refused the notes**, even those about its own visitor. The app's code runs
 *    there with that visitor's token, so it could change them with nothing in any chat to show it. Each
 *    app's agent has a text of its own, and the Star that calls says which agent asks
 *    ({@link Profile.readPrivateNotes}).
 *  - **`requireOwnerOrAdmin` gates a write of the public fields, and the notes where an app's agent
 *    asks** — EXACTLY two capability levels, never per-field roles. Owner (JWT `profileId` === this instance — an impersonation token included,
 *    because acceptance is enforced where that token is minted) and
 *    a platform-root token on the agent's own Profile (`NEBULA_SUB`) short-circuit with NO read; an
 *    admin, a superuser included, whose page's host holds dominion over a scope where this profile
 *    holds an **ACCEPTED** membership is the ONE path that reads (the
 *    registry's `getScopesForProfile`, whose acceptance predicate is what makes that branch safe — see
 *    the comment at the branch). Fail CLOSED.
 *
 *  - **An app's agent has a Profile too**, named `agent:acme.groceries`, and takes a change from a caller
 *    with dominion over that app and from nobody else. It holds no membership, so the Registry has no
 *    scope to answer for it: the Profile reads the app from its own name.
 *
 * **A Profile is created by its first admitted write**, and stores nothing before it, so a `profileId`
 * a Client invents leaves no storage behind. Each write runs its guard, then `#create` builds the
 * tables and seeds a real `eTag`, then the write lands, so a refused write leaves nothing either.
 * Until then a read or a subscribe answers the never-written profile,
 * `{ value: {}, meta: { eTag: NEVER_WRITTEN_ETAG } }`, and registers no subscriber; a Client sends
 * that subscribe again later. Two kinds of Profile belong to no person. Studio's agent's,
 * `agent:lumenize`, seeds itself in `onStart`, and an app's agent's is written by {@link Profile.reset}
 * when the app is created and cleared by it when the app is deleted.
 *
 * @see docs/adr/012-global-profile-visibility.md — authz; docs/adr/013-identity-profileid-resolution.md
 *      — data model; tasks/archive/nebula-profile-store.md — the frozen design record
 */
import { UnscopedMeshDO } from '../unscoped-mesh-do';
import { addressOf, splitAddress } from '../client-address';
import { mesh } from '../mesh-decorator';
import { rawRpc } from '../raw-rpc-decorator';
import { ulidFactory } from 'ulid-workers';
import { debug } from '@lumenize/debug';
import { toRecordedClaims } from './access-claims';
import { appOfAgent, hasDominionOver, isPlatformScope, parseId } from './parse-id';
import { NEBULA_SUB, NEVER_WRITTEN_ETAG, REGISTRY_INSTANCE_NAME } from './types';
import type { AuthClaims } from './types';

/** The PUBLIC OIDC fields — the ONLY fields a read/subscribed/pushed snapshot carries. */
export interface ProfilePublicFields {
  name?: string;
  nickname?: string;
  picture?: string;
}

/**
 * A merge patch of the public fields, by RFC 7396's rule: a field given a string is set, a field
 * given `null` is removed, and a field left out is kept. `{ name: 'Pat Participant', picture: null }`
 * sets the name, removes the picture and leaves the nickname as it was. `null` is the patch's word
 * for "remove" and is never stored: a profile without a picture has no `picture` at all.
 */
export type ProfilePatch = { [K in keyof ProfilePublicFields]?: string | null };

/**
 * A patch's changes, field by field, or a throw that says what is wrong with it. A patch is the
 * validation boundary for code a model wrote, so nothing is dropped quietly:
 *
 *  - a key that is no public field is refused;
 *  - a field given `undefined` is refused. JSON would drop it and keep the field, a caller who
 *    wrote it may have meant to remove the field, and `{ picture: maybe }` writes it by accident,
 *    so no reading of it is safe;
 *  - a value that is neither a string nor `null` is refused.
 */
function changesOf(patch: unknown): Array<[keyof ProfilePublicFields, string | null]> {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new TypeError('patchProfile: the patch must be an object naming public profile fields');
  }
  const changes: Array<[keyof ProfilePublicFields, string | null]> = [];
  for (const [key, value] of Object.entries(patch)) {
    if (!(PUBLIC_FIELDS as readonly string[]).includes(key)) {
      throw new TypeError(`patchProfile: "${key}" is not a public profile field. They are ${PUBLIC_FIELDS.join(', ')}`);
    }
    if (value === undefined) {
      throw new TypeError(`patchProfile: "${key}" is undefined. Leave a field out to keep it, or give it null to remove it`);
    }
    if (value !== null && typeof value !== 'string') {
      throw new TypeError(`patchProfile: "${key}" must be a string, or null to remove it`);
    }
    changes.push([key as keyof ProfilePublicFields, value]);
  }
  return changes;
}

/**
 * The delivery shape the client's reactive store consumes — a LOCAL structural mirror of apps/nebula's
 * `Snapshot` (Mesh must NOT import apps/nebula — mesh.md § *Package dependency direction*). The client
 * engine dereferences only `value` + `meta.eTag` (verified 2026-07-14), so this minimal meta suffices.
 */
export interface ProfileSnapshot {
  value: ProfilePublicFields;
  meta: { eTag: string };
}

/**
 * The client-side continuation target for a pushed snapshot — a minimal structural interface so the
 * fanout can type `ctn<ProfileUpdateReceiver>()` WITHOUT importing `MeshClient`, so this server node names no client class (a type-only import
 * would silently pass tests on). Matches `MeshClient.handleProfileUpdate`.
 *
 * A **dedicated** profile channel, apart from the batches that bring a tab its resources: the platform profile must
 * not share the client's resource-type keyspace/routing with a dev-user ontology type named `Profile`
 * (that collision was a footgun AND a shipped reconnect mis-route — tasks/archive/nebula-subscriber-lists.md).
 */
interface ProfileUpdateReceiver {
  handleProfileUpdate(profileId: string, result: ProfileSnapshot | Error): void;
}

/** The public fields, in the ProfileFields k-v table, where `eTag` is a key beside them. */
const PUBLIC_FIELDS = ['name', 'nickname', 'picture'] as const;

/**
 * The Profile's `Subscribers` table: one row per subscriber, keyed on its address, such as
 * `STAR/acme.crm.tenant1/alice.9f2c41aa`. A table still keyed on `clientId` is dropped first: its
 * rows are disposable, since every client re-subscribes, and the check drops it once, never on a
 * later wake. Run when the Profile is created; exported so a test can run it over a seeded old table.
 * @internal
 */
export function ensureSubscribersTable(sql: SqlStorage): void {
  const columns = sql.exec(`PRAGMA table_info(Subscribers)`).toArray() as Array<{ name: string }>;
  if (columns.some((c) => c.name === 'clientId')) sql.exec(`DROP TABLE Subscribers`);
  sql.exec(`CREATE TABLE IF NOT EXISTS Subscribers (clientAddress TEXT PRIMARY KEY, subscribedAt TEXT NOT NULL) WITHOUT ROWID`);
}

export class Profile extends UnscopedMeshDO<Env> {
  /** Monotonic ULID factory — the forward-only per-write `eTag` (a statically-init utility; loss-safe). */
  #ulid = ulidFactory({ monotonic: true });

  /**
   * Nothing, for a person's Profile: it is created by its first admitted write (`#create`), so a
   * `profileId` a Client invents leaves no storage. The agent's own Profile seeds itself here.
   */
  onStart(): void {
    // Construction is observable: `ctx.id.name`, since `onStart` runs before any identity is
    // stamped. A Gateway that refuses a frame proves itself by this never appearing.
    debug('nebula-auth.Profile.onStart').debug('started', { name: this.ctx.id.name });
    if (this.ctx.id.name !== NEBULA_SUB) return;
    // The reserved Nebula LLM profile SELF-SEEDS — never a deploy step, never a manual one. An
    // instance whose own id is the reserved agent id writes ALL THREE public fields (a partial
    // seed would render Nebula unlike every human — the set is exactly the PUBLIC_FIELDS
    // allow-list); every other instance does nothing. `ctx.id.name`, not `this.lmz.instanceName`
    // — identity is not stamped this early (the same trap Resources documents), while a
    // named DO's `ctx.id.name` is available from construction. `#seed` writes only a field the
    // Profile does not hold, so a super-admin's edit outlives every later start. Write-authz is `#requireOwnerOrAdmin`'s branch (3), which lets
    // a super-admin edit this one profile, since an ownerless, not-in-Registry profile has no scope
    // the scoped arm could find. Nobody owns it, so no write would ever create it.
    this.#seed({ name: 'Lumenize', nickname: 'Lumenize', picture: 'https://lumenize.com/img/logo.svg' });
  }

  /**
   * Create this Profile, if no write has yet: its tables, and a seeded `eTag`. Every write calls it
   * after its guard admits the caller, so a refused write leaves nothing (`durable-objects.md`
   * § *Initialization*).
   */
  #create(): void {
    const sql = this.ctx.storage.sql;
    // WITHOUT ROWID on the TEXT PKs (write-cost — durable-objects.md).
    sql.exec(`CREATE TABLE IF NOT EXISTS ProfileFields (field TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID`);
    ensureSubscribersTable(sql);
    sql.exec(`CREATE TABLE IF NOT EXISTS AgentNotes (
      agent TEXT PRIMARY KEY, text TEXT NOT NULL, validFrom TEXT NOT NULL, recordedClaims TEXT NOT NULL
    ) WITHOUT ROWID`);
    sql.exec(`INSERT OR IGNORE INTO ProfileFields (field, value) VALUES ('eTag', ?)`, this.#ulid());
  }

  /** Create this Profile, and write each of `fields` it does not hold yet. */
  #seed(fields: ProfilePublicFields): void {
    this.#create();
    for (const [field, value] of Object.entries(fields)) {
      this.ctx.storage.sql.exec(`INSERT OR IGNORE INTO ProfileFields (field, value) VALUES (?, ?)`, field, value);
    }
  }

  /** Whether a write has created this Profile: it has an `eTag` row. Reads only, so it creates nothing. */
  #written(): boolean {
    return this.#hasTable('ProfileFields')
      && this.ctx.storage.sql.exec(`SELECT 1 FROM ProfileFields WHERE field = 'eTag'`).toArray().length > 0;
  }

  #hasTable(name: string): boolean {
    return this.ctx.storage.sql.exec(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`, name).toArray().length > 0;
  }

  // ── Reads (OPEN — no gate, NO registry read) ─────────────────────────────────────────────────────

  /** Read the PUBLIC fields (open — any authenticated caller holding the profileId). */
  @mesh()
  read(): ProfileSnapshot {
    return this.#publicSnapshot();
  }

  /**
   * Subscribe the calling client to public-field updates: store its subscriber row, then deliver the
   * INITIAL snapshot. The initial push is fired INSIDE this subscribe call, so it carries the
   * subscriber's own `originAuth`: it answers the subscriber's call, where every later push is this
   * Profile speaking and carries none. A Profile nobody has written answers the never-written
   * profile and stores no row, so an invented id leaves nothing; the Client sends the subscribe
   * again once the profile may have been written.
   * Open — no authz.
   *
   * The row is the client's address, built from `callChain[0]`, the element its server-side half
   * stamps from the socket's verified attachment: `STAR/acme.crm.tenant1/alice.9f2c41aa`. The
   * chain's last element names whichever node relayed the call, which is not the address to push to.
   */
  @mesh()
  subscribe(): void {
    const origin = this.lmz.callContext.callChain[0];
    if (!origin?.instanceName) throw new Error('subscribe requires a client origin (callChain[0].instanceName)');
    const clientAddress = addressOf(origin);

    const subscribedAt = new Date().toISOString();
    if (!this.#written()) {
      this.lmz.call(origin.bindingName, origin.instanceName,
        this.ctn<ProfileUpdateReceiver>().handleProfileUpdate(this.#profileId(), this.#publicSnapshot()),
        this.ctn().onProfileBroadcastResult(subscribedAt), { onErrorOnly: true });
      return;
    }
    this.ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO Subscribers (clientAddress, subscribedAt) VALUES (?, ?)`,
      clientAddress, subscribedAt,
    );
    debug('nebula-auth.Profile.subscribe').debug('subscriber stored', { profileId: this.#profileId(), clientAddress });
    // Initial-snapshot delivery on the DEDICATED profile channel, reaped as a broadcast is: a tab
    // whose server-side half reports it gone loses the row this call just wrote.
    this.lmz.call(origin.bindingName, origin.instanceName,
      this.ctn<ProfileUpdateReceiver>().handleProfileUpdate(this.#profileId(), this.#publicSnapshot()),
      this.ctn().onProfileBroadcastResult(subscribedAt), { onErrorOnly: true });
  }

  /** Drop the caller's subscriber row (best-effort; mirrors the Resources plane's `requests.unsubscribe`). */
  @mesh()
  unsubscribe(): void {
    const origin = this.lmz.callContext.callChain[0];
    if (origin?.instanceName && this.#written()) {
      this.ctx.storage.sql.exec(`DELETE FROM Subscribers WHERE clientAddress = ?`, addressOf(origin));
    }
  }

  // ── Writes (gated by requireOwnerOrAdmin) ────────────────────────────────────────────────────────

  /**
   * Change the PUBLIC fields a patch names and keep the rest ({@link ProfilePatch}): a string sets
   * a field, `null` removes it. Owner/admin only, and last-writer-wins, with NO ADR-004 history
   * and NO ADR-005 conflict check. A write that changes something advances the forward-only
   * `eTag` and pushes the new snapshot to every subscriber. A patch that changes nothing writes
   * nothing and pushes nothing, so sending one again is free.
   *
   * @throws TypeError for a patch {@link changesOf} refuses, before anything is written.
   */
  @mesh()
  async patchProfile(patch: ProfilePatch): Promise<void> {
    await this.#requireOwnerOrAdmin();
    const stored = this.#publicSnapshot().value;
    const changes = changesOf(patch).filter(([field, value]) => (stored[field] ?? null) !== value);
    if (changes.length === 0) return;
    this.#create();
    for (const [field, value] of changes) {
      if (value === null) this.ctx.storage.sql.exec(`DELETE FROM ProfileFields WHERE field = ?`, field);
      else this.ctx.storage.sql.exec(`INSERT OR REPLACE INTO ProfileFields (field, value) VALUES (?, ?)`, field, value);
    }
    this.ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO ProfileFields (field, value) VALUES ('eTag', ?)`, this.#ulid(),
    );
    this.#fanout();
  }

  // ── The auth Worker's seam: `@rawRpc()`, never `@mesh()` ────────────────────────────────────────

  /**
   * Read the DISPLAY NAMES on behalf of a person the AUTH WORKER has already authenticated — the
   * accept-membership seam. {@link reset} is the one other non-`@mesh` door onto a public field.
   *
   * ⚠️ **Trust boundary, named (security.md § trust-boundary crossings).** This pair cannot
   * re-validate its caller: the proof is a `refresh-token` cookie, which lives in the Worker's hands
   * and never reaches a DO, so there is nothing here for `#requireOwnerOrAdmin` to read. What stands
   * in its place is ADR-023's `@rawRpc()` bridge: only code holding the `PROFILE` binding reaches it,
   * which is our own Worker, and the Worker resolves `profileId` from the cookie it JUST verified —
   * the identical shape to `registry.acceptMembership(sub)`, which likewise acts on an identity the
   * Worker proved. No `@mesh()`, which would let any caller with a token write anyone's names.
   *
   * ⚠️ **Deliberately narrow: the two display NAMES, never `picture` and never the notes.**
   * Acceptance is the one caller, from the consent screen, which collects only these, or from the
   * mail handler, which passes a persona's slug as its nickname. So a mistake at this seam
   * cannot widen into a disclosure or a takeover. `picture` is excluded because nothing writes one
   * yet — the consent screen's avatar is a coming-soon affordance — and adding it here would be a
   * security decision rather than a refactor.
   */
  @rawRpc()
  readDisplayNames(): { nickname?: string; name?: string } {
    const out: { nickname?: string; name?: string } = {};
    if (!this.#written()) return out;
    for (const row of this.ctx.storage.sql.exec(
      `SELECT field, value FROM ProfileFields WHERE field IN ('nickname', 'name')`,
    )) {
      const { field, value } = row as { field: 'nickname' | 'name'; value: string | null };
      if (value) out[field] = value;
    }
    return out;
  }

  /**
   * Set the display names at that same seam — see {@link readDisplayNames} for the trust boundary.
   * Advances the forward-only `eTag` and fans out exactly as a `@mesh` public write does, so a
   * subscriber watching a byline sees the name arrive without knowing which door wrote it.
   *
   * ⚠️ **`name` is written only when SUPPLIED**, never cleared by omission: it is optional on the
   * consent screen, so an absent one means "not offered", never "remove the one I have". A person
   * accepting a second membership would otherwise wipe a full name they set at the first.
   */
  @rawRpc()
  setDisplayNames(fields: { nickname: string; name?: string }): void {
    this.#create();
    this.ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO ProfileFields (field, value) VALUES ('nickname', ?)`, fields.nickname,
    );
    if (fields.name) {
      this.ctx.storage.sql.exec(
        `INSERT OR REPLACE INTO ProfileFields (field, value) VALUES ('name', ?)`, fields.name,
      );
    }
    this.ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO ProfileFields (field, value) VALUES ('eTag', ?)`, this.#ulid(),
    );
    this.#fanout();
  }

  /**
   * Start this Profile over with exactly `fields`: whatever it held is gone, notes and
   * subscribers included. Given none, it answers as a Profile nobody has written, and stores
   * nothing. Our own code calls it for an app's agent, as the app is created and as it is deleted, so
   * an app claimed again never shows what its last owner chose.
   *
   * It pushes nothing. Most subscribers are the deleted app's own pages, and a push is sent through
   * the mesh node that hosts the page. The app's Stars are wiped at the same time as this runs, so a
   * push that arrived after a Star's wipe would construct it again. A page on another host shows the
   * old name until it subscribes again.
   */
  @rawRpc()
  async reset(fields: ProfilePublicFields = {}): Promise<void> {
    await this.ctx.storage.deleteAll();
    if (Object.keys(fields).length > 0) this.#seed(fields);
  }

  /**
   * Push the new public snapshot to every subscriber with `lmz.broadcast`, which sends each push
   * from this Profile and starts each push's chain here, so the writer's claims — `sub`, `aud`,
   * `access`, and `act` under impersonation — stay behind rather than riding into every
   * subscriber's scope. A subscriber's host node lets the push through because this Profile's name,
   * a `profileId`, is no scope, and a client's `onBeforeCall` decides from the caller, which is
   * this Profile. On a failed delivery that host node fires back a `ClientDisconnectedError`, and
   * `onProfileBroadcastResult` drops that subscriber's row if it is no newer than this push
   * (self-healing, per testing.md §self-healing-transient).
   */
  #fanout(): void {
    const targets = this.ctx.storage.sql.exec(`SELECT clientAddress FROM Subscribers`)
      .toArray()
      .map((row) => splitAddress((row as { clientAddress: string }).clientAddress));
    this.lmz.broadcast(
      targets,
      this.ctn<ProfileUpdateReceiver>().handleProfileUpdate(this.#profileId(), this.#publicSnapshot()),
      { onResult: this.ctn().onProfileBroadcastResult(new Date().toISOString()) },
    );
  }

  /**
   * Dead-subscriber cleanup — the fan-out's `onResult`, run with a failed delivery's Error. Drops the
   * subscriber row when its host node reports the client disconnected. A row no newer than the
   * failed push goes, so a re-subscribe that landed first keeps its own.
   *
   * **WHICH row comes from `callContext.callee`** — the address this push was sent to, stamped by the
   * framework from a source the caller does not write. The error says only THAT delivery failed.
   *
   * ⚠️ **That is what carries the security; staying undecorated is hygiene.** The older reason —
   * that with this DO's nearly open `onBeforeCall` an `@mesh` here would let any client forge a
   * `ClientDisconnectedError` naming another subscriber — described a real hole and no longer does:
   * the error carries no identity to forge, and on a direct call `callee` is this Profile itself,
   * which names no subscriber row, so it reaps nothing. `public` and un-decorated stays right (the
   * host node fires the Error back to the Profile's fire-back door, where `@mesh()` is not checked), but it is now
   * the second line rather than the first. Detect by `name` (custom Error classes don't keep
   * `instanceof` — mesh.md).
   */
  onProfileBroadcastResult(sentAt: string, result?: unknown): void {
    if (!(result instanceof Error)) return;
    const callee = this.lmz.callContext.callee;
    const clientAddress = callee?.instanceName ? addressOf(callee) : undefined;
    // The reaper's receipt, so a run can see which tab an update failed to reach, and why.
    debug('nebula-auth.Profile.reap').info('update not delivered', { clientAddress, name: result.name });
    // A never-written Profile stored no row, and has no table to delete one from.
    if (result.name === 'ClientDisconnectedError' && clientAddress && this.#written()) {
      // Only a row no newer than the failed push: a re-subscribe that landed first keeps its own.
      this.ctx.storage.sql.exec(`DELETE FROM Subscribers WHERE clientAddress = ? AND subscribedAt <= ?`, clientAddress, sentAt);
    }
  }

  // ── What each app's agent has noted (private, and never in a snapshot) ───────────────────────────

  /**
   * What the calling app's agent has noted about this person, and the moment it was written. Before
   * its first write that is an empty text and no moment. Another app's agent has a text of its own,
   * which this never answers.
   *
   * @throws where a built app's page started the call, where no app's agent made it, or where its
   *   claims are neither the owner's nor an admin's.
   */
  @mesh()
  async readPrivateNotes(): Promise<{ text: string; validFrom?: string }> {
    this.#refuseABuiltAppsPage();
    const agent = this.#callersAgent();
    await this.#requireOwnerOrAdmin();
    return this.#notesOf(agent);
  }

  /**
   * Put `text` in place of what the calling app's agent had noted. `ifUnchangedSince` is the
   * `validFrom` of the text it worked from, left out where there was none (ADR-005). Where another
   * turn has written since, nothing is written, and the answer holds what is noted now, so the caller
   * makes its change in that and writes again.
   *
   * The text keeps the claims of its last write (ADR-016), which name the person and the agent.
   *
   * @throws as {@link readPrivateNotes} does.
   */
  @mesh()
  async writePrivateNotes(text: string, ifUnchangedSince?: string): Promise<{ written: boolean; text: string; validFrom?: string }> {
    this.#refuseABuiltAppsPage();
    const agent = this.#callersAgent();
    await this.#requireOwnerOrAdmin();
    const now = this.#notesOf(agent);
    if (now.validFrom !== ifUnchangedSince) return { written: false, ...now };
    this.#create();
    // Forward only, so two writes in one millisecond still have two moments.
    const validFrom = new Date(Math.max(Date.now(), now.validFrom ? Date.parse(now.validFrom) + 1 : 0)).toISOString();
    this.ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO AgentNotes (agent, text, validFrom, recordedClaims) VALUES (?, ?, ?, ?)`,
      agent, text, validFrom, JSON.stringify(toRecordedClaims(this.lmz.callContext.originAuth!.claims as unknown as AuthClaims)),
    );
    // How much is noted and never what, since an admin of the deployment may read the log.
    debug('nebula-auth.Profile.notes').debug('written', { profileId: this.#profileId(), agent, chars: text.length });
    return { written: true, text, validFrom };
  }

  /**
   * A built app's page is served on its Star's host, which `aud` spells, and the code there is the
   * user-developer's. A page on any other host runs ours, so the person it belongs to may be answered
   * there. A turn of the app's agent has that same `aud`, and its Star started the chain.
   */
  #refuseABuiltAppsPage(): void {
    const { callChain, originAuth } = this.lmz.callContext;
    const aud = (originAuth?.claims as AuthClaims | undefined)?.aud;
    if (callChain[0]?.type === 'LumenizeClient' && parseId(aud ?? '').tier === 'star') {
      throw new Error('Forbidden: a built app\'s page may not read or write what an agent has noted about a person');
    }
  }

  /**
   * The agent whose notes a call is about: `agent:acme.groceries` for one from the Star
   * `acme.groceries.dev`. The mesh stamps who called, so nothing in the call can name another.
   */
  #callersAgent(): string {
    const caller = this.lmz.callContext.callChain.at(-1);
    // A Client's name spells no scope, so `parseId` would refuse it with a message about slugs.
    if (caller?.type === 'LumenizeClient') throw new Error('Forbidden: a page runs no app\'s agent, so it has no notes about a person');
    const { universe, galaxy, tier } = parseId(caller?.instanceName ?? '');
    if (tier !== 'star') throw new Error(`Forbidden: ${caller?.instanceName} runs no app's agent, so it has no notes about a person`);
    return `agent:${universe}.${galaxy}`;
  }

  #notesOf(agent: string): { text: string; validFrom?: string } {
    // A Profile last written before it kept notes has no such table until its next write.
    if (!this.#hasTable('AgentNotes')) return { text: '' };
    const [row] = this.ctx.storage.sql.exec(`SELECT text, validFrom FROM AgentNotes WHERE agent = ?`, agent).toArray();
    return (row as { text: string; validFrom: string } | undefined) ?? { text: '' };
  }

  // ── Internals ────────────────────────────────────────────────────────────────────────────────────

  /**
   * This DO's name, which is its `profileId`. Read from `ctx.id.name`, as the constructor does: the
   * name the namespace addressed is there before any entry runs, where `lmz.instanceName` is stamped
   * by whichever entry arrives first — a mesh call, or the `@rawRpc()` entry that carries a brand-new
   * person's `setDisplayNames` at acceptance.
   */
  #profileId(): string {
    const id = this.ctx.id.name;
    if (!id) throw new Error('Profile DO has no name (it must be addressed by its profileId)');
    return id;
  }

  /** Build the delivery snapshot FROM the `PUBLIC_FIELDS` allow-list — the IN-list is interpolated
   *  from the one constant (placeholders, parameter-bound), so a stored field outside it is excluded
   *  without being named anywhere. Never a subtraction of known-private keys (see the header). */
  #publicSnapshot(): ProfileSnapshot {
    if (!this.#written()) return { value: {}, meta: { eTag: NEVER_WRITTEN_ETAG } };
    const value: ProfilePublicFields = {};
    for (const row of this.ctx.storage.sql.exec(
      `SELECT field, value FROM ProfileFields WHERE field IN (${PUBLIC_FIELDS.map(() => '?').join(', ')})`,
      ...PUBLIC_FIELDS)) {
      const v = (row as { value: string | null }).value;
      if (v != null) (value as Record<string, string>)[(row as { field: string }).field] = v;
    }
    const eTagRows = [...this.ctx.storage.sql.exec(`SELECT value FROM ProfileFields WHERE field = 'eTag'`)];
    return { value, meta: { eTag: eTagRows[0]!.value as string } };
  }

  /**
   * Owner-or-admin gate for the public fields' writes and for the notes — resolve TOP-DOWN, reading the registry ONLY if
   * forced (the scoped-admin case). An async method-body call (NOT `onBeforeCall`, which is sync and
   * can't await the registry read). Throws on denial. Fail CLOSED on any registry-read failure.
   */
  async #requireOwnerOrAdmin(): Promise<void> {
    const claims = this.lmz.callContext.originAuth?.claims as AuthClaims | undefined;
    const profileId = this.#profileId();

    // An app's agent: dominion over the app decides, and nothing below applies. A page of the app has
    // its Star as `aud`, so no page of it passes, whoever is on it. NO read.
    const app = appOfAgent(profileId);
    if (app !== undefined) {
      if (hasDominionOver(claims, app)) return;
      throw new Error(`Forbidden: the profile of ${app}'s agent takes a change only under dominion over ${app}`);
    }

    // (1) Owner — the JWT's own profileId equals this instance. NO read. (LLM-as-owner passes here.)
    //
    // ⚠️ **An impersonation token IS the owner here, deliberately.** This branch reads the subject
    // and nothing else, exactly like every other authz decision in the system, so an admin driving a
    // narrower token gets that person's own access to their own profile — which is what impersonation
    // means everywhere else.
    //
    // ⚠️ **What makes that safe is not here — it is the acceptance conjunct at the MINT.**
    // The impersonation mint resolves its subject through the registry's accepted-only
    // `getIdentityScope`, so a token carrying somebody's `profileId` cannot exist unless that person
    // took their membership up, and acceptance needs the mailbox plus an explicit act behind the
    // consent modal. The escalation this branch used to carry a no-actor-chain conjunct against —
    // claim a Universe, invite an address you guessed, impersonate the stranger — is closed at the
    // token's birth instead of at this one branch. Restoring that conjunct here would re-close
    // nothing; it would only take a person's profile away from the admin their membership reaches.
    if (claims?.profileId && claims.profileId === profileId) return;
    // (2) Not an admin → reject. NO read.
    // ⚠️ **ALLOW-LISTED off the shared predicate — a bare `scopeAdmin` test standing alone.** It is
    // work avoidance, not the dominion decision: branch (4) below asks `hasDominionOver` about each
    // scope the profile actually touches, and this only spares the registry read for a caller who
    // could not pass it under any scope. Deleting it changes no verdict; replacing it with the
    // predicate is impossible, since the predicate needs the very list this exists to avoid fetching.
    if (!claims?.access?.scopeAdmin) throw new Error('Forbidden: this needs the person themself, or an admin of theirs: owner or admin');
    // (3) The system's own profile — `NEBULA_SUB`'s is ownerless and in no Registry, so the scoped
    // arm below finds no scopes for it, and a superuser is the one who may edit it. NO read.
    // ⚠️ Confined to THAT profile on purpose. A superuser's token is minted on some scope's host
    // like anyone's, and under the host rule it acts on that host's subtree alone (ADR-015 and
    // ADR-022), so for every other profile it falls through to the scoped arm, which asks
    // `hasDominionOver` from the calling host. A test on the membership here for all profiles would
    // let any page a superuser opens, a generated app's included, write the public fields of every
    // profile, and any turn a superuser starts read the notes about everyone.
    if (profileId === NEBULA_SUB && isPlatformScope(claims.access.authScope)) return;

    // (4) Scoped admin — the ONE registry read. Fail CLOSED on error: a read that did not complete
    // proves no dominion, so deny whatever the error carries.
    //
    // ⚠️ **WHAT MAKES THIS BRANCH SAFE IS NOT HERE — it is the ACCEPTED-membership predicate inside
    // `getScopesForProfile`.** Ungated, this dominion is MANUFACTURABLE: Universe self-signup is open
    // by design and an invite mints the membership immediately, so anyone could claim a Universe,
    // invite an address they guessed, and become "an admin of a scope that stranger's profile
    // touches" — over a *global* object. Only memberships the person actually took up count, and the
    // accepted marker is written solely by the login verify path, which requires consuming a link
    // delivered to the mailbox. See ADR-012, and the manufacture test in the auth layer's
    // `identity-mint-point.test.ts`, which reds if the predicate is dropped.
    //
    // ⚠️ So: do NOT "optimize" the registry call into a plain `profileId → scopes` lookup, and do not
    // widen this branch to unaccepted memberships. Two residuals are accepted deliberately in ADR-012
    // (this points sideways across the scope tree, and reaches every scope the person belongs to);
    // scope-keying the public fields is the deferred structural answer if they ever bite.
    let scopes: string[];
    try {
      // Marker: the ONLY place a Profile authz check reads the registry (the read-counter the
      // owner/super-admin "zero reads" + scoped-admin "exactly one read" tests assert on).
      debug('nebula-auth.Profile.authz.registryRead').debug('scoped-admin scope lookup', { profileId });
      scopes = await this.lookupProfileScopes(profileId);
    } catch (err) {
      debug('nebula-auth.Profile.authz.failClosed').warn('scoped-admin registry read failed — denying', {
        profileId, error: err,
      });
      throw new Error('Forbidden: profile authz check failed');
    }
    // The END shape: the ONE shared dominion predicate, asked about each scope this profile
    // actually touches. Its `scopeAdmin` conjunction is re-checked here rather than assumed from
    // branch (2) — that is the point of routing through the predicate, and it costs one boolean.
    if (scopes.some((s) => hasDominionOver(claims, s))) return;
    throw new Error('Forbidden: admin does not cover any of the profile scopes');
  }

  /**
   * The scoped-admin registry read — `profileId → scopes`. A `protected` SEAM so a test subclass can
   * force the fail-closed path (`#requireOwnerOrAdmin` catches a throw here and denies). NOT public API.
   *
   * Raw Workers RPC to the raw registry (the Registry is raw-DO infrastructure). NOT a `using` stub — a DO stub
   * is a local pointer with no `Symbol.dispose`, so `using` throws "Object is not disposable." in EVERY
   * environment (vitest-plugin === wrangler dev === deployed, verified 2026-07-15; only a method-returned
   * RpcTarget is disposable — see the using-on-do-stub-not-disposable memory). A plain `const` + `await`
   * is correct everywhere; the `await` is load-bearing — returning the pending promise unawaited would
   * race the stub's release on method return.
   */
  protected async lookupProfileScopes(profileId: string): Promise<string[]> {
    type RegistryStub = { getScopesForProfile(id: string): Promise<string[]> };
    const registry = (this.env as any).AUTH_REGISTRY.getByName(REGISTRY_INSTANCE_NAME) as RegistryStub;
    return await registry.getScopesForProfile(profileId);
  }
}
