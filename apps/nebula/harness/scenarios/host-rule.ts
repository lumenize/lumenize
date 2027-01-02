/**
 * **A token acts from the host it was minted for: dominion runs down from that host, passage up
 * from it, and the membership behind it decides neither.**
 *
 * The cast: **O** owns the account `{u}` and its app `{u}.crm`, with two tenant Stars, `t1` and `t2`.
 * O's one universe cookie mints on every page beneath `{u}`, so every token below is O's, from a
 * real login, and only its `aud` differs.
 *
 * Limbs, each isolated (`live.md` — per limb):
 *
 *  1. **From a tenant's page, dominion stops at the tenant.** O's token from `t1` is refused a
 *     relabel of the sibling `t2`'s `about` node by passage, its message naming `t1`, and an update of
 *     the galaxy's and the universe's `_About` by the tree, which holds no grant for O at `about`
 *     and reads dominion from the host. *Reds if the checks read `authScope` again — all three
 *     pass.*
 *  2. **From the universe's page, the same membership lands all three.** The positive control.
 *  3. **The facade refuses below the target's parent.** From the `.dev` Star's page, O's deletion of
 *     the galaxy and creation of a second app are refused with the facade's own messages, naming
 *     the `.dev` Star. *Reds if the facade's pre-check is skipped — the Registry's message arrives
 *     instead — or reads `authScope` — the calls succeed.*
 *  4. **A tenant page cannot invite into the galaxy above it.** The refusal names the tenant's
 *     scope. *Reds if the facade's eligibility reads `authScope`.*
 *
 * `needsContainer = false` — auth, the facade and the tier Durable Objects only.
 */
import assert from 'node:assert/strict';
import { ABOUT_ID, ABOUT_NODE_ID } from '@lumenize/resources/client';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar } from '../lib/harness';
import { testSlug } from '../lib/test-scopes';
import { provisionAndLogin, foundTenantStar, refreshAccessToken } from '../../test/lib/email-login';

export const needsContainer = false;

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl;
  const universe = testSlug('hr');
  const galaxy = `${universe}.crm`;
  const [t1, t2, dev] = [`${galaxy}.t1`, `${galaxy}.t2`, `${galaxy}.dev`];

  const owner = await provisionAndLogin({ baseUrl: origin, scope: galaxy, testToken });
  for (const star of [t1, t2]) {
    assert.ok(await foundTenantStar({ baseUrl: origin, star, testToken }), `${star} could not be founded`);
  }
  /** O's driver on `page`'s host, from O's one universe cookie. */
  const on = async (page: string) => connectDriver(stack, { scope: page, session: await refreshAccessToken(origin, owner.session, page) });
  /** A refusal of a transaction names each op's fate, since its message names none; anything else is its message. */
  const outcome = async (p: Promise<unknown>) => {
    try { await p; return '(admitted)'; } catch (e) {
      if (!(e instanceof Error)) return String(e);
      return e.name === 'TransactionRefusedError' ? `${e.name}: ${Object.entries((e as Error & { resources: Record<string, { kind: string }> }).resources).map(([id, r]) => `${id} ${r.kind}`).join(', ')}` : e.message;
    }
  };
  const authScope = owner.session.authScope;
  assert.equal(authScope, universe, "fixture guard: O's cookie is the universe membership");
  /** A relabel of a Star's `about` node: its dominion probe, which needs `write` there and no ontology. */
  const relabel = (c: Driver['client'], star: string) =>
    c.at({ bindingName: 'STAR', instanceName: star }).orgTree.relabelNode(ABOUT_NODE_ID, 'host-rule');
  /** An update of a name on the `_About` at a galaxy or the universe, through `client.at` from the
   *  version it reads, as a page writes it: their dominion probe. */
  const updateName = async (c: Driver['client'], bindingName: 'GALAXY' | 'UNIVERSE', node: string) => {
    const at = c.at({ bindingName, instanceName: node });
    const current = await at.resources.read('_About', ABOUT_ID);
    assert.ok(current, `${node} must hold an _About to update`);
    return at.resources.transaction({
      [ABOUT_ID]: { op: 'update', typeName: '_About', ifUnchangedSince: current.meta.validFrom, value: { name: 'host-rule' } },
    });
  };
  const treeRefusal = `TransactionRefusedError: ${ABOUT_ID} permission-denied`;

  // ── LIMB 1: from a tenant's page, dominion stops at the tenant ─────────────────────────────
  const fromT1 = await on(t1);
  try {
    const c = fromT1.client;
    assert.equal(await outcome(relabel(c, t2)),
      `No passage from "${t1}" into "${t2}"`, 'a tenant page must have no passage into its sibling');
    assert.equal(await outcome(updateName(c, 'GALAXY', galaxy)), treeRefusal, 'a tenant page must hold no dominion over the galaxy');
    assert.equal(await outcome(updateName(c, 'UNIVERSE', universe)), treeRefusal, 'a tenant page must hold no dominion over the universe');
    console.error("  ✓ limb 1 — from t1's page, t2 was refused by passage and the galaxy's and universe's _About by the tree");

    // ── LIMB 4: a tenant page cannot invite into the galaxy above it ─────────────────────────
    assert.equal(await outcome(c.invite(galaxy, [{ email: `invitee-${universe}@lumenize-test.dev` }])),
      `Inviting into "${galaxy}" needs dominion over it, and the calling host's scope is "${t1}"`,
      "a tenant page's invite into the galaxy must be refused naming the tenant");
    console.error("  ✓ limb 4 — t1's page could not invite into the galaxy, by a message naming t1");
  } finally {
    fromT1.dispose();
  }

  // ── LIMB 2: from the universe's page, the same membership holds all three ─────────────────
  const fromU = await on(universe);
  try {
    const c = fromU.client;
    assert.equal(await outcome(relabel(c, t2)), '(admitted)');
    assert.equal(await outcome(updateName(c, 'GALAXY', galaxy)), '(admitted)');
    assert.equal(await outcome(updateName(c, 'UNIVERSE', universe)), '(admitted)');
    console.error("  ✓ limb 2 — the same membership from the universe's page landed all three");
  } finally {
    fromU.dispose();
  }

  // ── LIMB 3: the facade refuses below the target's parent ──────────────────────────────────
  const fromDev = await on(dev);
  try {
    const c = fromDev.client;
    assert.equal(await outcome(c.scopes.delete(galaxy)),
      `Deleting "${galaxy}" needs dominion over it, and the calling host's scope is "${dev}"`,
      "the .dev page's deletion of its galaxy must be refused by the facade");
    assert.equal(await outcome(c.scopes.createGalaxy(universe, 'x')),
      `Creating an app in "${universe}" needs dominion over it, and the calling host's scope is "${dev}"`,
      "the .dev page's creation of an app must be refused by the facade");
    console.error("  ✓ limb 3 — from the .dev page, the facade refused the galaxy's deletion and a new app");
  } finally {
    fromDev.dispose();
  }
}
