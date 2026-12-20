/**
 * **What an app's page reads from the store is a value it tests, and what it cannot show reaches
 * the person anyway**, driven through a real Galaxy's build: each limb writes an `App.vue` through
 * the Galaxy's source entry and calls `buildNow`, as `dev-star-follows-the-build` does, so no model
 * turn makes it flaky.
 *
 * The owner signs up through the rendered form, so a limb that opens the `.dev` Star's page opens
 * it in the owner's browser. The page's `main.ts` and `style.css` are the seed's, so every landed
 * build carries `@lumenize/ui` as a generated app gets it.
 *
 * Its last limbs read the page's `Content-Security-Policy` at work on a built app: nothing the app
 * loads is refused, and a stylesheet from a host the policy does not name is an entry in the
 * page's log, whether a script adds it or `index.html` links it.
 *
 * Each limb runs whether or not an earlier one failed, and the scenario fails at the end naming
 * every limb that did. Each limb names the change that reds it.
 *
 * `needsContainer = true`: every build runs in the build container.
 */
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import type { Galaxy } from '@lumenize/nebula';
import { problemsOf } from '../../src/build-report';
import type { BuildReport } from '../../src/build-report';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf, waitForHost } from '../lib/harness';
import { scenarioApp } from '../lib/kept-apps';
import { launchChromium, bootStudioVite, instrumentedPage, openAppInBrowser } from '../lib/browser';
import { refreshAccessToken } from '../../test/lib/email-login';
import { askFrame } from '../lib/ask-frame';
import { ROOT_NODE_ID } from '@lumenize/resources/client';

export const needsContainer = true;
// It claims its own app on a deployed target too, since it makes a persona, a Registry member
// no lease's reset removes.

/**
 * What this scenario's apps throw and show on purpose, which the page check `drive.ts` runs at the
 * end would otherwise fail it on: fifty rows that throw, rendered twice; an App.vue that throws in
 * its own template; and the toast each limb is there to see.
 */
export const expectedPageErrors = [/^\[lumenize\] uncaught Error: row \d+ broke/, /^\[lumenize\] uncaught Error: the app broke/];
export const expectedToasts = [/^Something on this page broke\.$/, /^You do not have permission to make this change\.$/];

/** A container cold start and the build job fit well inside this; a hang reds the scenario. */
const BUILD_CALL_TIMEOUT_MS = 240_000;

/** The app's data model: one type, so the store's entries are typed by it. */
const ONTOLOGY = `/** @title Note */
export interface Note {
  /** @title Text */
  text: string;
}
`;

/** An `App.vue` reading `.error` on a \`Note\` entry, in \`<script setup>\` or in the template. */
const appReadingError = (where: 'script' | 'template') => `<script setup lang="ts">
import { store } from './nebula';
const entry = store.resources.Note['00000000-0000-4000-8000-000000000000'];
${where === 'script' ? 'const refused = entry.error;\n' : ''}</script>

<template>
  <main class="p-8">{{ ${where === 'script' ? 'refused' : 'entry.error'} }}</main>
</template>
`;

/** An `App.vue` showing a `Modal` while the URL names a deal, which `close` takes out of the URL. */
const APP_MODAL = `<script setup lang="ts">
import { ref } from 'vue';
import { Modal } from '@lumenize/ui';
const dealId = ref(new URLSearchParams(location.search).get('deal'));
function closeDeal() {
  const url = new URL(location.href);
  url.searchParams.delete('deal');
  history.pushState(null, '', url);
  dealId.value = null;
}
</script>

<template>
  <main class="p-8" data-testid="app-ready">
    <Modal v-if="dealId" @close="closeDeal">
      <div class="modal-box">Deal {{ dealId }} <span class="stat-figure">42</span></div>
    </Modal>
  </main>
</template>
`;

/** A row that throws as it renders, every time. */
const ROW_THROWS = `<script setup lang="ts">
import { toRef } from 'vue';
const props = defineProps<{ n: number }>();
const n = toRef(props, 'n');
function cell(): string {
  throw new Error(\`row \${n.value} broke\`);
}
</script>

<template>
  <li>{{ cell() }}</li>
</template>
`;

/** 50 rows, each a \`Row\` that throws. A press changes the store, and every row renders again. */
const APP_ROWS = `<script setup lang="ts">
import Row from './components/Row.vue';
import { store } from './nebula';
const rows = Array.from({ length: 50 }, (_, i) => i);
</script>

<template>
  <main class="p-8" data-testid="app-ready">
    <button class="btn" data-testid="again" @click="store.app.round = (store.app.round ?? 0) + 1">Again</button>
    <ul>
      <Row v-for="n in rows" :key="\`\${n}-\${store.app.round ?? 0}\`" :n="n" />
    </ul>
  </main>
</template>
`;

/** An \`App.vue\` whose own template throws. */
const APP_THROWS = `<script setup lang="ts">
function heading(): string {
  throw new Error('the app broke');
}
</script>

<template>
  <main class="p-8">{{ heading() }}</main>
</template>
`;

/** An app that throws nothing and shows one padded line, for the limbs that read its policy. */
const APP_PLAIN = `<template>
  <main class="p-8" data-testid="plain">A plain page.</main>
</template>
`;

/**
 * Three toasts, the second leaving on its own after a few seconds, behind two equal toasts that
 * leave sooner. The store keeps values, so a removal past two equal toasts keeps one object and
 * drops the other.
 */
const APP_THREE_TOASTS = `<script setup lang="ts">
import { onMounted } from 'vue';
import { store } from './nebula';
onMounted(() => {
  store.lmz.toasts.push({ message: 'Twin', color: 'info', timeoutMs: 6000 });
  store.lmz.toasts.push({ message: 'Twin', color: 'info', timeoutMs: 6000 });
  store.lmz.toasts.push({ message: 'First', color: 'info' });
  store.lmz.toasts.push({ message: 'Second', color: 'warning', timeoutMs: 9000 });
  store.lmz.toasts.push({ message: 'Third', color: 'success' });
});
</script>

<template>
  <main class="p-8" data-testid="app-ready">Three toasts</main>
</template>
`;

/**
 * A Note on a node of its own, its text bound by `v-model`, and its area colored by `writeError`.
 * The owner's page seeds the node and the Note and invites Sally read-only; later it grants her
 * `write`. Any page can make an awaited `transaction()` of the Note.
 */
const appNoteField = (node: string, note: string) => `<script setup lang="ts">
import { ref } from 'vue';
import { client, store } from './nebula';
const NODE = '${node}';
const NOTE = '${note}';
const said = ref('');
const failed = (e: unknown) => { said.value = \`\${(e as Error).name}: \${(e as Error).message}\`; };
async function seed() {
  try {
    await client.orgTree.ensureNode(NODE, '${ROOT_NODE_ID}', 'notes', 'Notes');
    await client.resources.transaction({ [NOTE]: { op: 'create', typeName: 'Note', nodeId: NODE, value: { text: 'first' } } });
    const ack = await client.resources.invite([{ email: await client.personaAddress('sally'), grants: [{ nodeId: NODE, permission: 'read' }] }]);
    said.value = ack.errors.length === 0 ? 'seeded' : JSON.stringify(ack.errors);
  } catch (e) { failed(e); }
}
async function grant() {
  try {
    const grants: Record<string, string> = (await client.orgTree.getState())[NODE]?.value?.grants ?? {};
    const sally = Object.keys(grants).find((sub) => grants[sub] === 'read');
    if (!sally) throw new Error('no read grant at the node');
    await client.orgTree.setPermission(NODE, sally, 'write');
    said.value = 'granted';
  } catch (e) { failed(e); }
}
async function awaited() {
  try {
    const validFrom = store.resources.Note[NOTE]?.meta?.validFrom ?? '';
    await client.resources.transaction({ [NOTE]: { op: 'update', typeName: 'Note', ifUnchangedSince: validFrom, value: { text: 'awaited' } } });
    said.value = 'committed';
  } catch (e) { said.value = (e as Error).name; }
}
</script>

<template>
  <main class="p-8" data-testid="app-ready">
    <div v-if="store.resources.Note[NOTE]?.value" data-testid="area" :class="store.resources.Note[NOTE]?.writeError ? 'bg-error' : 'bg-base-100'">
      <input data-testid="field" class="input" v-model="store.resources.Note[NOTE].value.text" />
    </div>
    <button class="btn" data-testid="seed" @click="seed">Seed</button>
    <button class="btn" data-testid="grant" @click="grant">Grant</button>
    <button class="btn" data-testid="awaited" @click="awaited">Awaited</button>
    <span data-testid="said">{{ said }}</span>
  </main>
</template>
`;

/**
 * An \`App.vue\` reading Notes a persona cannot read. The owner's page seeds: two nodes with no
 * grant, one Note at the first, and an invite of Sally with \`read\` at a third, so she is a member
 * who holds nothing at the two. \`?what=\` picks what Sally's page reads: one entry, or a query at
 * the first node. \`?mode=shown\` puts a \`readError\` branch
 * ahead of the skeleton; any other mode shows only the skeleton, and reads no \`readError\`.
 */
const appRefusedReads = (ids: { member: string; secrets: [string, string]; one: string }) => `<script setup lang="ts">
import { ref } from 'vue';
import { client, store } from './nebula';
const params = new URLSearchParams(location.search);
const mode = params.get('mode');
const what = params.get('what');
const MEMBER = '${ids.member}';
const SECRETS = ${JSON.stringify(ids.secrets)};
const ONE = '${ids.one}';
const said = ref('');
async function seed() {
  try {
    await client.orgTree.ensureNode(MEMBER, '${ROOT_NODE_ID}', 'member', 'Member');
    for (const [i, node] of SECRETS.entries()) await client.orgTree.ensureNode(node, '${ROOT_NODE_ID}', \`secret-\${i}\`, \`Secret \${i}\`);
    const ops: Record<string, unknown> = { [ONE]: { op: 'create', typeName: 'Note', nodeId: SECRETS[0], value: { text: 'one' } } };
    await client.resources.transaction(ops as never);
    const ack = await client.resources.invite([{ email: await client.personaAddress('sally'), grants: [{ nodeId: MEMBER, permission: 'read' }] }]);
    said.value = ack.errors.length === 0 ? 'seeded' : JSON.stringify(ack.errors);
  } catch (e) { said.value = \`\${(e as Error).name}: \${(e as Error).message}\`; }
}
const notes = what === 'query' ? store.queryCurrent({ typeName: 'Note', nodeId: SECRETS[0], filter: {}, allowScan: true }) : undefined;
</script>

<template>
  <main class="p-8" data-testid="app-ready">
    <template v-if="what === 'one'">
      <p v-if="mode === 'shown' && store.resources.Note[ONE]?.readError" data-testid="refused">You cannot see this note.</p>
      <p v-else data-testid="skeleton" class="skeleton h-4 w-32">{{ store.resources.Note[ONE]?.value?.text }}</p>
    </template>
    <template v-else-if="what === 'query' && notes">
      <p v-if="mode === 'shown' && notes.readError" data-testid="refused">You cannot see these notes.</p>
      <p v-else data-testid="skeleton" class="skeleton h-4 w-32">{{ notes.ids?.length }}</p>
    </template>
    <button class="btn" data-testid="seed" @click="seed">Seed</button>
    <span data-testid="said">{{ said }}</span>
  </main>
</template>
`;


/** The sentence a refused write's toast shows when the person lacks `write`. */
const NO_PERMISSION = 'You do not have permission to make this change.';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Polls `read` until `ok`, up to `ms`; true when it held. */
async function until(ms: number, ok: () => Promise<boolean> | boolean): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await ok()) return true;
    await sleep(200);
  }
  return ok();
}

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const app = await scenarioApp(stack, 'toast', testToken, 'toasts');
  const galaxy = app.galaxy;
  const universe = galaxy.split('.')[0]!;
  const dev = `${galaxy}.dev`;
  console.log(`[toasts-in-an-app] scope: ${galaxy}`);
  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  const owner = await instrumentedPage(browser);
  await openAppInBrowser(owner, vite.viteBaseUrl, app, { nickname: 'Tess', testToken });
  const cookie = (await owner.page.context().cookies()).find((c) => c.name === `__Host-refresh-token.${universe}`);
  assert.ok(cookie, "the owner's sign-up set no refresh cookie for the account");
  const studioToken = await refreshAccessToken(stack.baseUrl, { refreshToken: cookie.value, authScope: universe }, galaxy);
  const driver = await connectDriver(stack, { scope: galaxy, session: studioToken, connectTimeoutMs: 60_000 });
  const { client } = driver;
  const galaxyCall = <T>(chain: unknown, timeoutMs = 30_000): Promise<T> =>
    client.lmz.callAsync('GALAXY', galaxy, chain as any, { timeoutMs }) as Promise<T>;
  const write = (path: string, content: string) => galaxyCall(client.ctn<Galaxy>().writeSource(path, content));
  const build = () => galaxyCall<BuildReport>(client.ctn<Galaxy>().buildNow(), BUILD_CALL_TIMEOUT_MS);
  /** Write each file, build, and require that the build landed on `.dev`. */
  const land = async (files: Record<string, string>) => {
    for (const [path, content] of Object.entries(files)) await write(path, content);
    const report = await build();
    assert.ok(report.bundle.ran && report.bundle.ok && report.preview.refreshed,
      `the build should bundle and land: ${JSON.stringify({ preview: report.preview, problems: problemsOf(report), bundle: report.bundle }).slice(0, 800)}`);
  };
  const pages: Page[] = [];
  /** The `.dev` page at `query` in the owner's browser, with every console line it logs. */
  const openDev = async (query = '', initScript?: () => void) => {
    const page = await owner.page.context().newPage();
    pages.push(page);
    const lines: string[] = [];
    page.on('console', (m) => lines.push(m.text()));
    if (initScript) await page.addInitScript(initScript);
    await page.goto(`${vite.scopeUrl(dev)}/${query}`, { waitUntil: 'domcontentloaded' });
    return { page, lines };
  };
  const toastLines = (lines: string[]) => lines.filter((l) => l.startsWith('[lumenize] toast'));
  const uncaughtLines = (lines: string[]) => lines.filter((l) => l.startsWith('[lumenize] uncaught'));
  const failures: string[] = [];
  const limb = async (name: string, body: () => Promise<void>) => {
    try {
      await body();
      console.log(`  ✓ ${name}`);
    } catch (err) {
      failures.push(`${name}: ${(err as Error).message}`);
      console.log(`  ✗ ${name}: ${(err as Error).message}`);
    }
  };

  try {
    await write('src/ontology/types.d.ts', ONTOLOGY);

    // Mutation: keep `error` on `StoreEntry` as an optional alias → the build finds nothing, and lands.
    await limb('an App.vue whose <script setup> reads .error on an entry is held back with a type finding naming it', async () => {
      await write('src/App.vue', appReadingError('script'));
      const report = await build();
      assert.ok(report.typeCheck.ran, `the type check did not run: ${JSON.stringify(report).slice(0, 400)}`);
      const { findings } = problemsOf(report);
      const finding = findings.find((f) => f.includes('src/App.vue') && f.includes("Property 'error' does not exist"));
      assert.ok(finding, `no finding names src/App.vue and Property 'error' does not exist: ${JSON.stringify(findings).slice(0, 600)}`);
      assert.match(finding, /App\.vue[:(]\s*4\b/, `the finding names line 4, the read: ${finding}`);
      assert.equal(report.preview.refreshed, false, `the build should be held back from .dev: ${JSON.stringify(report.preview)}`);
    });

    // Recorded, not gated: the type check reads only <script setup>, so a template read has no
    // finding, and the limb records what the build reports.
    await limb('an App.vue that reads .error in its template: what the build reports', async () => {
      await write('src/App.vue', appReadingError('template'));
      const report = await build();
      const { findings } = problemsOf(report);
      console.log(`[toasts-in-an-app] template read: ${findings.length} finding(s) ` +
        `${JSON.stringify(findings).slice(0, 400)}; preview ${JSON.stringify(report.preview)}`);
      assert.ok(report.typeCheck.ran, 'the type check did not run');
    });

    // Mutation: in `@lumenize/ui`'s `Modal`, open the dialog by its `open` attribute → Escape
    // reaches no dialog, and it stays.
    await limb('an app\'s Modal opened by ?deal closes on Escape, and the URL loses its parameter', async () => {
      await land({ 'src/App.vue': APP_MODAL });
      await waitForHost(scopeUrlOf(stack, dev));
      const { page } = await openDev('?deal=42');
      await page.getByTestId('app-ready').waitFor({ state: 'visible', timeout: 60_000 });
      assert.ok(await until(10_000, () => page.evaluate(() => !!document.querySelector('dialog')?.matches(':modal'))),
        'the Modal must open with showModal() while the URL names a deal');
      await page.keyboard.press('Escape');
      assert.ok(await until(10_000, async () => (await page.locator('dialog').count()) === 0), 'Escape must take the Modal away');
      assert.equal(new URL(page.url()).searchParams.get('deal'), null, 'Escape must take ?deal out of the URL');
    });

    // Mutation: drop `@source` from the seed's `style.css` → the built CSS holds neither class.
    // This is the app's second build, so the seed's `@source not "../dist"` is what keeps the
    // first build's bundle from supplying them.
    await limb('the built app\'s CSS holds the toast list\'s classes', async () => {
      // The CSS the page loaded, read in the page: it names its assets relative to the `<base>`
      // the serve injects, which a fetch from here would have to reproduce.
      const { page } = await openDev();
      await page.getByTestId('app-ready').waitFor({ state: 'visible', timeout: 60_000 });
      const text = await page.evaluate(() => Array.from(document.styleSheets)
        .flatMap((sheet) => Array.from(sheet.cssRules).map((rule) => rule.cssText)).join('\n'));
      assert.ok(text.includes('.modal'), `the page must have loaded the app's CSS: ${text.length} characters`);
      // A control: a daisyUI class nothing in the tree writes is left out, so the build keeps only
      // the classes some source names, and the two below are there because the toast list does.
      assert.ok(!text.includes('.mockup-phone'), 'the built CSS must leave out a class no source writes');
      for (const cls of ['alert-success', 'toast-end', 'stat-figure']) {
        assert.ok(text.includes(`.${cls}`), `the built CSS must define .${cls}`);
      }
    });

    // Mutation: drop the repeat check from `addPlatformToast` → 50 toasts.
    await limb('50 rows that throw show one error toast with a reload, logged once, and still one after the store re-renders them', async () => {
      await land({ 'src/components/Row.vue': ROW_THROWS, 'src/App.vue': APP_ROWS });
      const { page, lines } = await openDev();
      await page.getByTestId('app-ready').waitFor({ state: 'visible', timeout: 60_000 });
      assert.ok(await until(15_000, () => uncaughtLines(lines).length >= 50),
        `every row's throw must reach the handler: ${uncaughtLines(lines).length} uncaught lines`);
      const toast = page.getByTestId('toast');
      assert.equal(await toast.count(), 1, `one toast: ${JSON.stringify(await page.getByTestId('toast-message').allTextContents())}`);
      assert.match((await toast.getAttribute('class')) ?? '', /\balert-error\b/, 'the toast is colored error');
      assert.equal(await page.getByTestId('toast-reload').count(), 1, 'the toast offers a reload');
      assert.equal(toastLines(lines).length, 1, `one [lumenize] toast line: ${JSON.stringify(toastLines(lines))}`);
      await page.getByTestId('again').click();
      assert.ok(await until(15_000, () => uncaughtLines(lines).length >= 100),
        `the re-render's throws must reach the handler: ${uncaughtLines(lines).length} uncaught lines`);
      await sleep(500);
      assert.equal(await page.getByTestId('toast').count(), 1, 'still one toast after the re-render');
      assert.equal(toastLines(lines).length, 1, `still one [lumenize] toast line: ${JSON.stringify(toastLines(lines))}`);
    });

    // Mutation: mount the toast list as a child of the page's own app → the throw takes it too.
    let thrown: Awaited<ReturnType<typeof openDev>> | undefined;
    await limb('an App.vue that throws in its own template still shows the toast', async () => {
      await land({ 'src/App.vue': APP_THROWS });
      // Each load of the page counts itself, so the reload limb below can tell a reload happened.
      thrown = await openDev('', () => {
        sessionStorage.setItem('toast-loads', String(Number(sessionStorage.getItem('toast-loads') ?? '0') + 1));
      });
      const page = thrown.page;
      assert.ok(await until(60_000, async () => (await page.getByTestId('toast').count()) === 1),
        'a page whose App.vue throws in its own template must still show the toast');
      assert.equal(await thrown.page.getByTestId('toast-message').textContent(), 'Something on this page broke.');
    });

    // Mutation: in `@lumenize/ui`'s plugin, drop the handler's `notePageError` → the toast shows,
    // and the page's log holds no entry for the throw.
    await limb('the throw is an entry in the page\'s log, as code Studio runs in the Preview reads it', async () => {
      // The Preview frame of the owner's Studio keeps its page's log, as a dev Star's page framed by
      // Studio does, and hands it to the code as `log`. A frame still loading answers nothing.
      const code = "return log.filter((e) => e.namespace === 'page').map((e) => ({ message: e.message, error: e.data?.message }));";
      const isTheThrow = (e: { message: string; error?: string }) => e.message === 'uncaught in a component' && e.error === 'the app broke';
      let entries: Array<{ message: string; error?: string }> = [];
      assert.ok(await until(60_000, async () => {
        const ran = await askFrame(owner.page, 'Preview', code, 10_000);
        if (ran?.ok) entries = ran.value;
        return entries.some(isTheThrow);
      }), `the page's log must hold the throw as an entry: ${JSON.stringify(entries).slice(0, 400)}`);
    });

    // Mutation: the reload button's handler does nothing → the page loads once.
    await limb('the toast\'s reload button loads the page again', async () => {
      assert.ok(thrown, 'the page that threw never opened');
      const loads = () => thrown!.page.evaluate(() => sessionStorage.getItem('toast-loads'));
      assert.equal(await loads(), '1', 'the page has loaded once');
      await thrown.page.getByTestId('toast-reload').click();
      assert.ok(await until(20_000, async () => (await loads().catch(() => null)) === '2'),
        `the reload button must load the page again: loads ${await loads().catch(() => '?')}`);
    });

    // Mutation: in the toast list, remove a toast by the index it had when its timer was set →
    // the timer removes Third, the toast at that index once First is cleared.
    // Mutation: drop the toast list's removal by value → one Twin stays for good.
    await limb('both Twins leave on their timers, First is cleared, then Second leaves on its timer, and Third stays', async () => {
      await land({ 'src/App.vue': APP_THREE_TOASTS });
      const { page } = await openDev();
      // The Modal app wrote `stat-figure`, and no source has since. Its bundle is the one this
      // build would have scanned had the seed not left `dist` out.
      await page.getByTestId('app-ready').waitFor({ state: 'visible', timeout: 60_000 });
      const css = await page.evaluate(() => Array.from(document.styleSheets)
        .flatMap((sheet) => Array.from(sheet.cssRules).map((rule) => rule.cssText)).join('\n'));
      assert.ok(css.includes('.alert') && !css.includes('.stat-figure'),
        'a class only an earlier build wrote must be gone from this build\'s CSS');
      const messages = () => page.getByTestId('toast-message').allTextContents();
      assert.ok(await until(60_000, async () => (await messages()).length === 5), `five toasts: ${JSON.stringify(await messages())}`);
      await page.getByTestId('toast').filter({ hasText: 'First' }).getByTestId('toast-clear').click();
      // The clear must land before Second's timer, or removal by a stale index goes unseen.
      assert.ok((await messages()).includes('Second'), `Second must still show once First is cleared: ${JSON.stringify(await messages())}`);
      assert.ok(await until(15_000, async () => !(await messages()).includes('Second')),
        `Second must leave on its timer: ${JSON.stringify(await messages())}`);
      assert.ok(!(await messages()).includes('Twin'), `both Twins must leave on their timers: ${JSON.stringify(await messages())}`);
      await sleep(500);
      assert.deepEqual(await messages(), ['Third'], 'Third stays');
    });

    // Mutation: drop the repeat check from `addPlatformToast` → a toast for each refused write.
    // Mutation: the store hook ignores `ctx` → the awaited refusal adds a toast and a writeError.
    // Mutation: a commit leaves `writeError` → the area keeps its class after the grant.
    await limb("a persona's refused v-model edit goes back and shows one toast, and lands once she may write", async () => {
      const node = crypto.randomUUID();
      const note = crypto.randomUUID();
      await land({ 'src/App.vue': appNoteField(node, note) });
      const own = await openDev();
      await own.page.getByTestId('app-ready').waitFor({ state: 'visible', timeout: 60_000 });
      await own.page.getByTestId('seed').click();
      assert.ok(await until(30_000, async () => (await own.page.getByTestId('said').textContent()) === 'seeded'),
        `the owner's page must seed the Note and invite Sally: ${await own.page.getByTestId('said').textContent()}`);
      // Sally's page, on the host that spells her, in the owner's browser: its refresh opens her
      // session through the impersonation mint once her invite is accepted by mail.
      const devUrl = new URL(vite.scopeUrl(dev));
      devUrl.hostname = devUrl.hostname.replace(/^dev\./, 'sally--dev.');
      const sally = await owner.page.context().newPage();
      pages.push(sally);
      const lines: string[] = [];
      sally.on('console', (m) => lines.push(m.text()));
      let refusedFrames = 0;
      // A refused op crosses as a `TransactionError` of type `permission`, which alone names `requiredTier`.
      sally.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => {
        const text = typeof payload === 'string' ? payload : Buffer.from(payload).toString('utf8');
        if (text.includes('requiredTier')) refusedFrames++;
      }));
      const field = sally.getByTestId('field');
      assert.ok(await until(120_000, async () => {
        await sally.goto(devUrl.href, { waitUntil: 'domcontentloaded' }).catch(() => {});
        return field.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false);
      }), "Sally's page never showed the Note");
      assert.equal(await field.inputValue(), 'first', 'fixture guard: Sally reads the Note');
      const toasts = () => sally.getByTestId('toast-message').allTextContents();
      const area = () => sally.getByTestId('area').getAttribute('class');

      await sally.getByTestId('awaited').click();
      assert.ok(await until(15_000, async () => (await sally.getByTestId('said').textContent()) !== ''), 'the awaited write never settled');
      assert.equal(await sally.getByTestId('said').textContent(), 'TransactionRefusedError', 'fixture guard: the host refuses her awaited write');
      await sleep(1_000);
      assert.deepEqual(await toasts(), [], 'an awaited refusal must add no toast');
      assert.doesNotMatch((await area()) ?? '', /\bbg-error\b/, 'an awaited refusal must set no writeError');

      refusedFrames = 0;
      const started = Date.now();
      await field.click();
      await field.pressSequentially(' and more', { delay: 150 });
      await sleep(1_500);
      await field.pressSequentially(' and again', { delay: 150 });
      await sleep(1_500);
      assert.ok(Date.now() - started > 3_000, 'fixture guard: she types for more than three seconds');
      assert.ok(await until(10_000, () => refusedFrames >= 2), `at least two of her writes must be refused: ${refusedFrames} refusal frames`);
      assert.ok(await until(10_000, async () => (await field.inputValue()) === 'first'), `her edit must go back: ${await field.inputValue()}`);
      assert.deepEqual(await toasts(), [NO_PERMISSION], `one toast must say the edit was refused: ${JSON.stringify(await toasts())}`);
      assert.match((await area()) ?? '', /\bbg-error\b/, 'the area must carry the class writeError sets');
      assert.equal(toastLines(lines).length, 1, `one [lumenize] toast line: ${JSON.stringify(toastLines(lines))}`);

      await own.page.getByTestId('grant').click();
      assert.ok(await until(30_000, async () => (await own.page.getByTestId('said').textContent()) === 'granted'),
        `the owner's page must grant Sally write: ${await own.page.getByTestId('said').textContent()}`);
      await field.fill('landed');
      assert.ok(await until(15_000, async () => !/\bbg-error\b/.test((await area()) ?? '')), 'a write that lands must clear writeError');
      await sleep(1_500);
      assert.equal(await field.inputValue(), 'landed', 'her edit must stay once she may write');
      assert.deepEqual(await toasts(), [NO_PERMISSION], `a write that lands must add no toast: ${JSON.stringify(await toasts())}`);
      assert.equal(toastLines(lines).length, 1, `still one [lumenize] toast line: ${JSON.stringify(toastLines(lines))}`);
    });

    // The store adds no toast for a refused read: the page shows it where the data would be.
    // Mutation: toast each refusal the store hears → every case here adds one.
    await limb('a refused read adds no toast, whether the page shows it or only a skeleton, for an entry and a query', async () => {
      const ids = { member: crypto.randomUUID(), secrets: [crypto.randomUUID(), crypto.randomUUID()] as [string, string], one: crypto.randomUUID() };
      await land({ 'src/App.vue': appRefusedReads(ids) });
      const own = await openDev();
      await own.page.getByTestId('app-ready').waitFor({ state: 'visible', timeout: 60_000 });
      await own.page.getByTestId('seed').click();
      assert.ok(await until(30_000, async () => (await own.page.getByTestId('said').textContent()) === 'seeded'),
        `the owner's page must seed the Notes and invite Sally: ${await own.page.getByTestId('said').textContent()}`);
      const sallyUrl = (query: string) => {
        const url = new URL(`${vite.scopeUrl(dev)}/${query}`);
        url.hostname = url.hostname.replace(/^dev\./, 'sally--dev.');
        return url.href;
      };
      const sally = await owner.page.context().newPage();
      pages.push(sally);
      let lines: string[] = [];
      sally.on('console', (m) => lines.push(m.text()));
      const toasts = () => sally.getByTestId('toast-message').allTextContents();
      /** Sally's page at `query`, once it has rendered, with its console lines from this load only. */
      const open = async (query: string) => {
        assert.ok(await until(120_000, async () => {
          lines = [];
          await sally.goto(sallyUrl(query), { waitUntil: 'domcontentloaded' }).catch(() => {});
          return sally.getByTestId('app-ready').waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false);
        }), `Sally's page never rendered at ${query}`);
      };
      const SETTLE_MS = 3_000;
      for (const what of ['one', 'query']) {
        await open(`?what=${what}&mode=shown`);
        assert.ok(await until(20_000, async () => (await sally.getByTestId('refused').count()) === 1),
          `fixture guard: her read of ${what} must be refused, and the page shows it`);
        await sleep(SETTLE_MS);
        assert.deepEqual(await toasts(), [], `a refusal of ${what} the page shows must add no toast within ${SETTLE_MS} ms`);
        assert.deepEqual(toastLines(lines), [], `no [lumenize] toast line for ${what} shown`);

        // The same read, refused as above, with a page that shows only a skeleton.
        await open(`?what=${what}&mode=skeleton`);
        await sleep(SETTLE_MS);
        assert.equal(await sally.getByTestId('skeleton').count(), 1, `fixture guard: the page shows the skeleton for ${what}`);
        assert.deepEqual(await toasts(), [], `a refusal of ${what} shown only as a skeleton must add no toast within ${SETTLE_MS} ms`);
        assert.deepEqual(toastLines(lines), [], `no [lumenize] toast line for ${what} as a skeleton`);
      }
    });

    // The page's policy, on a built app. Each read of the log is code built from a string in the
    // Preview frame, so every limb that asks the frame reds if the policy drops `'unsafe-eval'`.
    const refusals = "return log.filter((e) => e.message === 'blocked by the Content-Security-Policy').map((e) => ({ directive: e.data.directive, blocked: e.data.blocked }));";
    type Refusal = { directive: string; blocked: string };
    const askRefusals = async (code = refusals): Promise<Refusal[] | undefined> => {
      const ran = await askFrame(owner.page, 'Preview', code, 10_000);
      return ran?.ok ? ran.value as Refusal[] : undefined;
    };

    // Mutation: drop `'self'` from the policy's `style-src` → the app's own stylesheet is refused.
    // Mutation: drop the `securitypolicyviolation` listener and the observer from `keepPageLog` →
    // the stylesheet from another host is refused, and the log holds no entry for it.
    await limb('a built app loads nothing its policy refuses, and a stylesheet from another host shows as a refusal in its log', async () => {
      await land({ 'src/App.vue': APP_PLAIN });
      let before: Refusal[] | undefined;
      assert.ok(await until(90_000, async () => {
        const ready = await askFrame(owner.page, 'Preview', "return document.querySelector('[data-testid=plain]') !== null;", 10_000);
        if (!ready?.ok || ready.value !== true) return false;
        before = await askRefusals();
        return before !== undefined;
      }), 'the Preview never showed the plain app');
      assert.deepEqual(before, [], `a built app must load nothing its policy refuses: ${JSON.stringify(before)}`);
      const css = await askFrame(owner.page, 'Preview', "return getComputedStyle(document.querySelector('[data-testid=plain]')).paddingTop;", 10_000);
      assert.ok(css?.ok && css.value === '32px', `the app's own stylesheet must apply, so p-8 is 32px: ${JSON.stringify(css)}`);

      const link = "const el = document.createElement('link'); el.rel = 'stylesheet'; el.href = 'https://styles.example.com/site.css'; document.head.append(el); return [];";
      assert.deepEqual(await askRefusals(link), [], 'the page could not add the stylesheet');
      let after: Refusal[] = [];
      assert.ok(await until(15_000, async () => (after = (await askRefusals()) ?? []).length > 0),
        "the refused stylesheet must be an entry in the page's log");
      assert.deepEqual(after, [{ directive: 'style-src-elem', blocked: 'https://styles.example.com/site.css' }],
        `one entry must name the directive and the stylesheet: ${JSON.stringify(after)}`);
    });

    // A stylesheet the model links from `index.html` is refused before any script of the page runs.
    // Mutation: drop the buffered observer from `keepPageLog` → the log holds no entry for it.
    await limb('a stylesheet index.html links from another host shows as a refusal, though it was refused before the log started', async () => {
      const index = await galaxyCall<string>(client.ctn<Galaxy>().readSource('index.html'));
      assert.ok(index.includes('</head>'), 'fixture guard: the app has an index.html with a head');
      await land({ 'index.html': index.replace('</head>', '  <link rel="stylesheet" href="https://early.example.com/site.css" />\n  </head>') });
      let found: Refusal[] = [];
      assert.ok(await until(90_000, async () => (found = (await askRefusals()) ?? []).some((r) => r.blocked.startsWith('https://early.example.com/'))),
        `the stylesheet index.html links must be an entry in the page's log: ${JSON.stringify(found)}`);
      await land({ 'index.html': index });
    });

    if (failures.length > 0) {
      throw new Error(`${failures.length} limb(s) failed:\n  - ${failures.join('\n  - ')}`);
    }
  } finally {
    for (const page of pages) await page.close().catch(() => { /* already closed */ });
    driver.dispose();
    await vite.close();
    await browser.close();
  }
}
