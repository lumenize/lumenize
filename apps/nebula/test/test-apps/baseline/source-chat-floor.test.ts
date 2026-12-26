/**
 * The source entries at the CHAT FLOOR (`.claude/rules/security.md`'s design-floor line): `readSource`,
 * `writeSource` and `buildNow` carry `requireChatFloor` — DAG
 * `write` at the `messages` node, the same check that creating a post passes at the door — so a
 * collaborator whose message triggers a turn that writes and builds under their own claims
 * can make the same calls directly. Real invited identities, the shape of the real-host
 * block in `confine-org-plane.test.ts`; every refusal is matched on its MESSAGE (a boundary
 * refusal and a DAG refusal are indistinguishable as booleans).
 *
 *  - F1 the floor: an invited member's `writeSource` is refused without a grant and lands a
 *    commit with one (the same sub, one grant apart — what makes the pair capable of
 *    catching a collapse).
 *  - F2 the path rule, in the ENTRY: a chat-`write` caller's direct write to a reserved path
 *    (`.nebula/…`, `.env`) or a traversal (`../x`) is refused with the reserved-path /
 *    traversal message — distinct from the DAG denial and from a shape error — and nothing
 *    lands: no commit, and no row file where a build reads its compiled row back;
 *    `./src/App.vue` normalises and lands.
 *  - F3 retired with the wipe bit it tested: installing a version no longer wipes.
 *  - F5 every tool of Studio's agent that names a post makes the same check as it runs, under the
 *    claims on that post.
 *  - F4 a direct write is RECORDED: `writeSource`'s debug line carries the caller's
 *    projection (ADR-016 — a direct edit answers "who and when" as a turn's does).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { AGENTS_FILES_NODE_ID, MESSAGES_NODE_ID, CHAT_MESSAGE_ONTOLOGY_VERSION, CHAT_MESSAGE_TYPES } from '@lumenize/nebula';
import type { Galaxy } from '@lumenize/nebula';
import { AGENT_SETTINGS_ID } from '@lumenize/resources';
import { ROW_PATH } from '../../../src/build-report';
import { STUDIO_TOOLS } from '../../../src/studio-agent';
import { universeAdminClient, createSubject, createInvitedClient, addressOfClient, turnCallsOf, replyTo } from '../../test-helpers';
import { NebulaClientTest, StudioClientTest } from './index';
import type { GalaxyTest } from './index';

const uniqueScope = () => `scf-${crypto.randomUUID().slice(0, 8)}.app`;
const OID_RE = /^[0-9a-f]{40}$/;
type SinkEntry = { namespace: string; level: string; message: string; data?: Record<string, unknown> };
let entries: SinkEntry[] = [];
beforeEach(() => { entries = []; setDebugSink((e) => entries.push(e as unknown as SinkEntry)); });
afterEach(() => clearDebugSink());

/** The message a mesh call was refused with, or `null` when it succeeded. */
async function refusal(p: Promise<unknown>): Promise<string | null> {
  try { await p; return null; } catch (e) { return e instanceof Error ? e.message : String(e); }
}

/** The owner (a covering universe admin), plus an invited MEMBER logged in at the galaxy —
 *  passage yes, chat-node grant NO, and no admin bit on this session (the fixture guard). */
async function ownerAndMember(scope: string) {
  const { client: owner, accessToken } = await universeAdminClient(
    NebulaClientTest, new Browser(), scope, scope, 'admin@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION,
  );
  const adminBrowser = new Browser();
  await createSubject(adminBrowser, scope, accessToken, 'member@example.com');
  const { client: member, payload } = await createInvitedClient(
    // A collaborator in Studio, so one test can post as them.
    StudioClientTest, new Browser(), scope, scope, 'member@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION,
  );
  // The dangerous shape, asserted: the chat floor is reachable by a grant, and NO dominion
  // anywhere — a co-minted `.dev` membership is a different `sub` on a different session.
  expect(payload.access?.scopeAdmin).toBeFalsy();
  const grantWrite = () => owner.lmz.callAsync('GALAXY', scope,
    owner.ctn<Galaxy>().resources.orgTree().setPermission(MESSAGES_NODE_ID, payload.sub, 'write'));
  return { owner, member, payload, grantWrite };
}

const galaxy = (c: NebulaClientTest, scope: string) => ({
  read: (path: string) => c.lmz.callAsync('GALAXY', scope, c.ctn<Galaxy>().readSource(path)) as Promise<string>,
  /** The branch head — git writes the ref with a trailing newline. */
  head: async () => (await c.lmz.callAsync('GALAXY', scope, c.ctn<Galaxy>().readSource('.git/refs/heads/main')) as string).trim(),
  write: (path: string, content: string) =>
    c.lmz.callAsync('GALAXY', scope, c.ctn<Galaxy>().writeSource(path, content)) as Promise<{ oid: string; path: string }>,
});

describe('the source entries sit at the chat floor', () => {
  it('F1: an invited member\'s writeSource is refused WITHOUT a chat-node grant and lands a commit WITH one', async () => {
    const scope = uniqueScope();
    const { owner, member, grantWrite } = await ownerAndMember(scope);
    const g = galaxy(member, scope);

    // THE DOOR: refused at the DAG — the message names the tier and the node. Passage
    // admitted the call (a boundary refusal would read `No passage from …`), and a
    // dominion guard would read `Admin access required` — neither is this.
    const denied = await refusal(g.write('src/App.vue', '<template><p>no</p></template>'));
    expect(denied).toMatch(/^write permission required on node /);
    expect(await refusal(g.read('src/App.vue'))).toMatch(/^write permission required on node /);

    // POSITIVE CONTROL: the covering owner grants `write` at the `messages` node → the SAME
    // caller's SAME op lands and returns a commit oid.
    await grantWrite();
    const { oid, path } = await g.write('src/App.vue', '<template><p>granted</p></template>');
    expect(oid).toMatch(OID_RE);
    expect(path).toBe('src/App.vue');
    expect(await g.read('src/App.vue')).toBe('<template><p>granted</p></template>');

    owner[Symbol.dispose](); member[Symbol.dispose]();
  });

  // The floor asks the tree with no version, so a host that has moved to a version this code does
  // not name still answers the grant check, never a stale error. Mutation: have `requireChatFloor`
  // pass the chat seed's version to `orgTree`, and this caller hears `OntologyStaleError`.
  it('F1b: a caller with no grant hears PermissionDeniedError on a Galaxy that installed another version', async () => {
    const scope = uniqueScope();
    const { owner, member } = await ownerAndMember(scope);
    const next = { version: 'chat-next', types: `${CHAT_MESSAGE_TYPES}\ninterface Extra { note: string }` };
    await owner.lmz.callAsync('GALAXY', scope, owner.ctn<GalaxyTest>().setChatSourceForTest(next), { timeoutMs: 60_000 });
    // An op pinned to the new version makes the Galaxy install it.
    const posted = await owner.lmz.callAsync('GALAXY', scope, (owner.ctn() as any).resources.transaction('chat-next', {
      [crypto.randomUUID()]: { op: 'create', typeName: '_ChatMessage', nodeId: MESSAGES_NODE_ID, value: { content: 'on next' } },
    }), { timeoutMs: 60_000 }) as { ok: boolean };
    expect(posted.ok).toBe(true);
    expect(await owner.lmz.callAsync('GALAXY', scope, owner.ctn<GalaxyTest>().installedChatVersionForTest())).toBe('chat-next');

    const error = await member.lmz.callAsync('GALAXY', scope, member.ctn<Galaxy>().readSource('src/App.vue')).then(() => null, (e: Error) => e);
    expect(error?.name).toBe('PermissionDeniedError');
    owner[Symbol.dispose](); member[Symbol.dispose]();
  });

  it('F2: the path rule binds in the ENTRY — reserved and traversal paths are refused, nothing moves, ./ normalises', async () => {
    const scope = uniqueScope();
    const { owner, member, grantWrite } = await ownerAndMember(scope);
    await grantWrite();
    const g = galaxy(member, scope);

    // Baselines the refused writes must not move: the branch head, and the row file.
    const headBefore = await g.head();
    expect(headBefore).toMatch(OID_RE);
    expect(await refusal(g.read(ROW_PATH))).not.toBeNull();

    // The row file a build reads its compiled row back from, so this negative is capable of
    // failing: without the entry's rule the planted row lands there for the next build to read.
    const label = '0123456789abcdef0123456789abcdef01234567';
    const row = JSON.stringify({ version: label, types: '', validatorBundle: '', relationships: {} });
    expect(await refusal(g.write(ROW_PATH, row))).toMatch(/^Reserved path rejected/);
    expect(await refusal(g.write('.env', 'SECRET=1'))).toMatch(/^Reserved path rejected/);
    expect(await refusal(g.write('../x', 'escaped'))).toMatch(/'\.\.' segment rejected/);

    expect(await g.head()).toBe(headBefore); // no new commit
    expect(await refusal(g.read(ROW_PATH))).not.toBeNull(); // no row file

    // The normalisation: a model- or client-written `./` names the same file, and the
    // commit that lands names it without the prefix.
    const { oid, path } = await g.write('./src/App.vue', '<template><p>dot-slash</p></template>');
    expect(oid).toMatch(OID_RE);
    expect(path).toBe('src/App.vue');
    expect(await g.head()).toBe(oid);

    owner[Symbol.dispose](); member[Symbol.dispose]();
  });

  it('F4: a direct writeSource is RECORDED — its debug line carries the caller\'s projection', async () => {
    const scope = uniqueScope();
    const { owner, member, payload, grantWrite } = await ownerAndMember(scope);
    await grantWrite();
    const g = galaxy(member, scope);

    entries = [];
    await g.write('src/App.vue', '<template><p>recorded</p></template>');
    const commits = entries.filter((e) => e.namespace === 'nebula.Galaxy.writeSource' && e.message === 'commit');
    expect(commits).toHaveLength(1);
    const data = commits[0]!.data as { path?: string; clientAddress?: string; recordedClaims?: { sub?: string; act?: unknown } };
    expect(data.path).toBe('src/App.vue');
    // The projection names the MEMBER (the subject of the verified claims), not the owner
    // who granted them, and the client that made the call. Mutation: strip the claims from
    // the log line → `recordedClaims` is absent → red.
    expect(data.recordedClaims?.sub).toBe(payload.sub);
    expect(data.recordedClaims?.act).toBeUndefined(); // self-acting — no delegation chain
    expect(data.clientAddress).toBe(addressOfClient(member));

    owner[Symbol.dispose](); member[Symbol.dispose]();
  });

  it('F5: the poster\'s grant revoked mid-turn refuses every tool that names their post, each as it runs, and not the reply, which is the agent\'s own write', async () => {
    // The agent posts as itself, on its own grant at `chat`, so what happens to the poster's grant after
    // the post cannot refuse the reply. The scripted model pauses two seconds before its reply, and the
    // OWNER revokes the member's `write` inside that window. Read from the owner's side, since the
    // member's own read goes with the grant, which the tail proves. Mutation: store the reply under the
    // claims of the post it answers → it is refused at `chat`, no reply lands, and the wait reds.
    //
    // Each tool that names a post checks the chat floor just before it runs, under the claims on that post.
    // So taking away a person's `write` stops the agent working for them, and the model reads the
    // refusal as the call's error. Mutation: leave the check out of the list, or let any one tool of it
    // past → that tool runs, or fails in some words of its own.
    const scope = uniqueScope();
    const { owner, member, payload, grantWrite } = await ownerAndMember(scope);
    await grantWrite();
    // Arguments that fit each tool, since a call that does not fit is refused for that alone.
    const args: Record<string, object> = {
      write_file: { path: 'src/after-revoke.txt', content: 'written after the revoke' },
      edit_file: { path: 'src/App.vue', anchor: '<template>', replacement: '<template><!-- after the revoke -->' },
      read_file: { path: 'src/App.vue' }, list_files: { path: 'src' }, grep: { pattern: 'a', path: 'src' }, git: { args: ['init', 'after-revoke'] },
      remove_reference: { name: 'after-revoke' }, build: {},
      read_attachment: { id: crypto.randomUUID() }, keep_attachment: { id: crypto.randomUUID(), path: 'docs/after-revoke.md' },
      invite: { email: 'after-revoke@example.com' }, set_agent_profile: { name: 'after-revoke' }, run_in_tab: { tab: 'me', code: 'return 1' },
      read_resource: { id: AGENT_SETTINGS_ID }, query_resources: { typeName: '_AgentsFile', nodeId: AGENTS_FILES_NODE_ID },
      write_resources: { ops: { 'new:a': { op: 'create', typeName: '_AgentsFile', nodeId: AGENTS_FILES_NODE_ID, value: { path: 'a.md', text: 'a' } } } },
    };
    // From the list the turn itself has, so a tool added there is tested here.
    const names = STUDIO_TOOLS.filter(({ namesNoPost }) => !namesNoPost).map(({ definition }) => definition.function.name);
    expect(Object.keys(args).sort(), 'each tool needs arguments here').toEqual([...names].sort());
    owner.callGalaxySeedChatScript(scope, [
      { __delayMs: 2000 },
      { choices: [{ message: { content: '', reasoning_content: '', tool_calls: names.map((name) => ({ id: name, type: 'function', function: { name, arguments: JSON.stringify(args[name]) } })) } }] },
      { choices: [{ message: { content: 'Still here after the revoke.', reasoning_content: '', tool_calls: [] } }] },
    ]);
    const posted = await member.postUserMessage('are you there?');
    await owner.lmz.callAsync('GALAXY', scope, owner.ctn<Galaxy>().resources.orgTree().revokePermission(MESSAGES_NODE_ID, payload.sub));
    try {
      const { id, value } = await replyTo(owner, posted);
      expect(value.content).toBe('Still here after the revoke.');
      // Under the member's claims, and refused with the message a direct call gets, naming `messages`.
      const calls = await turnCallsOf(owner, scope, id);
      expect(calls.map((c) => [c.name, c.error, c.claims?.sub, c.result])).toEqual(
        names.map((name) => [name, `write permission required on node ${MESSAGES_NODE_ID}`, payload.sub, undefined]));
    } catch (e) {
      // A red says WHY: the Galaxy's own turn entries ride the sink.
      const turn = entries.filter((x) => /nebula\.Galaxy\.(trigger|turn)/.test(x.namespace))
        .map((x) => `${x.level} ${x.namespace} ${x.message} ${(x.data?.error as { message?: string } | undefined)?.message ?? JSON.stringify(x.data?.error ?? '')}`);
      throw new Error(`${e instanceof Error ? e.message : String(e)} — the Galaxy's turn entries: ${turn.join(' | ').slice(0, 1500)}`);
    }
    // Nothing was written.
    await expect(owner.lmz.callAsync('GALAXY', scope, owner.ctn<Galaxy>().readSource('src/after-revoke.txt'))).rejects.toThrow();
    // The premise held — the grant is gone: the member's direct write is refused now.
    expect(await refusal(galaxy(member, scope).write('src/x.txt', 'x'))).toMatch(/write permission required on node/);
  });
});
