/**
 * **The two directions, driven live: upward passage RETURNS, upward dominion REFUSES — and downward
 * passage without dominion is gone.**
 *
 * ADR-015's whole point is that these are different verdicts, and the failure mode is collapsing
 * them into one. Both halves are asserted here over **NAMED METHODS**, because "denied" is also
 * what a boundary refusal produces — a criterion whose only observable is a denial cannot red
 * against the collapse it exists to catch.
 *
 * 🚨 **Do NOT "fix" the upward arm into a denial.** ADR-015 § *Terminology*'s *Lacking dominion is
 * not a denial* bullet: a caller with passage but no dominion may still be granted a great deal by
 * the methods it reaches, as the callee's own guards decide. A Star member reading its Galaxy's
 * ontology is exactly that shape and MUST be granted. Several reviewers have reached for the
 * denial reading; it is wrong every time.
 *
 * Three limbs:
 *  1. **Upward passage confers no dominion.** A star-scoped member reaches its parent Galaxy:
 *     `Galaxy.getCurrentOntology` (bare `@mesh()`) RETURNS, while an update of the Galaxy's `_About`,
 *     which only dominion or a grant of `write` at `about` lands, REFUSES. Collapse either
 *     direction and exactly one flips.
 *     Through the Galaxy's one `resources` door, the same member's transaction is ADMITTED and told
 *     `permission` as a resolved result, while the per-op entry it replaced is refused as ABSENT; and
 *     its subscribe to the Galaxy's tree and roster both land, since what a tree or roster shows is
 *     visible to anyone with passage (checks happen where an action is taken, never at the view).
 *  2. **Downward is total for an admin.** The Galaxy admin's own update of the `_About` lands, so
 *     limb 1's refusal is about the CALLER's dominion rather than a write nobody can make.
 *  3. **A non-admin reaches its own scope and nothing beneath it.** A galaxy-tier non-admin gets no
 *     token on a tenant Star's host beneath their galaxy — the refresh mints a plain membership on
 *     its own host only — and the token their galaxy's page does get is refused at the Star's
 *     passage boundary. Both refusals are matched by message.
 *
 * ⚠️ **Real logins throughout (ADR-009 rung 1), and that is what makes limb 3 meaningful.**
 * `provisionStarAdmin` claims a Star through the open self-signup path, so the member's `authScope`
 * is the Star itself — decided by the server, not by a fixture that could have been built in the
 * shape that passes either way.
 *
 * `needsContainer = false` — auth and mesh calls only, never a build, so the boot skips Docker.
 */
import assert from 'node:assert/strict';
import { waitForEmail, uniqueTestEmail } from '@lumenize/email-test/client';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar, treeOf } from '../lib/harness';
import { testSlug } from '../lib/test-scopes';
import {
  provisionStarAdmin, provisionAndLogin, refreshAccessToken, acceptInviteAndLogin, refreshFromPage, refreshCookie,
  requestStarClaim,
} from '../../test/lib/email-login';
import { MESSAGES_NODE_ID, CHAT_MESSAGE_ONTOLOGY_VERSION, DEFAULT_CHAT_ID } from '@lumenize/nebula/client';
import { ABOUT_ID, ROOT_NODE_ID } from '@lumenize/resources/client';
import type { EnsureNodeResult } from '@lumenize/resources';

export const needsContainer = false;

/**
 * Minimal STRUCTURAL shapes for the two nodes this scenario calls — declared locally rather than
 * imported from `@lumenize/nebula`, which would drag `cloudflare:workers` into a Node process
 * (`mesh.md` § dependency direction; the same reason `Profile`'s fanout declares its receiver
 * inline). Only the members actually called need to be listed, and each is named exactly as the
 * criterion names it — the pair is the point, so a rename that broke one would show up here.
 */
interface GalaxyMethods {
  /** Bare `@mesh()` — reachable on upward PASSAGE alone. */
  getCurrentOntology(): unknown;
  /** The one bare `@mesh()` door onto the resource plane; each op behind it checks itself. */
  resources: {
    transaction(ontologyVersion: string, ops: Record<string, unknown>): unknown;
    subscribeCurrentSubscribers(ontologyVersion: string, query: unknown): void;
    orgTree(): { ensureNode(nodeId: string, parentNodeId: string, slug: string, label: string): EnsureNodeResult };
  };
}
interface StarMethods {
  /** The Star's door. Its `_About` is readable by any caller with passage: `about` grants anyone `read`. */
  resources: { read(ontologyVersion: undefined, resourceId: string): { value: unknown } | null };
}

/**
 * The refusal MESSAGE, or `null` if the call succeeded.
 *
 * 🚨 **Returning the message, not a boolean, is the point.** A bare "did it reject?" cannot tell a
 * DOMINION refusal from a BOUNDARY refusal — and that is the exact collapse ADR-015 names and this
 * scenario exists to catch. It has already bitten this file once (an early draft called a Galaxy
 * method Star does not have, and the resulting refusal satisfied the assertion for the wrong
 * reason). Every refusal limb below matches the message it expects.
 */
async function refusal(op: Promise<unknown>): Promise<string | null> {
  try { await op; return null; } catch (e) {
    if (!(e instanceof Error)) return String(e);
    // A transaction's refusal names each op's fate, since its message names none.
    return e.name === 'TransactionRefusedError' ? `${e.name}: ${Object.entries((e as Error & { resources: Record<string, { kind: string }> }).resources).map(([id, r]) => `${id} ${r.kind}`).join(', ')}` : e.message;
  }
}

/** An update of a name on the Galaxy's `_About`, through `client.at` from the version it reads, as a
 *  page writes it. A refusal rejects with the tree's message. */
async function updateGalaxyName(client: Driver['client'], galaxy: string, name: string): Promise<unknown> {
  const at = client.at({ bindingName: 'GALAXY', instanceName: galaxy });
  const current = await at.resources.read('_About', ABOUT_ID);
  assert.ok(current, `the Galaxy ${galaxy} must hold an _About to update`);
  return at.resources.transaction({
    [ABOUT_ID]: { op: 'update', typeName: '_About', ifUnchangedSince: current.meta.validFrom, value: { name } },
  });
}

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl.replace(/\/$/, '');
  const universe = testSlug('pnd');
  const galaxy = `${universe}.app`;
  const star = `${galaxy}.tenant`;
  const sibling = `${galaxy}.other`;

  // A real Star founder: `claim-star` self-signup mints them admin AT the Star, so the server puts
  // exactly that Star in their `authScope` — which is the whole point, and the one thing
  // `provisionAndLogin` cannot give you (it climbs from the universe, so its token is a universe
  // admin's). It also founds the universe + galaxy above as `owner-${email}`, a DIFFERENT identity,
  // which is what makes the founder a genuine tenant rather than the owner.
  const memberEmail = uniqueTestEmail();
  const starAdmin = await provisionStarAdmin({
    baseUrl: origin, scope: star, email: memberEmail, testToken,
  });

  // The owner identity that `provisionStarAdmin` just created above, logged in for real. It exists
  // at the UNIVERSE (that is where `claim-universe` minted it), so this is a universe admin — which
  // is what limb 2 needs: dominion over the galaxy, held from above.
  const ownerSession = await provisionAndLogin({
    baseUrl: origin, scope: universe, email: `owner-${memberEmail}`, testToken,
  });

  // A sibling Star under the same Galaxy — limb 3's target. A tenant Star comes to exist by its own
  // claim, here by a throwaway claimer whose membership is never taken up, so neither driver below
  // has passage into it: the member's scope is its own Star, and only the owner's dominion reaches.
  const claimed = await requestStarClaim({
    baseUrl: origin, universeGalaxyStarId: sibling, email: uniqueTestEmail(),
  });
  assert.notEqual(claimed, null, `claim-star found ${sibling} already claimed`);

  // Both clients are built from tokens the SERVER issued (rung 1) — nothing here constructs a claim.
  const member = await connectDriver(stack, {
    scope: star,
    session: { accessToken: starAdmin.accessToken, sub: starAdmin.sub },
  });
  // The owner on the galaxy's page holds the token that page's refresh mints, whose `aud` is the
  // galaxy: the node a page's host names accepts no token for another host.
  const ownerOnGalaxy = await refreshAccessToken(origin, ownerSession.session, galaxy);
  const owner = await connectDriver(stack, {
    scope: galaxy,
    session: { accessToken: ownerOnGalaxy.accessToken, sub: ownerOnGalaxy.sub },
  });

  try {
    // ── LIMB 1a: upward PASSAGE — the bare `@mesh()` method RETURNS ─────────────────────────────
    // A Star member calling its parent Galaxy. `getCurrentOntology` returns `null` to any caller but
    // the `.dev` Star, which is a RETURN, not a refusal — the distinction this limb is
    // about. Asserting "did not throw" is therefore the correct assertion, and asserting a
    // particular value would make it about the ontology instead of about passage.
    const read = member.client.lmz.callAsync(
      'GALAXY', galaxy, member.client.ctn<GalaxyMethods>().getCurrentOntology(),
    );
    assert.equal(
      await refusal(read), null,
      'a Star member was REFUSED a bare @mesh() read on its own parent Galaxy — upward passage is ' +
      'gone, which collapses ADR-015 clause 3 into a denial',
    );

    // ── LIMB 1b: upward DOMINION — the guarded method on the SAME node REFUSES ──────────────────
    // Same caller, same node, one call apart. That is what makes this pair capable of catching a
    // collapse: a change that granted dominion upward reds here while limb 1a stays green, and a
    // change that refused passage upward reds there while this stays green.
    // The member holds no grant at the Galaxy's `about`, so only dominion would land the update.
    // ⚠️ Match the TREE's message. A bare "rejected" would also be satisfied by a boundary
    // refusal, i.e. by the caller never reaching the Galaxy at all — which would mean limb 1a is
    // broken and this limb is silently agreeing with it.
    const writeRefusal = await refusal(updateGalaxyName(member.client, galaxy, 'pwned'));
    assert.equal(
      writeRefusal ?? '(succeeded)', `TransactionRefusedError: ${ABOUT_ID} permission-denied`,
      'a Star member must be refused an update of the Galaxy\'s _About by the tree, which reads its ' +
      `dominion from its host, not by the passage boundary — upward dominion is nil (ADR-015 clause 2). Got: ${writeRefusal}`,
    );

    // ── LIMB 1c: the resources door ADMITS, and the entry it replaced is ABSENT ─────────────────
    // The same member, the same node. Through the door, a transaction reaches the plane and is told
    // `permission` as a RESOLVED result — a passage refusal would reject — while the per-op entry
    // the door replaced is refused as absent. Each half matches its own message or shape.
    const rid = crypto.randomUUID();
    const post = { [rid]: { op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID, value: { chat: DEFAULT_CHAT_ID, content: 'up' } } };
    const admitted = await member.client.lmz.callAsync('GALAXY', galaxy,
      member.client.ctn<GalaxyMethods>().resources.transaction(CHAT_MESSAGE_ONTOLOGY_VERSION, post));
    assert.deepEqual(admitted, { ok: false, errors: { [rid]: { type: 'permission', requiredTier: 'write', nodeId: MESSAGES_NODE_ID } } },
      'the door must ADMIT a Star member and let the plane tell it `permission` as a resolved result');
    const absent = await refusal(member.client.lmz.callAsync('GALAXY', galaxy,
      (member.client.ctn() as any).transaction(CHAT_MESSAGE_ONTOLOGY_VERSION, post)));
    assert.match(absent ?? '(succeeded)', /No member named 'transaction' exists on this node/,
      `the per-op entry must be ABSENT, not refused for passage. Got: ${absent}`);

    // ── LIMB 1d: the Galaxy's tree and roster are visible with passage alone ───────────────────
    // The owner creates a node first, and the tree half asserts the Galaxy's tree CONTAINS it, so
    // no other host's tree satisfies it. Each half has its own mutation — guard that read with
    // dominion, and exactly that half reds.
    const galaxyNode = crypto.randomUUID();
    await owner.client.lmz.callAsync('GALAXY', galaxy,
      owner.client.ctn<GalaxyMethods>().resources.orgTree().ensureNode(galaxyNode, ROOT_NODE_ID, 'visible', 'Visible'));
    let galaxyTree: Awaited<ReturnType<typeof treeOf>> | undefined;
    const treeRefusal = await refusal(treeOf(member.client, 'GALAXY', galaxy).then((tree) => { galaxyTree = tree; }));
    assert.equal(treeRefusal, null, `a Star member was refused the Galaxy's tree: ${treeRefusal}`);
    assert.equal(galaxyTree?.[galaxyNode]?.value.slug, 'visible', 'the Galaxy\'s tree must hold the owner\'s node');
    // The roster half waits for the initial roster itself, not only an un-refused call: a narrowing
    // in the plane's own idiom would push an Error roster and still return. The member watches no
    // other query, so the one roster push it receives is this watch's. The capture is an own
    // override, flagged the way `@mesh()` flags a function, since an undecorated one is refused as an override.
    let roster: unknown;
    const handleRoster = member.client.handleQuerySubscribersUpdate.bind(member.client);
    const capture = (hash: string, result: unknown) => { roster = result; return handleRoster(hash, result as never); };
    (capture as any)[Symbol.for('lumenize.mesh.callable')] = true;
    (member.client as any).handleQuerySubscribersUpdate = capture;
    const rosterRefusal = await refusal(member.client.lmz.callAsync('GALAXY', galaxy,
      member.client.ctn<GalaxyMethods>().resources.subscribeCurrentSubscribers(CHAT_MESSAGE_ONTOLOGY_VERSION,
        { typeName: 'Message', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': DEFAULT_CHAT_ID } })));
    assert.equal(rosterRefusal, null, `a Star member was refused the Galaxy's roster watch: ${rosterRefusal}`);
    const rosterDeadline = Date.now() + 15_000;
    while (roster === undefined && Date.now() < rosterDeadline) await new Promise((r) => setTimeout(r, 100));
    assert.ok(Array.isArray(roster),
      `the Galaxy's roster watch did not settle with a roster: ${roster instanceof Error ? roster.message : String(roster)}`);

    // ── LIMB 2: the control — the Galaxy's OWN admin may write it ───────────────────────────────
    // Without this, limb 1b stays green against an `_About` nobody can write at all. The owner
    // holds no grant at `about` either, so dominion is what lands it.
    assert.equal(
      await refusal(updateGalaxyName(owner.client, galaxy, 'ok')), null,
      'the Galaxy\'s own admin was refused an update of its _About — limb 1b would then be vacuous',
    );

    // ── LIMB 3: a non-admin reaches its own scope and NOTHING BENEATH it ────────────────────────
    // 🚨 **The principal here is deliberately a GALAXY non-admin, not the Star member above**, and
    // that choice is what makes this limb capable of failing. The Star member is refused at the
    // sibling under BOTH the old rule and the new one (neither its `aud` nor its scope covers a
    // sibling), so asserting on it would be green either way — a test that cannot fail.
    //
    // A galaxy-tier NON-admin is the one shape that could descend: their `authScope` is `{u}.{g}`,
    // and the Star IS beneath it. Two boundaries stop them, asserted in turn: the refresh mints a
    // plain membership a token on its own host only, so the Star's host gets nothing; and the token
    // the galaxy's page does get is refused at the Star, because the Star is beneath them and they
    // hold no dominion.
    const outsiderEmail = uniqueTestEmail();
    const waiter = waitForEmail({ testToken, instance: galaxy, to: outsiderEmail, timeout: 60_000 });
    let inviteLink: string;
    try {
      // The ONE production surface — the owner's connected client (there is no HTTP route).
      const summary = await owner.client.invite(galaxy, [{ email: outsiderEmail }]);
      assert.equal(summary.errors.length, 0, `invite into ${galaxy} failed: ${JSON.stringify(summary.errors)}`);
      const html = (await waiter.emailPromise).html ?? '';
      const href = /href="([^"]*\/auth\/magic-link\?token=[^"]*)"/.exec(html)?.[1];
      assert.ok(href, `invite email carried no magic link (starts: ${html.slice(0, 60)})`);
      inviteLink = href.replace(/&amp;/g, '&');
    } finally {
      waiter.cleanup();   // a leaked waiter's WebSocket hangs the process AFTER the verdict prints
    }
    // The invite's page is its consent screen: its Accept signs in and takes the membership up,
    // which is what a real invitee does.
    const { refreshToken } = await acceptInviteAndLogin({
      baseUrl: origin, inviteLink, scope: galaxy,
    });

    // The Star's host gets no token: the refresh's own refusal, matched by its message.
    const onStar = await refreshFromPage(origin, star, refreshCookie(galaxy, refreshToken));
    assert.equal(onStar.status, 401, "a galaxy non-admin's cookie must mint nothing on a Star's host beneath it");
    assert.match(await onStar.text(), /No refresh cookie covers this host/,
      'the refusal must be the refresh\'s own, not an unrelated failure');
    // Positive control: the same cookie mints on the galaxy's own host — which is also the token
    // whose call into the Star the passage half below refuses.
    const onGalaxy = await refreshAccessToken(origin, { refreshToken, authScope: galaxy }, galaxy);

    const outsider = await connectDriver(stack, {
      scope: galaxy,
      session: { accessToken: onGalaxy.accessToken, sub: onGalaxy.sub },
    });
    try {
      // ⚠️ **The positive control comes FIRST, and it is not optional.** A read of the Star's
      // `_About` asks passage alone; the Star's OWN member must be able to make it, or the refusal
      // below would prove only that the read is unreachable — which is how this limb was first
      // written (against a Galaxy method Star does not have) and why it could not fail.
      const ownRead = member.client.lmz.callAsync(
        'STAR', star, member.client.ctn<StarMethods>().resources.read(undefined, ABOUT_ID),
      );
      assert.equal(
        await refusal(ownRead), null,
        'the Star\'s own member could not read its _About — the refusal below would then be vacuous',
      );

      const descend = outsider.client.lmz.callAsync(
        'STAR', star, outsider.client.ctn<StarMethods>().resources.read(undefined, ABOUT_ID),
      );
      // ⚠️ Match the PASSAGE message. This limb is about never reaching the node at all; a
      // dominion refusal here would mean the caller DID get in and was stopped by a method guard,
      // which is a different (and weaker) property than the one being asserted.
      const descendRefusal = await refusal(descend);
      assert.match(
        descendRefusal ?? '(succeeded)', /No passage from/,
        'a GALAXY-tier non-admin must be refused at the PASSAGE boundary of a tenant Star beneath ' +
        `it — downward passage without dominion is impossible by construction. Got: ${descendRefusal}`,
      );
    } finally {
      outsider.dispose();
    }
  } finally {
    member.dispose();
    owner.dispose();
  }

  console.error(
    '[passage-not-dominion] upward read returned, upward write refused, the door admitted and the ' +
    'entry was absent, the tree and roster landed, owner write succeeded, galaxy non-admin refused ' +
    'at the Star beneath it',
  );
}
