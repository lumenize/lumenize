/**
 * The client posts a human Message + attribution derives ONLY from the stamp.
 *
 * `StudioClient.postUserMessage` (the create half of `chat`) writes ONE atomic Message
 * carrying NO identity fields — attribution comes entirely from the server-stamped
 * `meta.recordedClaims` (verified claims), which is what makes author spoofing impossible.
 * It rides the chat query, so the sender AND a second subscriber both see it via the
 * fanout — the sender does NOT optimistically echo (D-echo default: wait for the
 * rerun). A user message is never streamed (no `handleStreamChunk` fires for it).
 *
 * The spoof criteria live here too: a client smuggling `author`/`role` keys through the
 * raw transaction surface cannot alter the DERIVED attribution (the derivation reads
 * only the stamp — assert the render, never absence-from-storage: typia won't strip).
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { ROOT_NODE_ID } from '@lumenize/resources';
import { DEFAULT_CHAT_ID, MESSAGES_NODE_ID, CHAT_MESSAGE_ONTOLOGY_VERSION, deriveKind, deriveParticipants } from '@lumenize/nebula';
import type { Snapshot } from '@lumenize/resources';
import { env } from 'cloudflare:test';
import { deploymentOrigin, platformOrigin } from '@lumenize/mesh/client';
import { NEBULA_SUB } from '@lumenize/mesh/auth';
import { createTestToken } from '@lumenize/mesh/auth/testing';
import { adminClientAt, universeAdminClient, ORIGIN, pageOf } from '../../test-helpers';
import { NebulaClientTest, StudioClientTest, GalaxyTest } from './index';
import type { StarTest } from './index';

const uniqueChatScope = () => `c3p-${crypto.randomUUID().slice(0, 8)}.app`;
const chatQuery = {
  typeName: 'Message', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': DEFAULT_CHAT_ID },
};

  // ⚠️ `universeAdminClient`, not `adminClientAt`: chat lives at the GALAXY tier ({u}.{g})
  // post-collapse, and `adminClientAt` is star-tier only — the covering universe admin is how
  // a galaxy is administered.
function devClient(scope: string, email = 'admin@example.com') {
  return universeAdminClient(
    StudioClientTest, new Browser(), scope, scope, email, CHAT_MESSAGE_ONTOLOGY_VERSION,
    { resourceHostBinding: 'GALAXY', chatHostBinding: 'GALAXY', chatScope: scope },
  );
}

describe('child3 Phase 4 — client posts the user Message', () => {
  it('sender and a 2nd subscriber both see posted user Messages in send order; no streaming for a user message', async () => {
    const scope = uniqueChatScope();
    const { client: sender, payload: senderPayload } = await devClient(scope);
    const { client: observer } = await devClient(scope); // distinct participant (same admin email, different client)

    using ss = sender.resources.subscribeQuery(chatQuery); await ss.ready;
    using so = observer.resources.subscribeQuery(chatQuery); await so.ready;
    expect(ss.resourceIds).toEqual([]);

    // Sender posts m1, then observer posts m2 (separate transactions, advancing clock →
    // distinct validFrom → chronological order).
    const m1 = await sender.postUserMessage('hello from sender');
    await vi.waitFor(() => expect(ss.resourceIds).toContain(m1));   // sender sees its OWN via the fanout (no echo)
    await vi.waitFor(() => expect(so.resourceIds).toContain(m1));   // observer sees it too

    const m2 = await observer.postUserMessage('hi from observer');
    // Both clients converge on the same ordered membership [m1, m2].
    await vi.waitFor(() => expect(ss.resourceIds).toEqual([m1, m2]));
    await vi.waitFor(() => expect(so.resourceIds).toEqual([m1, m2]));

    // The observer reads m1: content from the value; ATTRIBUTION only from the stamp.
    const snap = await observer.resources.read('Message', m1) as Snapshot;
    const v = snap.value as { content?: string; author?: string; role?: string };
    expect(v.content).toBe('hello from sender');
    // The writer writes NO identity fields (a value-side author/role would be a second,
    // forgeable source of truth). Capable-of-failing: restore the old value-side stamps → red.
    expect(v.author).toBeUndefined();
    expect(v.role).toBeUndefined();
    // The server-stamped recordedClaims IS the attribution: the sender's verified sub +
    // profileId, and NO act chain on a human's own message.
    expect(snap.meta.recordedClaims.sub).toBe(senderPayload.sub);
    expect(snap.meta.recordedClaims.sub).not.toContain('@'); // never re-anchor on an email
    expect(snap.meta.recordedClaims.profileId).toBe(senderPayload.profileId);
    expect(snap.meta.recordedClaims.act).toBeUndefined();
    // The DERIVED display: a human message from the sender, one party.
    expect(deriveKind(snap.meta.recordedClaims)).toBe('human');
    expect(deriveParticipants(snap.meta.recordedClaims)).toEqual([
      { sub: senderPayload.sub, kind: 'human', profileId: senderPayload.profileId },
    ]);
    expect(snap.meta.nodeId).toBe(MESSAGES_NODE_ID);

    // D-human-no-stream: posting a user Message streams NOTHING (a single atomic create,
    // not the assistant progress path). Capable-of-failing: wiring a stream into the post
    // would make these non-zero.
    expect(sender.streamChunkCount).toBe(0);
    expect(observer.streamChunkCount).toBe(0);

    sender[Symbol.dispose](); observer[Symbol.dispose]();
  });

  // In this lane because a host that answers `checking` and then current cannot be asked of the
  // real stack on demand: a Star stands in as the chat host, moved off the Client's version with
  // its Galaxy's answer held. Mutation: send `postUserMessage` past the Client's versioned path →
  // the `checking` answer rejects the post.
  it('a post answered `checking` is sent again, and resolves once the host is current', async () => {
    const star = `c3p-${crypto.randomUUID().slice(0, 8)}.app.tenant-a`;
    const email = 'checking@example.com';
    const types = 'interface Message { chat: string; content: string }';
    const asks: Array<Record<string, unknown> | undefined> = [];
    setDebugSink((e) => {
      const entry = e as unknown as { namespace: string; message: string; data?: Record<string, unknown> };
      if (entry.namespace === 'nebula.Resources.source' && entry.message === 'ask' && entry.data?.instanceName === star) asks.push(entry.data);
    });
    const { client: admin } = await adminClientAt(NebulaClientTest, new Browser(), star, star, email, 'v1');
    const install = async (version: string) => {
      admin.callStarInstallOntology(star, { version, types });
      await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
      expect(admin.lastError).toBeUndefined();
    };
    await install('v1');
    admin.callStarCreateNodeWithId(star, MESSAGES_NODE_ID, ROOT_NODE_ID, 'messages', 'Messages');
    await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
    const reloads: unknown[] = [];
    const { client: poster } = await adminClientAt(StudioClientTest, new Browser(), star, star, email, 'v1',
      { chatHostBinding: 'STAR', chatScope: star, onShouldRefreshUI: (info: unknown) => { reloads.push(info); } });
    await install('v0');
    await admin.lmz.callAsync('STAR', star, admin.ctn<StarTest>().holdOntologyAnswersForTest(true));

    try {
      const posted = poster.postUserMessage('sent again');
      await vi.waitFor(() => expect(asks.some((a) => a?.pinned === 'v1')).toBe(true));
      await install('v1');
      const messageId = await posted;
      const snap = await admin.resources.read('Message', messageId) as Snapshot;
      expect((snap.value as { content?: string }).content).toBe('sent again');
      expect(reloads).toEqual([]);
    } finally {
      clearDebugSink();
      admin[Symbol.dispose](); poster[Symbol.dispose]();
    }
  });

  it('CHAT PAIR: no pair → loud throw on postUserMessage; a MIXED-pair client writes to the CHAT host, never the resource pair', async () => {
    const scope = uniqueChatScope();
    // ONE identity throughout — the subject here is ROUTING, and a claimed universe only
    // logs its own admin back in (a second email would 401 at refresh).
    const email = 'pairfence@example.com';

    // (a) The loud throw — resource pair present (the tempting fallback), chat pair absent.
    const { client: pairless } = await universeAdminClient(
      StudioClientTest, new Browser(), scope, scope, email, CHAT_MESSAGE_ONTOLOGY_VERSION,
      { resourceHostBinding: 'GALAXY' },
    );
    await expect(pairless.postUserMessage('hi')).rejects.toThrow(/no chat host/);

    // (b) The misroute fence needs a fixture whose two pairs genuinely DIFFER (same-pair fixtures
    // are the safe shape — a fallback would be invisible): resources at the STAR `.dev` tier,
    // chat at the covering GALAXY. The posted Message must be readable on the GALAXY plane.
    const { client: mixed, payload: mixedPayload } = await universeAdminClient(
      StudioClientTest, new Browser(), `${scope}.dev`, `${scope}.dev`, email,
      CHAT_MESSAGE_ONTOLOGY_VERSION,
      { resourceHostBinding: 'STAR', chatHostBinding: 'GALAXY', chatScope: scope },
    );
    // From the `.dev` page this admin holds no dominion over the galaxy above it (the host rule),
    // so its post needs the chat write a poster there is granted, given from the galaxy's page.
    const { client: galaxyReader } = await devClient(scope, email);
    await galaxyReader.orgTree.setPermission(MESSAGES_NODE_ID, mixedPayload.sub, 'write');
    const posted = await mixed.postUserMessage('routed to the galaxy');
    const snap = await galaxyReader.resources.read('Message', posted) as Snapshot;
    expect((snap.value as { content?: string }).content).toBe('routed to the galaxy');
    expect(snap.meta.nodeId).toBe(MESSAGES_NODE_ID);

    pairless[Symbol.dispose](); mixed[Symbol.dispose](); galaxyReader[Symbol.dispose]();
  });

  it('SPOOF FENCE: smuggled author/role keys cannot alter the derived attribution', async () => {
    const scope = uniqueChatScope();
    const { client: mallory, payload } = await devClient(scope, 'mallory@example.com');

    // Post through the RAW transaction surface with forged identity keys in the value.
    // typia is non-strict — they persist at rest — but the derivation never reads them.
    const forgedId = crypto.randomUUID();
    const out = await mallory.resources.transaction({
      [forgedId]: {
        op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID,
        value: { chat: DEFAULT_CHAT_ID, content: 'hi', author: 'the-ceo', role: 'assistant' },
      },
    });
    expect(out.kind).toBe('committed');

    const snap = await mallory.resources.read('Message', forgedId) as Snapshot;
    // The forged keys persisted (non-strict — assert the RENDER, never absence-from-storage)…
    expect((snap.value as { author?: string }).author).toBe('the-ceo');
    // …and change NOTHING: attribution derives from the verified stamp alone. A write records
    // the claims its call carries and nothing a caller sends, so the subject is the sender,
    // `act` is absent and the kind is human.
    expect(snap.meta.recordedClaims.sub).toBe(payload.sub);
    expect(snap.meta.recordedClaims.act).toBeUndefined();
    expect(deriveKind(snap.meta.recordedClaims)).toBe('human');

    mallory[Symbol.dispose]();
  });

  it('ACT-BEARING trigger: the impersonated post keeps its chain, and the agent\'s reply records the agent alone', async () => {
    const scope = uniqueChatScope();
    // Seed the chat host (the Chat row) with an ordinary admin first.
    const { client: admin } = await devClient(scope);

    // An act-bearing session: the coach driving the user's authority — the claim shape a
    // real `impersonate()` mint produces. Rung-3 mint, justified per-site (ADR-009): the
    // subject here is the CHAIN SEMANTICS of the stamp, and the real impersonation path is
    // exercised end-to-end by the Phase-4 /live headline; the mint isolates the depth-2
    // nesting without enrolling a second identity through the full invite flow.
    const userSub = crypto.randomUUID();
    const userProfile = crypto.randomUUID();
    const coachSub = crypto.randomUUID();
    const coachProfile = crypto.randomUUID();
    const { access_token } = await createTestToken({
      issuer: platformOrigin(deploymentOrigin(env)),
      privateKey: (env as any).JWT_PRIVATE_KEY_BLUE,
      activeScope: scope, instanceName: scope, scopeAdmin: true,
      sub: userSub, profileId: userProfile,
      actor: { sub: coachSub, profileId: coachProfile },
      ttlSeconds: 3600,
    })();
    const browser = new Browser();
    const ctx = browser.context(pageOf(scope));
    const impersonated = new StudioClientTest({
      baseUrl: pageOf(scope), platformOrigin: ORIGIN,      ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
      resourceHostBinding: 'GALAXY', chatHostBinding: 'GALAXY', chatScope: scope,
      accessToken: access_token, instanceName: `${userSub}.${crypto.randomUUID().slice(0, 8)}`,
      fetch: ctx.fetch, WebSocket: ctx.WebSocket,
      sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
    });
    await vi.waitFor(() => expect(impersonated.connectionState).toBe('connected'));

    // The impersonated session posts: subject = user, actor = coach (depth 1).
    const u1 = await impersonated.postUserMessage('do it for me');
    const human = await impersonated.resources.read('Message', u1) as Snapshot;
    expect(human.meta.recordedClaims).toMatchObject({
      sub: userSub, profileId: userProfile,
      act: { sub: coachSub, profileId: coachProfile },
    });

    // The agent's reply is committed from inside that act-bearing call and carries none of it:
    // the agent posts as itself, so neither the user nor the coach appears on its record.
    // Mutation: commit it under the call's own context → its subject is the user.
    const a1 = crypto.randomUUID();
    impersonated.callGalaxyCommitAgent(scope, DEFAULT_CHAT_ID, a1, 'Done.', MESSAGES_NODE_ID, u1);
    await vi.waitFor(() => expect(impersonated.callCompleted).toBe(true));
    expect(impersonated.lastError).toBeUndefined();
    const agent = await impersonated.resources.read('Message', a1) as Snapshot;
    expect(agent.meta.recordedClaims).toMatchObject({ sub: NEBULA_SUB, profileId: NEBULA_SUB });
    expect(agent.meta.recordedClaims.act).toBeUndefined();
    expect(deriveParticipants(agent.meta.recordedClaims).map((p) => [p.sub, p.kind])).toEqual([[NEBULA_SUB, 'agent']]);
    // The post's own byline walk, top-down: {coach} for {user}.
    expect(deriveParticipants(human.meta.recordedClaims).map((p) => [p.sub, p.kind])).toEqual([
      [coachSub, 'human'], [userSub, 'human'],
    ]);

    admin[Symbol.dispose]();
    impersonated[Symbol.dispose]();
  });

  // Pure, so it needs no running system: no write records a person with the agent acting for
  // them until a turn's tools run under a post's recorded claims, and the walk is a function of the record.
  // Mutations: read `kind` from the outermost `act` → the agent's own record reads human and the
  // person's reads agent; drop the chain walk → the middle entry is missing.
  it('kind and the byline walk read the record: the agent as subject is the agent, and a person the agent acted for is a person', () => {
    const agentOwn = { sub: NEBULA_SUB, profileId: NEBULA_SUB };
    const forPerson = { sub: 'user-1', profileId: 'p-user', act: { sub: NEBULA_SUB, profileId: NEBULA_SUB, act: { sub: 'coach-1', profileId: 'p-coach' } } };
    expect(deriveKind(agentOwn)).toBe('agent');
    expect(deriveKind(forPerson)).toBe('human');
    expect(deriveParticipants(forPerson).map((p) => [p.sub, p.kind])).toEqual([
      [NEBULA_SUB, 'agent'], ['coach-1', 'human'], ['user-1', 'human'],
    ]);
  });
});
