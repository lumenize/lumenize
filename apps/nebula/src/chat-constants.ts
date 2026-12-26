/**
 * Chat-identity constants + the platform chat ontology SOURCE.
 *
 * Kept **client-safe**, with no import at all, so BOTH Studio's page (which reaches it through the `./client` entry and hands
 * {@link CHAT_MESSAGE_ONTOLOGY_VERSION} to its client for every chat op) and the server can
 * use them WITHOUT dragging server code into the browser bundle. The COMPILE of {@link CHAT_MESSAGE_TYPES} lives in `./chat-ontology` (it
 * reaches the parser-validator → `cloudflare:workers`); only the pure strings live here.
 */

/** One snapshot of a post, named by its whole key. A turn's calls name the person's post they
 *  acted for this way, since the claims a call runs under are the ones stored with that version. */
export interface MessageSnapshot { id: string; validFrom: string }

/**
 * The DAG node the whole conversation hangs from: a node of its own beneath the Galaxy's root, at a
 * fixed id as the root's is, so a grant on it covers the chat and nothing a later node beside it
 * holds. Its children are {@link MESSAGES_NODE_ID}, where the thread lives, with
 * {@link AGENTS_FILES_NODE_ID} beneath it, and {@link ROUNDS_NODE_ID}, where each turn's rounds live.
 * A grant here covers both, so it is where whoever sees the chat gets `read`, and where the agent holds
 * its `write`.
 *
 * Nobody's request creates these nodes. The plane creates this one wherever it builds a Galaxy's tree,
 * and the Galaxy creates the ones beneath it in its own `onStart`, through the call a page makes. Both
 * write as the Galaxy's system principal, and only where a node is absent, so one an admin has renamed
 * or moved stays as they left it. The agent holds no membership, so its `write` here is its only way to
 * read the thread, post and store its rounds (ADR-025). An admin can revoke it, and the plane writes it
 * back at the Galaxy's next start or at the next post.
 */
export const CHAT_NODE_ID = '00000000-0000-4000-8000-000000000004';

/**
 * The DAG node every post of Studio's chat and every `ServedBuild` lives under, a child of
 * {@link CHAT_NODE_ID}, at a fixed id. This node is what makes a `_ChatMessage` one of the chat's:
 * the query for the thread names it, so a post anywhere else is no part of the chat. A grant here
 * is a person's place in the conversation: `read`, `write` to post, and `admin` to invite and
 * manage. `write` here is the chat floor ({@link requireChatFloor} in `galaxy.ts`), which is also
 * what reading and writing source and starting a build take.
 */
export const MESSAGES_NODE_ID = '00000000-0000-4000-8000-000000000002';

/**
 * The DAG node a turn's rounds and its `TurnSummary` live under, beside {@link MESSAGES_NODE_ID}
 * beneath {@link CHAT_NODE_ID}, at a fixed id. Nobody's grant at `messages` covers it, so what is
 * here was written by the agent, whose `write` at `chat` covers it, or, for a `TurnSummary`, by an
 * app admin or someone an admin granted `write` here. No page can write a round at all. Nothing ties
 * `TurnSummary` to this node, so a member can create one at `messages`. Every reader's query names
 * this node, which keeps such a one out.
 */
export const ROUNDS_NODE_ID = '00000000-0000-4000-8000-000000000003';

/**
 * The DAG node what a user-developer tells the agent in their app sits at: each `_AgentsFile`, such
 * as `AGENTS.md`, and the one `_AgentSettings`. It is a child of {@link MESSAGES_NODE_ID}, so a
 * collaborator's `write` there covers it and an invite names no grant for it. It grants `anyone`
 * `read`, so every caller with passage into the Galaxy reads it, which each of the app's Stars has.
 */
export const AGENTS_FILES_NODE_ID = '00000000-0000-4000-8000-000000000005';

/**
 * What an invite to the conversation gives a collaborator: `write` at `messages`, to post, and
 * `read` at `chat`, to read each turn's rounds as well as the thread. One invite names both, so a
 * revoke at `messages` ends the posting and leaves the reading, which a revoke at `chat` ends.
 */
export const COLLABORATOR_GRANTS: Array<{ nodeId: string; permission: 'read' | 'write' }> = [
  { nodeId: MESSAGES_NODE_ID, permission: 'write' },
  { nodeId: CHAT_NODE_ID, permission: 'read' },
];

/**
 * The platform chat ontology's version — the value a chat client sends on every data op (the
 * `ontologyVersion` the Galaxy host ENFORCES; a mismatch answers `OntologyStaleError`). It is
 * generated with the chat seed row (`scripts/gen-validator-seeds.ts`), as the tree id over the
 * platform's declarations, {@link CHAT_MESSAGE_TYPES} and the row's validator bundle, so it moves
 * whenever the row does and the chat loader's bundle id, which derives from it, never names a
 * stale bundle. The platform's chat ontology lives in this (platform) repo and installs as one
 * seeded version.
 */
export { CHAT_MESSAGE_ONTOLOGY_VERSION } from './chat-version';

/**
 * What the chat ontology's version covers, as the files its tree id is taken over: the
 * platform's declarations, the chat types, and the seed row's validator bundle. The bundle is
 * among them so that a new bundle from unchanged declarations, as a parser-validator bump makes,
 * still moves the version a warm Worker Loader is keyed by.
 */
export function chatVersionFiles(platformTypes: string, chatTypes: string, validatorBundle: string): Record<string, string> {
  return { '_platform.d.ts': platformTypes, 'types.d.ts': chatTypes, 'validator.mjs': validatorBundle };
}

/**
 * What a turn of Studio's agent came to, as it is stored. The Galaxy writes it with the turn's
 * reply, in one transaction, so a reply that came from a turn always has one.
 */
export interface TurnSummary {
  /** The reply's id. */
  message: string;
  model: string;
  /** The commit the turn started from. */
  sourceCommit?: string;
  /** How many rounds the turn took. */
  rounds: number;
  /** Why the turn stopped, as `StopReason` in `codegen-loop.ts` names it. */
  stop: string;
  /** What stopped it, in words our own code wrote. Everyone in the chat can read it, so the text of
   *  a caught Error never goes here: the model service's can name our Cloudflare account. */
  detail?: string;
  /** The files the turn wrote, each once. */
  appliedPaths: string[];
  /** What the turn's last build found, absent when it ran none. */
  build?: { checked: string[]; findings: string[]; refusals: string[] };
}

/**
 * The Galaxy's own ontology, in source (ADR-001 — TS types ARE the schema). The posts and rounds of
 * Studio's chat are platform types, `_ChatMessage` and `_ChatRound`, declared once for every chat in
 * `packages/resources/src/platform-types.ts`. What is here is only Studio's.
 *
 * `ServedBuild` records each build a Star's host starts serving (ADR-024's build version): a landing
 * creates one at a fresh id, `{ star: 'dev', buildVersion }`, at {@link MESSAGES_NODE_ID}, and Studio
 * subscribes to them, so every Studio on the app hears every landing. `star` names the Star slug
 * whose host serves it.
 *
 * `TurnSummary` is what a turn came to ({@link TurnSummary}), at {@link ROUNDS_NODE_ID}. `message`
 * names the agent's reply by id (ADR-006). `build.checked` is what tsc looked at, so a checked file
 * absent from `findings` is KNOWN CLEAN. `findings` are raw diagnostic lines, each carrying its file
 * and line, and `refusals` are the source check's, each one string as the build's report carries it.
 * ⚠️ `build` is an INLINE type literal, deliberately: the ontology compiler treats ANY named interface
 * in this text as an ontology type and rewrites a field typed as one to a by-id `string` (ADR-006).
 *
 * No type here declares an index. Every reader wants all of a type's resources on one orgTree node,
 * and finds them by the node.
 *
 * A change here moves {@link CHAT_MESSAGE_ONTOLOGY_VERSION} when the seed row is regenerated. An
 * already-seeded Galaxy then installs the new row the first time a client pinned to it asks,
 * since the plane installs its source's row on a mismatch (`Resources`' version rule), and it
 * tells each client on the old version to reload once.
 */
export const CHAT_MESSAGE_TYPES = [
  'interface Chat { title: string }',
  'interface ServedBuild { star: string; buildVersion: string }',
  `interface TurnSummary {
    message: _ChatMessage;
    model: string;
    sourceCommit?: string;
    rounds: number;
    stop: string;
    detail?: string;
    appliedPaths: string[];
    build?: { checked: string[]; findings: string[]; refusals: string[] };
  }`,
].join('\n');
