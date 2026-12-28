/**
 * SQL schema definitions for the AuthRegistry (the ONE singleton DO that owns all auth state).
 *
 * Six registry tables:
 *   Scopes            — scope-existence registry. Existence is INDEPENDENT of membership.
 *   Emails            — one row per ADDRESS: the address itself, its `profileId`, mailbox-proof state.
 *   Memberships       — one row per (address, scope): the join table, keyed by surrogate `sub`.
 *   RefreshTokenIndex — live-token index (tokenHash → sub) for reliable KV invalidation.
 *   MagicLinks        — login channel, invites included, hashed token, single-use; 30m TTL, 7d for an invite.
 *                       Any other link's row is kept 7d too, since it can be reported for that long.
 *   SignupTickets     — a proved address's pass to the form that founds an account, hashed, 1h TTL.
 *
 * **Why `Emails` and `Memberships` are separate, since one table would be simpler:** a person's
 * `profileId` is a property of their ADDRESS, not of any one scope they joined. Holding it on the join
 * row would make "one human, one profile" an *emergent* property of N rows agreeing — which yields
 * derived canonical-ness, a first-mover race between two paths that see the same address, and N
 * uncoordinated copies of the address that an email change has to update in lockstep. Splitting makes
 * each a structural fact: one address, one row, one `profileId`, and a change is a single-row UPDATE.
 *
 * Conventions (see .claude/rules/durable-objects.md § SQL naming + write-cost):
 *   PascalCase tables, camelCase columns. WITHOUT ROWID on every TEXT-PK table (avoids the hidden
 *   rowid + duplicate index). Timestamps are ISO 8601 Zulu TEXT (ADR-011), never epoch number.
 *   Booleans are INTEGER + a CHECK — SQLite has no boolean type, and a CHECK cannot be retrofitted
 *   without a full table rebuild, so it is added at creation or never.
 *   Bearer tokens are stored as a one-way `tokenHash`, never raw.
 *
 * The refresh-token HOT record lives in Workers KV (`refresh:{tokenHash}`), NOT here — this DO keeps
 * only `RefreshTokenIndex` so the single-writer can enumerate and invalidate one person's tokens.
 */
import type { SQLSchemaMigration } from '@lumenize/sql-migrations';

/** Scope-existence registry. Existence is INDEPENDENT of membership — an admin-created child scope has
 *  a row here and zero `Memberships`, because the creator's own scope already sits at or above it.
 *  Four readers need this row and none of them is access control: slug uniqueness, parent-exists,
 *  enumeration (so an admin can find a scope they hold no membership in), and the deletion cascade. */
export const SCOPES_SCHEMA = `
CREATE TABLE IF NOT EXISTS Scopes (
  universeGalaxyStarId TEXT PRIMARY KEY
) WITHOUT ROWID
`;

/** One row per ADDRESS, behind an opaque surrogate PK (ADR-010: keys are random opaque values, never a
 *  mutable natural attribute). The address is a plain attribute here, so changing it is a one-row,
 *  one-column UPDATE with no cascade — nothing keys or FKs on an address.
 *
 *  ⚠️ `email` is stored NORMALIZED (lowercased + trimmed) on EVERY path that writes it. That is not
 *  tidiness: "same address, any scope → same profileId" is structural only because one address yields
 *  one row, so a stray leading space at mint that a trimmed login cannot match would silently split one
 *  person into two rows with two profileIds — and that split is now GLOBAL, not per-scope.
 *
 *  `profileId` is the PUBLIC display handle (a distinct namespace from `sub`) and is real from the
 *  moment the row exists — there is no provisional state and no promotion step. */
export const EMAILS_SCHEMA = `
CREATE TABLE IF NOT EXISTS Emails (
  emailId       TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  profileId     TEXT NOT NULL,
  emailVerified INTEGER NOT NULL DEFAULT 0 CHECK (emailVerified IN (0, 1)),
  createdAt     TEXT NOT NULL
) WITHOUT ROWID
`;

/** Reverse lookup `profileId → addresses`, for the Profile DO's scoped-admin authz check (ADR-012).
 *  Indexed rather than scanned because that check sits permanently on an AUTHZ path and `Emails` is
 *  never swept, so the alternative is an unbounded scan on the system's one singleton (ADR-018). */
export const EMAILS_PROFILE_ID_INDEX = `
CREATE INDEX IF NOT EXISTS idx_Emails_profileId ON Emails(profileId)
`;

/** One row per (address, scope) — the join table, keyed by the registry-minted surrogate `sub`.
 *  `sub` is the membership key AND the FK every resource/grant/snapshot records (ADR-013), so it must
 *  never be re-keyed. Nor does a row's `universeGalaxyStarId` ever change: a membership never moves
 *  scope, which a tab's `sub` comparison relies on (`#mintIdentity`'s JSDoc says how). `UNIQUE (emailId, universeGalaxyStarId)` is one membership per address per scope
 *  AND serves the `WHERE emailId = ?` lookup by leftmost prefix — hence no separate index.
 *
 *  ⚠️ `emailVerified` (on `Emails`) and `acceptedAt` (here) answer DIFFERENT questions, and one column
 *  cannot do both: proving control of a mailbox is a property of the ADDRESS and should not be re-proved
 *  scope by scope, while whether a membership was ever taken up is per-MEMBERSHIP. An invitation that
 *  was never accepted has `acceptedAt IS NULL` — which is what the scoped-admin authz check keys on. */
export const MEMBERSHIPS_SCHEMA = `
CREATE TABLE IF NOT EXISTS Memberships (
  sub                  TEXT PRIMARY KEY,
  emailId              TEXT NOT NULL,
  universeGalaxyStarId TEXT NOT NULL,
  scopeAdmin           INTEGER NOT NULL DEFAULT 0 CHECK (scopeAdmin IN (0, 1)),
  acceptedAt           TEXT,
  createdAt            TEXT NOT NULL,
  UNIQUE (emailId, universeGalaxyStarId)
) WITHOUT ROWID
`;

/** Who invited this membership, pinned at mint — the consent card's inputs, and the discriminator
 *  that decides which flavor it renders (stamped → someone invited you; absent → you created it
 *  yourself, so the card says "only accept if you initiated this signup").
 *
 *  ⚠️ **Display-only, never keyed, never re-resolved.** ADR-013's write-time-pinned attribution case:
 *  the handles come from the inviter's verified claims, `invitedByName` is a value the inviter
 *  ASSERTED about themselves, and none of the three ever changes after the row is written.
 *  `invitedByName` is therefore attacker-chosen text — capped and stripped at the facade, and the
 *  card attributes it as sender-supplied rather than presenting it as an identity we vouch for. */
export const MEMBERSHIPS_INVITED_BY_SUB = `
ALTER TABLE Memberships ADD COLUMN invitedBySub TEXT
`;
export const MEMBERSHIPS_INVITED_BY_NAME = `
ALTER TABLE Memberships ADD COLUMN invitedByName TEXT
`;
export const MEMBERSHIPS_INVITED_BY_PROFILE_ID = `
ALTER TABLE Memberships ADD COLUMN invitedByProfileId TEXT
`;

/** Live refresh-token index → reliable invalidation. The single-writer looks tokens up by `tokenHash`
 *  (logout) and enumerates by `sub` (scopeAdmin-convergence / revocation), so PK `tokenHash` + a secondary
 *  index on `sub`. `expiresAt` is the token's absolute expiry, re-applied to the KV record on a
 *  convergence re-put (CF KV drops expirationTtl across a put).
 *
 *  ⚠️ On a KV MISS this table is the source of truth — `getRefreshRecord` reconstructs the record from
 *  it — so an index row outliving its KV record is a LIVE token that comes back, not a harmless
 *  leftover. A revoke must therefore never remove a row whose KV record it did not delete. */
export const REFRESH_TOKEN_INDEX_SCHEMA = `
CREATE TABLE IF NOT EXISTS RefreshTokenIndex (
  tokenHash TEXT PRIMARY KEY,
  sub       TEXT NOT NULL,
  expiresAt TEXT NOT NULL
) WITHOUT ROWID
`;

export const REFRESH_TOKEN_INDEX_SUB_INDEX = `
CREATE INDEX IF NOT EXISTS idx_RefreshTokenIndex_sub ON RefreshTokenIndex(sub)
`;

/** Who opened a session its holder did not, pinned at the open: a persona's session names the
 *  admin it was opened from (`RefreshTokenKV.actor`). Both absent on a person's own session. */
export const REFRESH_TOKEN_INDEX_ACTOR_SUB = `
ALTER TABLE RefreshTokenIndex ADD COLUMN actorSub TEXT
`;
export const REFRESH_TOKEN_INDEX_ACTOR_PROFILE_ID = `
ALTER TABLE RefreshTokenIndex ADD COLUMN actorProfileId TEXT
`;

/** Magic-link login channel, first shape (migration 15). Token stored HASHED. `MAGIC_LINKS_SCHEMA_V3`
 *  is the live shape, where a link is spent once its page `POST`s.
 *
 *  ⚠️ Holds the BARE ADDRESS, and it must NOT be "fixed" to an `emailId`. Two reasons, and the second
 *  is the load-bearing one: (1) ADR-010's replication rule permits a mutable value in a token whose
 *  expiry bounds the staleness, and 30 minutes against an address that changes once in years qualifies;
 *  (2) resolving by ADDRESS is what makes a stale link fail CLOSED after an email change — no membership
 *  matches, so the link is dead. An `emailId` never goes stale, so it would keep resolving to whatever
 *  address the person holds now, minting a session for whoever still reads the old mailbox. */
export const MAGIC_LINKS_SCHEMA = `
CREATE TABLE IF NOT EXISTS MagicLinks (
  tokenHash            TEXT PRIMARY KEY,
  email                TEXT NOT NULL,
  universeGalaxyStarId TEXT NOT NULL,
  expiresAt            TEXT NOT NULL
) WITHOUT ROWID
`;

/** The scope-less rebuild (migration 18; 17 drops the shape above).
 *
 *  Two changes, and both are what "prove the mailbox, THEN choose" needs:
 *
 *  - **`universeGalaxyStarId` is NULLABLE.** A bare login link names no scope — the address proves
 *    its mailbox and the Home screen offers whatever memberships that address holds. A scope is
 *    present only when the link's own purpose named one, such as a claim.
 *  - **`purpose` records HOW the link was issued, and it is explicit rather than inferred from the
 *    scope's presence** — inference would tie the answer to a column that now holds NULL for the
 *    common case. ⚠️ **It decides nothing**, which corrects what this bullet used to say: both values
 *    land on Home, and the self-consent card opens because the
 *    membership is unaccepted, not because a claim issued the link. Its consumer is the activity
 *    log, where "claim link or login link?" is a question a reader actually asks.
 *
 *  ⚠️ A NOT NULL cannot be dropped by `ALTER TABLE`, so this arrives as DROP + CREATE rather than an
 *  alter — free here because a link is a 30-minute ephemeron, so no row is worth preserving. */
export const MAGIC_LINKS_SCHEMA_V2 = `
CREATE TABLE IF NOT EXISTS MagicLinks (
  tokenHash            TEXT PRIMARY KEY,
  email                TEXT NOT NULL,
  universeGalaxyStarId TEXT,
  purpose              TEXT NOT NULL CHECK (purpose IN ('login', 'claim')),
  expiresAt            TEXT NOT NULL
) WITHOUT ROWID
`;

/** The rebuild every emailed link rides (migration 24; 23 drops the shape above).
 *
 *  An invite is a magic link that lives 7 days, so `InviteTokens` goes (migration 25): it held four of
 *  these five columns and differed only in lifetime and `purpose`. Three changes:
 *
 *  - **`purpose` admits `'invite'`**, so the activity log still tells an invite from a sign-in. It
 *    still decides nothing.
 *  - **`returnTo` is where the consume sends the person**: a scope host's URL the login page passed
 *    and the server checked through `parseHost`, or one the server chose — a claim's or an invite's
 *    own scope host. `NULL` lands on Home.
 *  - **`spentAt` is set when the link's page `POST`s.** The page every link opens changes nothing on
 *    load, so a scanner, an `<img>` or a redirector loading it consumes nothing; the `POST` spends it
 *    once it has recorded the sessions, and the lookup reports a spent link so its page says so.
 *
 *  ⚠️ A DROP + CREATE like 17 and 18, free for the same reason: every row is an ephemeron, and the
 *  wipe makes the links outstanding at deploy moot. */
export const MAGIC_LINKS_SCHEMA_V3 = `
CREATE TABLE IF NOT EXISTS MagicLinks (
  tokenHash            TEXT PRIMARY KEY,
  email                TEXT NOT NULL,
  universeGalaxyStarId TEXT,
  purpose              TEXT NOT NULL CHECK (purpose IN ('login', 'claim', 'invite')),
  returnTo             TEXT,
  spentAt              TEXT,
  expiresAt            TEXT NOT NULL
) WITHOUT ROWID
`;

/** The rebuild signup's own link needs (migration 29; 28 drops the shape above).
 *
 *  - **`purpose` admits `'signup'`**, a link that gives a signup ticket and signs nobody in.
 *  - **`spentAt` is set on a signup link when an account is founded with a ticket it was traded for.**
 *  - **`reportedAt` is set when the person it was sent to says they never asked for it**, and
 *    **`cancelledAt`** on every unused link of that email's then. Founding sets it too, on the email's
 *    other signup links. A cancelled link reads as an expired one does. A reported link that had been
 *    used has the first and not the second.
 *
 *  ⚠️ A DROP + CREATE like 23 and 24, since SQLite cannot change a `CHECK`: every row is an
 *  ephemeron. */
export const MAGIC_LINKS_SCHEMA_V4 = `
CREATE TABLE IF NOT EXISTS MagicLinks (
  tokenHash            TEXT PRIMARY KEY,
  email                TEXT NOT NULL,
  universeGalaxyStarId TEXT,
  purpose              TEXT NOT NULL CHECK (purpose IN ('login', 'claim', 'invite', 'signup')),
  returnTo             TEXT,
  spentAt              TEXT,
  cancelledAt          TEXT,
  reportedAt           TEXT,
  expiresAt            TEXT NOT NULL
) WITHOUT ROWID
`;

/**
 * Signup tickets — what authorizes the form that founds an account, and nothing else.
 *
 * A consume that resolves to zero memberships has PROVED the address and has nowhere to send it, so
 * it issues one of these and the page goes to the signup form. The form spends the ticket instead of
 * sending a second link: the mailbox was proved by the click that issued this row.
 *
 * ⚠️ **The address is a COLUMN here because it is the ticket's whole point.** The account is founded
 * for the address in this row. The form names the address it shows, and that is only compared with
 * this one: founding for the form's would let anyone holding any ticket found an account in someone
 * else's name.
 *
 * `madeSub` and `madeGalaxy` (migrations 30 and 31) record the membership and the first app a ticket
 * founded, `acme.crm`, whose first segment is the account. They are `NULL` until it founds one. The
 * row outlives the founding so the same form sent again, after a lost answer, finishes what the
 * first one started.
 *
 * `linkHash` and `sessionHash` (migrations 32 and 33) name what the ticket was traded for, a signup
 * link or a session. Founding spends that link, and the ticket ends with that session. Both are `NULL`
 * for a ticket a sign-in link gave, which was spent as it did.
 *
 * Stored HASHED like every other one-time token, so a leaked read of this table spends nothing.
 */
export const SIGNUP_TICKETS_SCHEMA = `
CREATE TABLE IF NOT EXISTS SignupTickets (
  ticketHash TEXT PRIMARY KEY,
  email      TEXT NOT NULL,
  expiresAt  TEXT NOT NULL
) WITHOUT ROWID
`;

export const SIGNUP_TICKETS_MADE_SUB = 'ALTER TABLE SignupTickets ADD COLUMN madeSub TEXT';
export const SIGNUP_TICKETS_MADE_GALAXY = 'ALTER TABLE SignupTickets ADD COLUMN madeGalaxy TEXT';
export const SIGNUP_TICKETS_LINK_HASH = 'ALTER TABLE SignupTickets ADD COLUMN linkHash TEXT';
export const SIGNUP_TICKETS_SESSION_HASH = 'ALTER TABLE SignupTickets ADD COLUMN sessionHash TEXT';

/** Invite login channel. Token stored HASHED. Single-use (deleted on claim), 7d TTL.
 *
 *  ⚠️ Holds the BARE ADDRESS for the same two reasons as `MagicLinks`, and the fail-closed half matters
 *  MORE here: consuming an invite is a full login, the TTL is 7 days rather than 30 minutes, and an
 *  unconsumed invite is never deleted before it expires. */
export const INVITE_TOKENS_SCHEMA = `
CREATE TABLE IF NOT EXISTS InviteTokens (
  tokenHash            TEXT PRIMARY KEY,
  email                TEXT NOT NULL,
  universeGalaxyStarId TEXT NOT NULL,
  expiresAt            TEXT NOT NULL
) WITHOUT ROWID
`;

/**
 * The registry's schema as an ordered, append-only migration list, run by `@lumenize/sql-migrations`
 * in the `AuthRegistry` constructor (id-gated, atomic).
 *
 * **This is a COLLAPSED BASELINE.** It replaces a longer list whose accumulated create-then-alter pairs
 * described the same end state less clearly. Collapsing is licensed only because a full system wipe
 * removes every DO's storage, so no live DB has applied the ids it replaces.
 *
 * ⚠️ **The ids start at 9, ABOVE the replaced list's highest id (8) — deliberately, and they must never
 * be renumbered down to 1.** Ids are a high-water mark, not list positions: the runner selects on
 * `id > marker`, so a storage whose marker is already 8 would match NOTHING against a 1-based baseline
 * and return `{rowsRead: 0, rowsWritten: 0}` — byte-identical to a healthy already-current construct,
 * with no error and no signal, surfacing much later as `no such table` from an unrelated method.
 * Numbering above the mark makes that failure impossible rather than merely unlikely. Full reasoning in
 * `runAll`'s JSDoc; the convention is in `.claude/rules/durable-objects.md` § Initialization.
 *
 * **From here on APPEND-ONLY:** never edit, reorder, or reuse an applied id — add a new, higher id.
 */
export const REGISTRY_MIGRATIONS: SQLSchemaMigration[] = [
  { idMonotonicInc: 9, description: 'Scopes table (scope-existence registry)', sql: SCOPES_SCHEMA },
  { idMonotonicInc: 10, description: 'Emails table (one row per address; owns profileId)', sql: EMAILS_SCHEMA },
  { idMonotonicInc: 11, description: 'Emails(profileId) index (Profile scoped-admin authz lookup)', sql: EMAILS_PROFILE_ID_INDEX },
  { idMonotonicInc: 12, description: 'Memberships table (one per address+scope, surrogate sub PK)', sql: MEMBERSHIPS_SCHEMA },
  { idMonotonicInc: 13, description: 'RefreshTokenIndex table', sql: REFRESH_TOKEN_INDEX_SCHEMA },
  { idMonotonicInc: 14, description: 'RefreshTokenIndex(sub) index', sql: REFRESH_TOKEN_INDEX_SUB_INDEX },
  { idMonotonicInc: 15, description: 'MagicLinks table (login channel, hashed)', sql: MAGIC_LINKS_SCHEMA },
  { idMonotonicInc: 16, description: 'InviteTokens table (login channel, hashed, single-use)', sql: INVITE_TOKENS_SCHEMA },
  { idMonotonicInc: 17, description: 'Drop MagicLinks (30m ephemera; rebuilt scope-less at 18)', sql: 'DROP TABLE IF EXISTS MagicLinks' },
  { idMonotonicInc: 18, description: 'MagicLinks rebuilt — nullable scope + explicit purpose', sql: MAGIC_LINKS_SCHEMA_V2 },
  { idMonotonicInc: 19, description: 'Memberships.invitedBySub (consent-modal attribution)', sql: MEMBERSHIPS_INVITED_BY_SUB },
  { idMonotonicInc: 20, description: 'Memberships.invitedByName (inviter-asserted, display-only)', sql: MEMBERSHIPS_INVITED_BY_NAME },
  { idMonotonicInc: 21, description: 'Memberships.invitedByProfileId (consent-modal attribution)', sql: MEMBERSHIPS_INVITED_BY_PROFILE_ID },
  { idMonotonicInc: 22, description: 'SignupTickets table (fallback slug screen, hashed, short TTL)', sql: SIGNUP_TICKETS_SCHEMA },
  { idMonotonicInc: 23, description: 'Drop MagicLinks (ephemera; rebuilt at 24 with returnTo, spentAt and invites)', sql: 'DROP TABLE IF EXISTS MagicLinks' },
  { idMonotonicInc: 24, description: 'MagicLinks rebuilt — returnTo, spentAt, purpose admits invite', sql: MAGIC_LINKS_SCHEMA_V3 },
  { idMonotonicInc: 25, description: 'Drop InviteTokens (an invite is a 7-day magic link)', sql: 'DROP TABLE IF EXISTS InviteTokens' },
  { idMonotonicInc: 26, description: 'RefreshTokenIndex.actorSub (who opened a session its holder did not)', sql: REFRESH_TOKEN_INDEX_ACTOR_SUB },
  { idMonotonicInc: 27, description: 'RefreshTokenIndex.actorProfileId (the same actor, for the `act` claim)', sql: REFRESH_TOKEN_INDEX_ACTOR_PROFILE_ID },
  { idMonotonicInc: 28, description: 'Drop MagicLinks (ephemera; rebuilt at 29 for signup links)', sql: 'DROP TABLE IF EXISTS MagicLinks' },
  { idMonotonicInc: 29, description: 'MagicLinks rebuilt — purpose admits signup, cancelledAt, reportedAt', sql: MAGIC_LINKS_SCHEMA_V4 },
  { idMonotonicInc: 30, description: 'SignupTickets.madeSub (the membership a ticket founded)', sql: SIGNUP_TICKETS_MADE_SUB },
  { idMonotonicInc: 31, description: 'SignupTickets.madeGalaxy (the account and first app a ticket founded)', sql: SIGNUP_TICKETS_MADE_GALAXY },
  { idMonotonicInc: 32, description: 'SignupTickets.linkHash (the signup link a ticket was traded for)', sql: SIGNUP_TICKETS_LINK_HASH },
  { idMonotonicInc: 33, description: 'SignupTickets.sessionHash (the session a ticket was traded for)', sql: SIGNUP_TICKETS_SESSION_HASH },
];
