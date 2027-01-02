/**
 * **A grant in an orgTree names the person who holds it — on a running Galaxy, with real people.**
 *
 * A grant is keyed by a `sub`, which names one membership, and a page turns it into a name through
 * the `profileId` the grant carries beside its permission. No page sends that id: the plane takes
 * it from where the `sub` came from (ADR-013). Jennifer owns the run's shared app, and Austen is a
 * new address she invites.
 *
 *  1. **An invite's grant holds the id in Austen's own claims**, which the Registry's answer
 *     brought. *Reds if that answer leaves the id out.*
 *  2. **A starting grant Austen gives herself, on an orgTree node she makes, holds it too.** *Reds
 *     if `ensureNode` stores its starting grants without looking.* That her own claims are read is
 *     the baseline lane's to show, since here her invite's grant holds the id already.
 *  3. **A grant Jennifer makes later holds it, once Austen's page is closed**, from the grants
 *     Austen already holds in the tree. The limb first waits for the line that says her tab's rows
 *     were removed, since an open page would have the grant labelled for her. Jennifer's page then
 *     shows the grant as "Austen". *Reds if the plane does not look through the tree's other grants,
 *     or if it takes the id from the caller's claims for every grant.*
 *  4. **A grant made before the Galaxy had met its person is labelled when they arrive.** Jennifer
 *     makes Sam a member with no grant, which the Galaxy hears nothing of, then grants him `read`. The
 *     grant holds no id, and her page shows nobody's name. Sam accepts and opens a page, and hers
 *     shows "Sam" with nothing done on it. *Reds if the plane does not write a caller's own
 *     `profileId` beside their grants as their page connects.*
 *
 * It runs on a Galaxy, which always has its chat's ontology, since a Star with no build refuses an
 * invite. `needsContainer = false`.
 */
import assert from 'node:assert/strict';
import { effect, effectScope } from '@vue/reactivity';
import { createNebulaClient } from '@lumenize/resources/frontend';
import type { NodeInviteAck } from '@lumenize/resources';
import { ROOT_NODE_ID, type OrgNodes } from '@lumenize/resources/client';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula/client';
import type { AuthFacade } from '@lumenize/mesh/auth/facade';
import type { Galaxy } from '@lumenize/nebula';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf, treeOf } from '../lib/harness';
import { joinByEmail } from '../lib/join-by-email';
import { limbs } from '../lib/limbs';
import { sharedApp } from '../lib/shared-app';
import { clientIdIn, waitForDebugLines, type DebugLine } from '../lib/stdio';
import { testSlug } from '../lib/test-scopes';
import { until } from '../lib/until';

/** Auth and the orgTree, never a build, so the boot skips Docker. */
export const needsContainer = false;
export const bootVars = { DEBUG: 'nebula.Resources.reap' };

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const { galaxy, ownerEmail } = await sharedApp(stack, testToken);
  const { limb, finish } = limbs();
  const closers: Array<() => void> = [];
  try {
    const jennifer = await connectDriver(stack, { scope: galaxy, email: ownerEmail });
    closers.push(() => jennifer.dispose());
    const treeNow = (): Promise<OrgNodes> => treeOf(jennifer.client, 'GALAXY', galaxy);
    const grantAt = async (nodeId: string, sub: string) => (await treeNow())[nodeId]?.value.grants[sub];

    // The shared app's tree outlives a run on a deployed target, so each slug is this run's own.
    const [family, second, own] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    await jennifer.client.orgTree.ensureNode(family, ROOT_NODE_ID, testSlug('family'), 'Family');

    // Austen, as production brings her in: the invite, its mail, and its page's Accept.
    const session = await joinByEmail(stack, testToken, galaxy, 'Austen', async (email) => {
      const ack = await jennifer.client.lmz.callAsync('GALAXY', galaxy,
        jennifer.client.ctn<Galaxy>().resources.invite(CHAT_MESSAGE_ONTOLOGY_VERSION,
          [{ email, grants: [{ nodeId: family, permission: 'admin' }] }])) as NodeInviteAck;
      assert.deepEqual(ack, { accepted: 1, errors: [] }, `invite ack: ${JSON.stringify(ack)}`);
    });
    // Her tab holds the tree, as every page does, so the Galaxy keeps a row for it.
    const austen = await connectDriver(stack, { scope: galaxy, session, onTree: () => {} });
    closers.push(() => austen.dispose());
    const { sub: austenSub, profileId: austensId } = austen.client.claims;
    assert.ok(austensId, 'Austen\'s session carries a profileId claim');
    assert.notEqual(austensId, jennifer.client.claims.profileId, 'the two must be different people, or no limb can tell whose id a grant holds');

    /** What a page of Jennifer's shows for the grant `sub` holds, read as a component's render does,
     *  from the grant to the name. The page holds the tree by the time this resolves. */
    const nameOnJennifersPage = async (nodeId: string, sub: string): Promise<() => string | undefined> => {
      const ctx = jennifer.browser.context(scopeUrlOf(stack, galaxy));
      const page = createNebulaClient({
        baseUrl: scopeUrlOf(stack, galaxy), platformOrigin: stack.baseUrl, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
        fetch: ctx.fetch, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
        onShouldRefreshUI: () => {},
      });
      closers.push(() => page.client[Symbol.dispose]());
      await page.ready;
      let shown: string | undefined;
      let granted = false;
      const scope = effectScope();
      closers.push(() => scope.stop());
      scope.run(() => {
        effect(() => {
          const grant = (page.store.resources._OrgNode as unknown as OrgNodes | undefined)?.[nodeId]?.value.grants[sub];
          const profiles = page.store.lmz.profiles as Record<string, { value?: { nickname?: string } } | null | undefined>;
          granted = grant !== undefined;
          shown = grant?.profileId === undefined ? undefined : profiles[grant.profileId]?.value?.nickname;
        });
      });
      await until(() => granted, (held) => held, 'the grant on Jennifer\'s page');
      return () => shown;
    };

    await limb('limb 1 — an invite\'s grant holds the profileId in Austen\'s own claims', async () => {
      const grant = await until(() => grantAt(family, austenSub), (held) => held !== undefined, 'the invite\'s grant');
      assert.deepEqual(grant, { permission: 'admin', profileId: austensId }, 'the invited grant');
    });

    await limb('limb 2 — a starting grant Austen gives herself holds it too', async () => {
      const made = await austen.client.orgTree.ensureNode(own, family, testSlug('austen'), 'Austen\'s own', [{ sub: austenSub, permission: 'admin' }]);
      assert.equal(made.created, true, 'Austen must be able to make an orgTree node beneath the one she administers');
      assert.deepEqual(await grantAt(own, austenSub), { permission: 'admin', profileId: austensId }, 'the grant Austen gave herself');
    });

    await limb('limb 3 — a later grant holds it with Austen\'s page closed, and Jennifer\'s page shows her name', async () => {
      const austensTab = austen.client.lmz.instanceName;
      const itsRowsWent = (line: DebugLine) => line.message === 'rows removed' && clientIdIn(line.data) === austensTab;
      austen.dispose();
      // Sent to every tab that holds the tree, Austen's closed one included, whose rows then go.
      await jennifer.client.orgTree.ensureNode(second, ROOT_NODE_ID, testSlug('second'), 'Second');
      const lines = await waitForDebugLines(stack, (all) => all.some(itsRowsWent),
        'the Galaxy removing the rows of Austen\'s closed tab');
      const removed = lines.find(itsRowsWent)!;
      assert.ok(removed.data.rows > 0, `Austen's tab must have held a row until then: ${JSON.stringify(removed.data)}`);
      await jennifer.client.orgTree.setPermission(second, austenSub, 'read');
      assert.deepEqual(await grantAt(second, austenSub), { permission: 'read', profileId: austensId }, 'the grant Jennifer made later');

      const shown = await nameOnJennifersPage(second, austenSub);
      await until(shown, (name) => name !== undefined, 'the grant to show a name on Jennifer\'s page');
      assert.equal(shown(), 'Austen', 'the name the page shows for the grant');
    });

    await limb('limb 4 — a grant made before the Galaxy met Sam is labelled when he arrives, and Jennifer\'s page shows his name', async () => {
      let samSub = '';
      let shown: () => string | undefined = () => undefined;
      const samsSession = await joinByEmail(stack, testToken, galaxy, 'Sam', async (email) => {
        const invited = await jennifer.client.lmz.callAsync('AUTH_FACADE', undefined,
          jennifer.client.ctn<AuthFacade>().invite(galaxy, [{ email }]));
        samSub = invited.results[0]!.sub;
        await jennifer.client.orgTree.setPermission(second, samSub, 'read');
        assert.deepEqual(await grantAt(second, samSub), { permission: 'read' }, 'the grant, before the Galaxy has met Sam');
        shown = await nameOnJennifersPage(second, samSub);
      });
      assert.equal(shown(), undefined, 'the name on Jennifer\'s page before Sam has opened one');
      const sam = await connectDriver(stack, { scope: galaxy, session: samsSession, onTree: () => {} });
      closers.push(() => sam.dispose());
      assert.equal(sam.client.claims.sub, samSub, 'the session is of the membership the invite made');
      await until(shown, (name) => name !== undefined, 'the grant to show a name on Jennifer\'s page');
      assert.equal(shown(), 'Sam', 'the name the page shows for the grant');
      assert.deepEqual(await grantAt(second, samSub), { permission: 'read', profileId: sam.client.claims.profileId }, 'the grant once Sam has arrived');
    });

    // The shared app is the run's, and a deployed target keeps it, so this run's nodes go.
    for (const nodeId of [own, second, family]) await jennifer.client.orgTree.deleteNode(nodeId).catch(() => { /* a failed limb made none */ });
    finish();
  } finally {
    for (const close of closers.reverse()) { try { close(); } catch { /* already closed */ } }
  }
}
