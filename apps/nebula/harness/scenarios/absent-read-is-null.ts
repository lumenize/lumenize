/**
 * **A page's read of an id nothing holds reads `undefined` until the host answers, and `null`
 * once it says nothing holds the id — on a running Galaxy, with real people.**
 *
 * Jennifer owns the app, and her page is the client a generated app builds, with its store. Each
 * id is a `Chat`, which starts no turn, under the chat's `messages` node. Each limb reads inside a
 * reactive scope, as a component's render does, and records every value the entry takes.
 *
 *  1. **An id nobody created reads `undefined` at once, then `null`.** *Reds if the store makes up
 *     an entry for the id, or if nothing writes the host's `null` into it.*
 *  2. **A create from Jennifer's other tab replaces the `null`.** The host kept the subscription's
 *     row, so the create is pushed. *Reds if a subscribe to an absent id keeps no row.*
 *  3. **A create the page paints in the same tick as its read keeps its paint and commits.** The
 *     host answers the read `null` while the create travels, and the store never shows it.
 *     *Reds if the host's `null` overwrites a write of this page's still in flight.*
 *  4. **A profile read reads `undefined` until its answer arrives.** *Reds if the store makes up an
 *     entry for the profile.*
 *  5. **A `computed` that switches to an id nobody created subscribes it**, so the host's `null` and
 *     a later create reach it. An effect's re-run runs the computed outside any scope, as a
 *     component's render does. *Reds if a read with no scope ignores the subscriber running it.*
 *
 * `needsContainer = false`: the chat's types arrive with the Galaxy. The in-lane twins are in
 * `apps/nebula/test/frontend/factory-v3-additions.test.ts`, `conflict-outcome.test.ts`, and
 * `test/test-apps/baseline/star-subscribe.test.ts` and `star-fanout.test.ts`.
 */
import assert from 'node:assert/strict';
import { computed, effect, effectScope, ref } from '@vue/reactivity';
import { createNebulaClient } from '@lumenize/resources/frontend';
import { CHAT_MESSAGE_ONTOLOGY_VERSION, MESSAGES_NODE_ID } from '@lumenize/nebula/client';
import type { DevStack } from '../lib/harness';
import { readDevVar, scopeUrlOf } from '../lib/harness';
import { chatCast } from '../lib/chat-cast';
import { scenarioApp } from '../lib/kept-apps';

export const needsContainer = false;
/** Its subject is one Galaxy's chat, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;

/** The app, set when the run takes it: a leased kept app deployed, a fresh `test-` app locally. */
let SCOPE: string;

async function until(ms: number, holds: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + ms;
  while (!holds()) {
    assert.ok(Date.now() < deadline, `timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** An entry as a word: `undefined`, `null`, its title, or its JSON when it has none. */
function shown(entry: unknown): string {
  if (entry === undefined) return 'undefined';
  if (entry === null) return 'null';
  return (entry as { value?: { title?: string } }).value?.title ?? JSON.stringify(entry);
}

/** The values an entry took, with a value written twice in a row counted once. */
const changes = (seen: readonly string[]) => seen.filter((v, i) => i === 0 || v !== seen[i - 1]);

export async function run(stack: DevStack): Promise<void> {
  const app = await scenarioApp(stack, 'absent', readDevVar('TEST_TOKEN'));
  SCOPE = app.galaxy;
  const cast = await chatCast(stack, SCOPE, readDevVar('TEST_TOKEN'), app.ownerEmail);
  const { jennifer, austen } = cast;
  const closers: Array<() => void> = [() => cast.dispose()];
  try {
    const ctx = jennifer.browser.context(scopeUrlOf(stack, SCOPE));
    const page = createNebulaClient({
      baseUrl: scopeUrlOf(stack, SCOPE), platformOrigin: stack.baseUrl, ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
      fetch: ctx.fetch, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
      onShouldRefreshUI: () => {},
    });
    closers.push(() => page.client[Symbol.dispose]());
    await page.ready;
    // Every answer a subscribe of the page's brings back, recorded before the page applies it.
    const answers: Array<{ resourceId: string; result: unknown }> = [];
    const apply = page.client.applyResourceUpdate.bind(page.client);
    page.client.applyResourceUpdate = (resourceType, resourceId, result, from) => {
      answers.push({ resourceId, result });
      apply(resourceType, resourceId, result, from);
    };
    const chats = () => (page.store.resources as Record<string, Record<string, unknown>>).Chat;
    /** Read the entry in a component-like scope, recording each value it takes. */
    const watch = (id: string): string[] => {
      const seen: string[] = [];
      const scope = effectScope();
      closers.push(() => scope.stop());
      scope.run(() => { effect(() => { seen.push(shown(chats()[id])); }); });
      return seen;
    };

    // ── LIMB 1: an id nobody created reads undefined, then null ─────────────────────────────
    const absent = crypto.randomUUID();
    const absentSeen = watch(absent);
    assert.deepEqual(absentSeen, ['undefined'], 'the entry must read undefined before the host answers');
    await until(10_000, () => chats()[absent] === null, 'the host\'s answer to make the entry null');
    assert.deepEqual(changes(absentSeen), ['undefined', 'null'], 'the entry must go from undefined to null and nothing else');
    console.error('  ✓ limb 1 — an id nobody created read undefined at once, then null');

    // ── LIMB 2: a create from another tab replaces the null ─────────────────────────────────
    const made = await jennifer.client.resources.transaction({
      [absent]: { op: 'create', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title: 'made elsewhere' } },
    } as never);
    assert.equal(made.kind, 'committed', `the create did not commit: ${JSON.stringify(made)}`);
    await until(10_000, () => shown(chats()[absent]) === 'made elsewhere', 'the create to reach the page');
    assert.deepEqual(changes(absentSeen), ['undefined', 'null', 'made elsewhere'], 'the create must replace the null');
    console.error('  ✓ limb 2 — a create from Jennifer\'s other tab replaced the null');

    // ── LIMB 3: a create painted in the same tick as the read keeps its paint ───────────────
    const painted = crypto.randomUUID();
    const paintedSeen = watch(painted);
    const committed = page.client.resources.transaction({
      [painted]: { op: 'create', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title: 'painted here' } },
    } as never);
    assert.equal(shown(chats()[painted]), 'painted here', 'the create must paint at once');
    const outcome = await committed;
    assert.equal(outcome.kind, 'committed', `the painted create did not commit: ${JSON.stringify(outcome)}`);
    await until(10_000, () => answers.some((a) => a.resourceId === painted), 'the read\'s answer');
    // The read reached the host before the create, so the host answered it null while the create
    // travelled. Without this the limb would not test what it names.
    assert.deepEqual(answers.filter((a) => a.resourceId === painted).map((a) => a.result), [null],
      'the host must have answered the read null while the create was in flight');
    assert.deepEqual(changes(paintedSeen), ['undefined', 'painted here'], 'the host\'s null must never show over the paint');
    console.error('  ✓ limb 3 — a create painted in the same tick as its read kept its paint and committed');

    // ── LIMB 4: a profile read is undefined until its answer ────────────────────────────────
    const profileId = austen.client.claims.profileId;
    assert.ok(profileId, 'Austen\'s session carries a profileId claim');
    const profiles = () => (page.store.lmz.profiles as Record<string, unknown>);
    let first: unknown = 'not read';
    const scope = effectScope();
    closers.push(() => scope.stop());
    scope.run(() => { first = profiles()[profileId]; });
    assert.equal(first, undefined, 'a profile must read undefined before its answer');
    await until(10_000, () => profiles()[profileId] != null, 'Austen\'s profile to arrive');
    console.error('  ✓ limb 4 — a profile read undefined until its answer arrived');

    // ── LIMB 5: a computed that switches to an id nobody created subscribes it ──────────────
    const selected = ref(painted);
    const switchedTo = crypto.randomUUID();
    const switchedSeen: string[] = [];
    const switchScope = effectScope();
    closers.push(() => switchScope.stop());
    switchScope.run(() => {
      const current = computed(() => chats()[selected.value]);
      effect(() => { switchedSeen.push(shown(current.value)); });
    });
    // The effect re-runs at once, and runs the computed again outside any scope.
    selected.value = switchedTo;
    await until(10_000, () => chats()[switchedTo] === null, 'the host\'s answer for the id the computed switched to');
    const later = await jennifer.client.resources.transaction({
      [switchedTo]: { op: 'create', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title: 'made after the switch' } },
    } as never);
    assert.equal(later.kind, 'committed', `the create did not commit: ${JSON.stringify(later)}`);
    await until(10_000, () => shown(chats()[switchedTo]) === 'made after the switch', 'the create to reach the switched computed');
    assert.deepEqual(changes(switchedSeen), ['painted here', 'undefined', 'null', 'made after the switch'],
      'the computed must show the painted row, then the new id undefined, null, then its create');
    console.error('  ✓ limb 5 — a computed that switched to an id nobody created subscribed it, and heard its create');
  } finally {
    for (const close of closers.reverse()) { try { close(); } catch { /* already closed */ } }
  }
}
