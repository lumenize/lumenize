/**
 * The ephemeral build-box drive — the deterministic verification of the container
 * contract, riding the admin-gated `Galaxy.buildNow()` (the model's own `build` tool
 * calls are not deterministically drivable; same latch, same cycle). `buildNow`
 * returns the per-step `BuildReport` (tasks/archive/nebula-move-compilers-out-of-the-worker.md
 * § *What `build` returns*) — there is no global `ok`, so every limb here reads
 * STEPS.
 *
 * ONE contract, BOTH venues — local `wrangler dev` + Docker, and deployed. The venues
 * differ only in transport: deployed, computerd kernel-mounts the Galaxy's VFS at
 * `/workspace` through real FUSE; locally there is no `/dev/fuse`, and computerd
 * materializes the synced tree onto the container's real disk instead. The contract is
 * identical either way, because both serve the VFS's `/workspace` SUBTREE
 * (build-report.ts § WS_ROOT — the 2026-08-29 bisect, `experiments/fuse-bisect`).
 *
 * ⚠️ The old "two worlds" framing — a deterministic local `Cannot resolve entry module`
 * failure treated as the shim venue's expected outcome — was FALSE, an artifact of
 * root-level VFS seeding observed in both venues. That signature now means one thing
 * anywhere it appears: the mount served nothing, which is a REGRESSION this scenario
 * exists to red on (the assertion message carries the failed bundle's tail).
 *
 * The built app also makes the dev Star's host the place a page meets the Worker's tracks, so the
 * readback carries those limbs too: a page load of `/api` gets the app's page and never the build
 * box's backend, an upgrade is refused by the page helper, a planted instance-name header names no
 * Galaxy, and `/auth/` is the Worker's 404 on every host but the platform's. *Each reds if its
 * defence goes: the helper forwarding the page's own path, dropping its `Upgrade` refusal, copying
 * the client's headers, or `/auth/*` dispatched by path on every host.*
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Galaxy } from '@lumenize/nebula';
import { SKIPPED_FOR_SOURCE_CHECK, problemsOf, stepOk } from '../../src/build-report';
import type { BuildReport } from '../../src/build-report';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar, scopeUrlOf } from '../lib/harness';
import { scenarioApp } from '../lib/kept-apps';

/** The build box is the whole subject. */
export const needsContainer = true;
/** Its subject is one Galaxy's builds, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;

// A Galaxy as a fresh claim leaves it, since the ontology limb needs cycle 1 to find the seed
// ontology pending: a fresh `test-` app locally, and deployed a kept app the lease reset
// (`kept-apps.ts`). Set when the run takes it.
let SCOPE: string;
/** A container cold start + the build job fits well inside this; a hang reds the scenario. */
const BUILD_CALL_TIMEOUT_MS = 240_000;

const bundleOk = (r: BuildReport): boolean => stepOk(r.bundle);
const bundleTail = (r: BuildReport): string =>
  r.bundle.ran && r.bundle.ok === false ? r.bundle.tail : '';

function assertCycleReport(tag: string, report: BuildReport): void {
  // The JOB itself must have run — a container-step failure here is the wedge/infra
  // class the lifecycle limbs exist to catch.
  assert.ok(stepOk(report.container),
    `${tag}: the container step must be ok, got ${JSON.stringify(report.container).slice(0, 300)}`);
  assert.ok(bundleOk(report),
    `${tag}: expected a clean bundle, got ${JSON.stringify(report.bundle).slice(0, 400)}`);
  // Printed, not asserted: the preview verdict says whether the dist ARRIVED host-side
  // (`refreshed: false` with a did-not-arrive `why` after a clean bundle is the local
  // materialize-mode pull miss), which the 404 at the end of the run cannot say alone.
  console.log(`[build-box] ${tag}: preview=${JSON.stringify(report.preview)}`);
}

/**
 * A `vite.config.ts` that builds the seed as an ordinary Vue app, written into the Workspace: the
 * image's own config with Vapor off and the icons compiled the ordinary way.
 */
const WORKSPACE_VDOM_CONFIG = (() => {
  let config = readFileSync(fileURLToPath(new URL('../../container/app/vite.config.ts', import.meta.url)), 'utf8');
  for (const [from, to] of [['vue({ features: { vapor: true } })', 'vue()'], ['compiler: "vue-vapor"', 'compiler: "vue3"']] as const) {
    assert.equal(config.split(from).length, 2, `the image's vite.config.ts holds ${from} once`);
    config = config.replace(from, to);
  }
  return config;
})();

const CHECK_VAPOR_DIST = fileURLToPath(new URL('../../scripts/check-vapor-dist.mjs', import.meta.url));

/**
 * Fetch every file the build reported from the `.dev` host into a temporary folder, and run
 * `check-vapor-dist.mjs` on it, so the check reads what the page is served, not the mount.
 */
async function assertServedDistIsVapor(tag: string, starPage: string, report: BuildReport): Promise<void> {
  const files = report.bundle.files ?? [];
  assert.ok(files.some((f) => f.endsWith('.js')), `${tag}: the report should list the bundle's scripts, got ${JSON.stringify(files)}`);
  const dir = mkdtempSync(join(tmpdir(), 'build-box-dist-'));
  try {
    await Promise.all(files.map(async (f) => {
      const res = await fetch(`${starPage}/${f}`);
      assert.equal(res.status, 200, `${tag}: ${f} should serve from the .dev host, got ${res.status}`);
      mkdirSync(dirname(join(dir, f)), { recursive: true });
      writeFileSync(join(dir, f), Buffer.from(await res.arrayBuffer()));
    }));
    const check = spawnSync(process.execPath, [CHECK_VAPOR_DIST, dir], { encoding: 'utf8' });
    assert.equal(check.status, 0, `${tag}: the served dist ships the virtual-DOM renderer:\n${check.stderr}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function run(stack: DevStack): Promise<void> {
  const app = await scenarioApp(stack, 'box', readDevVar('TEST_TOKEN'), 'buildbox');
  SCOPE = app.galaxy;
  console.log(`[build-box] scope: ${SCOPE}`); // durable state on a deployed target — printed so a later check can find it
  const driver = await connectDriver(stack, { scope: SCOPE, email: app.ownerEmail, connectTimeoutMs: 60_000 });
  const { client } = driver;
  const buildNow = (opts?: { preview?: boolean }) =>
    client.lmz.callAsync(
      'GALAXY', SCOPE, client.ctn<Galaxy>().buildNow(opts),
      { timeoutMs: BUILD_CALL_TIMEOUT_MS },
    ) as Promise<BuildReport>;

  try {
    // ── LIMB 1: the first cycle runs the full job against a fresh Galaxy ──
    const b1 = await buildNow();
    assert.ok(b1.container.ran && b1.container.ok === true,
      `build 1's container step must be ok: ${JSON.stringify(b1.container).slice(0, 400)}`);
    if (!bundleOk(b1)) {
      // Print the job's own diagnostics before failing — a mount-serves-nothing
      // regression rides the bundle tail, and the full report explains itself.
      console.log(`[build-box] bundle tail: ${bundleTail(b1).slice(0, 600)}`);
      console.log(`[build-box] full report: ${JSON.stringify(b1).slice(0, 1500)}`);
      throw new assert.AssertionError({
        message: `build 1's bundle failed — if the tail says 'Cannot resolve entry module', ` +
          `the mount served nothing (the WS_ROOT contract in build-report.ts): ${bundleTail(b1).slice(0, 300)}`,
      });
    }
    // The seed builds clean, so its first build lands. A seed that grew a type finding would hold
    // back the first build of every scenario that builds it, which reads as a 404 wherever `.dev`
    // is read; here it reds by name.
    const b1Problems = problemsOf(b1);
    assert.deepEqual(b1Problems, { findings: [], refusals: [] },
      `the seed's first build has type findings or refusals: ${JSON.stringify(b1Problems).slice(0, 400)}`);
    assert.equal(b1.preview.refreshed, true, `the seed's first build should land: ${b1.preview.why}`);

    // ── LIMB 2: a SECOND sequential cycle on the SAME Galaxy instance — catches the
    //           missing-monitor wedge (`.running` stale-true → the second start throws,
    //           which would surface as a container-step failure).
    assertCycleReport('build 2 (sequential)', await buildNow());

    // ── LIMB 3: two OVERLAPPING cycles both settle correctly (the promise-chain latch
    //           queues them; neither a start() throw nor a sibling's destroy kills one).
    const [o1, o2] = await Promise.all([buildNow(), buildNow()]);
    assertCycleReport('overlap A', o1);
    assertCycleReport('overlap B', o2);

    // ── The job's own steps against the served mount ──
    // The first cycle on this fresh Galaxy carried the seed ontology (not yet the `.dev`
    // Star's current row), so the ontology step ran and wrote the row into the mount; typeCheck
    // names what tsc actually looked at.
    assert.ok(b1.typeCheck.ran, 'typeCheck must run');
    assert.ok(b1.typeCheck.checked.includes('src/App.vue'),
      `typeCheck.checked should name the seed SFC, got ${JSON.stringify(b1.typeCheck.checked)}`);
    assert.ok(b1.ontology.ran && b1.ontology.ok === true && b1.ontology.rowPath,
      `the fresh Galaxy's pending seed ontology should compile in cycle 1, got ${JSON.stringify(b1.ontology)}`);
    // The Galaxy reads the row back host-side — prove it is THERE and parseable…
    const rowJson = await client.lmz.callAsync('GALAXY', SCOPE,
      client.ctn<Galaxy>().readSource(b1.ontology.rowPath!)) as string;
    const row = JSON.parse(rowJson) as { version: string; validatorBundle: string };
    assert.ok(row.version.length > 0 && row.validatorBundle.length > 0,
      'the mount-side row must carry version + validatorBundle');
    // …and UNTRACKED: git's index stores tracked paths as plain bytes, so the row's
    // filename must be absent while a genuinely committed path is present (the
    // positive control that proves this read can find a tracked file at all).
    const gitIndex = await client.lmz.callAsync('GALAXY', SCOPE,
      client.ctn<Galaxy>().readSource('.git/index')) as string;
    assert.ok(gitIndex.includes('src/App.vue'), 'positive control: the git index must list the committed seed SFC');
    assert.ok(!gitIndex.includes('ontology-row.json'),
      'the compiled row must stay UNTRACKED — git tracks only what git.add is handed');

    // ── The dist READBACK through the ungated serve, on the dev Star's own host ──
    const star = `${SCOPE}.dev`;
    const starPage = scopeUrlOf(stack, star);
    const page = await fetch(`${starPage}/`);
    assert.equal(page.status, 200, `the built app should serve, got ${page.status}`);
    assert.equal(page.headers.get('cache-control'), 'no-store', 'index.html must be no-store');
    assert.ok(page.headers.get('content-security-policy')?.endsWith(`; frame-ancestors ${scopeUrlOf(stack, SCOPE)}`),
      "the dev Star's page may be framed by its galaxy's Studio alone");
    const html = await page.text();
    assert.ok(html.includes('name="nebula-scope"'), 'index.html must carry the server-derived scope meta');
    assert.ok(html.includes('"dev":true'), 'the scope meta marks the dev Star');
    assert.ok(html.includes(`"parentOrigin":"${scopeUrlOf(stack, SCOPE)}"`), "the scope meta names the galaxy's Studio");
    assert.ok(html.includes('name="lumenize-origin"'), 'index.html must carry the deployment origin meta');
    const assetPath = html.match(/(assets\/[^"']+\.js)/)?.[1];
    assert.ok(assetPath, `the built index.html should reference a hashed asset (got: ${html.slice(0, 300)})`);
    const asset = await fetch(`${starPage}/${assetPath}`);
    assert.equal(asset.status, 200, `hashed asset should serve, got ${asset.status}`);
    assert.equal(asset.headers.get('cache-control'), 'public, max-age=31536000, immutable');

    // ── A page reaches nothing but the Galaxy's `/_public/` — each defence by the answer it gives ──
    // (a) `/api` is the build box's own dial-back path on the Galaxy; a page load of it gets the
    //     built app's page, never the backend's 400 to a request that is not an upgrade.
    const apiPage = await fetch(`${starPage}/api`, { headers: { Accept: 'text/html' } });
    assert.equal(apiPage.status, 200, `a page load of /api must get the app's page, got ${apiPage.status}`);
    assert.ok((await apiPage.text()).includes('name="nebula-scope"'), "a page load of /api must be the built app's page");
    // (b) An upgrade to `/api` is refused by the page helper itself. Node's fetch refuses an
    //     `Upgrade` header, so the request is a raw one.
    const upgrade = await new Promise<{ status: number; body: string }>((resolve, reject) => {
      const send = new URL(starPage).protocol === 'https:' ? httpsRequest : httpRequest;
      const req = send(`${starPage}/api`, {
        headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==' },
      });
      req.on('response', (res) => {
        let body = '';
        res.on('data', (c: Buffer) => { body += c.toString(); });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      });
      req.on('upgrade', (res, socket) => { socket.destroy(); resolve({ status: res.statusCode ?? 101, body: '' }); });
      req.on('error', reject);
      req.end();
    });
    assert.equal(upgrade.status, 426, `an upgrade to /api must be refused, got ${upgrade.status}`);
    assert.match(upgrade.body, /A page request is never upgraded/, "the refusal must be the page helper's own");
    // (c) A page load planting the instance-name header on a galaxy NEVER created — the load is
    //     that Galaxy's first contact — is not a name-mismatch 500, and leaves it named for itself:
    //     a second, plain load is no 500 either.
    //     Not observable deployed: a host there answers only for an app that exists, since its
    //     certificate comes with the app, and every create reaches its Galaxy before any page can.
    if (!process.env.HARNESS_TARGET_URL) {
      const neverMade = scopeUrlOf(stack, `${SCOPE.split('.')[0]}.nevermade.dev`);
      const planted = await fetch(`${neverMade}/`, { headers: { 'x-lumenize-do-instance-name-or-id': 'evil.x' } });
      assert.notEqual(planted.status, 500, 'a planted instance name must not reach the Galaxy as its identity');
      await planted.text();
      const plain = await fetch(`${neverMade}/`);
      assert.notEqual(plain.status, 500, 'the Galaxy must stay named for itself after a planted first contact');
      await plain.text();
    }

    // ── `/auth/` answers only on the platform host ──────────────────────────────────────────────
    // The dev Star's host has a built app, whose single-page fallback would answer 200 for any
    // path, so a 404 here is the Worker's own refusal.
    for (const host of [starPage, scopeUrlOf(stack, SCOPE.split('.')[0])]) {
      const claim = await fetch(`${host}/auth/claim-universe`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      assert.equal(claim.status, 404, `POST /auth/claim-universe on ${host} must be the Worker's 404`);
      const login = await fetch(`${host}/auth/login`, { headers: { Accept: 'text/html' } });
      assert.equal(login.status, 404, `GET /auth/login on ${host} must be the Worker's 404`);
    }
    // Positive control: on the platform host the same POST reaches the route, which refuses the
    // empty body rather than answering 404.
    const onPlatform = await fetch(`${stack.baseUrl}/auth/claim-universe`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.notEqual(onPlatform.status, 404, 'the same POST on the platform host must reach the claim route');
    await onPlatform.text();

    // ── The served app is pure Vapor, from the config the image owns ──────────────────────────
    // The seed's dist, as served. *Reds if the image's config compiles without Vapor.*
    await assertServedDistIsVapor('the seed', starPage, o2);
    // A Workspace `vite.config.ts` that calls `vue()` with no Vapor, and a Workspace `tsconfig.json`
    // that declares no `~icons/*`: the build reads neither, so the seed's `~icons/lucide/house`
    // import type-checks clean and the dist stays Vapor. *Reds if the job builds with the
    // Workspace's config, or the type check reads the Workspace's tsconfig.*
    const write = (path: string, content: string) =>
      client.lmz.callAsync('GALAXY', SCOPE, client.ctn<Galaxy>().writeSource(path, content));
    // The image's own config with Vapor off and the icons compiled the ordinary way, so a build
    // that read it would succeed and ship the renderer.
    await write('vite.config.ts', WORKSPACE_VDOM_CONFIG);
    await write('tsconfig.json', JSON.stringify({ compilerOptions: { strict: true, types: ['vite/client'] } }, null, 2) + '\n');
    const own = await buildNow();
    assertCycleReport('with the Workspace\'s own config', own);
    assert.deepEqual(problemsOf(own).findings, [],
      `the seed's icon import must type-check under the image's tsconfig: ${JSON.stringify(problemsOf(own).findings).slice(0, 400)}`);
    assert.equal(own.preview.refreshed, true, `the build with a Workspace config should land: ${own.preview.why}`);
    await assertServedDistIsVapor('with the Workspace\'s own config', starPage, own);
    // An icon that does not exist fails the bundle, and its tail names the import.
    // *Reds if a misspelt icon builds, or the tail does not say which import.*
    await write('src/App.vue', '<script setup lang="ts">\nimport Hosue from "~icons/lucide/hosue";\n</script>\n<template><Hosue /></template>\n');
    const misspelt = await buildNow();
    assert.ok(!bundleOk(misspelt), `a misspelt icon must fail the bundle, got ${JSON.stringify(misspelt.bundle).slice(0, 300)}`);
    // unplugin-icons names the icon by its collection and name: "Icon `lucide/hosue` not found".
    assert.ok(bundleTail(misspelt).includes('lucide/hosue'),
      `the bundle's tail must name the import: ${bundleTail(misspelt).slice(0, 600)}`);

    // ── A createApp the source check cannot see is refused from the bundle ─────────────────────
    // A local module re-exports `vue`, and `main.ts` mounts through it with `createApp`. Neither
    // file imports `createApp` from `vue`, so the source check refuses neither; the bundle then
    // holds Vue's virtual-DOM renderer, which the job refuses as `vdom-in-bundle`. A change to the
    // ontology rides the same build, so the row it would write shows the refusal skips the row too.
    // *Reds if the job does not read the bundle for the renderer, or writes the row under it.*
    const read = (path: string) =>
      client.lmz.callAsync('GALAXY', SCOPE, client.ctn<Galaxy>().readSource(path)) as Promise<string>;
    const seedMain = await read('src/main.ts');
    const seedTypes = await read('src/ontology/types.d.ts');
    await write('src/App.vue', '<script setup lang="ts"></script>\n<template><main>re-export</main></template>\n');
    await write('src/vue-reexport.ts', "export * from 'vue';\n");
    await write('src/main.ts', "import { createApp } from './vue-reexport';\nimport App from './App.vue';\n\ncreateApp(App).mount('#app');\n");
    await write('src/ontology/types.d.ts', `${seedTypes}\nexport interface ReexportProbe {\n  n: number;\n}\n`);
    const servedBefore = await (await fetch(`${starPage}/`)).text();
    // `preview: true` too, since a refusal is not the model's to wave through.
    const reexport = await buildNow({ preview: true });
    assert.ok(bundleOk(reexport), `the re-export build must bundle, since the source check refuses neither file: ${JSON.stringify(reexport.sourceCheck).slice(0, 600)} ${bundleTail(reexport).slice(0, 400)}`);
    const vdom = problemsOf(reexport).refusals;
    assert.ok(vdom.length > 0 && vdom.every((r) => /^\[vdom-in-bundle\] dist\/\S+\.js:1  \S/.test(r)),
      `the report must hold a vdom-in-bundle refusal naming each chunk, and nothing else: ${JSON.stringify(reexport.sourceCheck).slice(0, 800)}`);
    assert.deepEqual(reexport.ontology, { ran: false, why: SKIPPED_FOR_SOURCE_CHECK }, 'the refused build must write no ontology row');
    // *Reds if the landing reads the refusal after `preview`, or not at all.*
    assert.equal(reexport.preview.refreshed, false, `a refused build must land nothing, whatever preview says: ${JSON.stringify(reexport.preview)}`);
    assert.ok(reexport.preview.why.startsWith('refused by the source check ([vdom-in-bundle] dist/'),
      `the preview must say the refusal held it: ${reexport.preview.why}`);
    assert.equal(await (await fetch(`${starPage}/`)).text(), servedBefore, '.dev must still serve the build before the refused one');
    await write('src/main.ts', seedMain);
    await write('src/ontology/types.d.ts', seedTypes);

    // ── A broken source is refused as their code — never the container step: the source check
    //    cannot parse it, so the bundle never runs. Preview says why it did not refresh, and the
    //    last landed build serves throughout. (A bundle-step failure is the misspelt icon's limb.) ──
    await client.lmz.callAsync('GALAXY', SCOPE,
      client.ctn<Galaxy>().writeSource('src/App.vue', '<script setup>this is not vue</scr'));
    const bad = await buildNow();
    assert.ok(stepOk(bad.container),
      `a compile break must not fail the container step: ${JSON.stringify(bad.container).slice(0, 300)}`);
    const unparsable = problemsOf(bad).refusals;
    assert.ok(unparsable.some((r) => r.startsWith('[unparsable] src/App.vue:')),
      `a compile break is refused by the source check as unparsable, naming the file: ${JSON.stringify(bad.sourceCheck).slice(0, 400)}`);
    assert.deepEqual(bad.bundle, { ran: false, why: SKIPPED_FOR_SOURCE_CHECK }, 'a refused build never bundles');
    assert.equal(bad.preview.refreshed, false, 'a refused build can never refresh the preview');
    assert.ok(bad.preview.why.length > 0, 'a preview that did not refresh always says why');
    const stillServes = await fetch(`${starPage}/`);
    assert.equal(stillServes.status, 200, 'the last landed build must keep serving through a failed build');
    await client.lmz.callAsync('GALAXY', SCOPE, client.ctn<Galaxy>().writeSource('src/App.vue',
      '<script setup lang="ts"></script>\n<template><main>fixed</main></template>\n'));
    const fixed = await buildNow();
    assert.ok(bundleOk(fixed), `the fixed source should bundle, got ${JSON.stringify(fixed.bundle)}`);
    // The job reads vite's manifest to know which chunks this build wrote, then removes it, so no
    // page is served it. Mutation: drop the manifest's removal → it is in the list the Galaxy keeps.
    const listed = fixed.bundle.ran && fixed.bundle.ok ? fixed.bundle.files ?? [] : [];
    assert.ok(listed.length > 0 && !listed.some((f) => f.startsWith('.vite/')),
      `the build's file list names no .vite/ entry: ${JSON.stringify(listed)}`);
    // The report always says WHY it did not refresh (asserted above), so put it in the message —
    // `false !== true` alone cost a full 110 s re-run just to learn which gate refused.
    assert.equal(fixed.preview.refreshed, true,
      `a clean rebuild refreshes the preview by default — refused because: ${fixed.preview.why} ` +
      `(bundle=${JSON.stringify(fixed.bundle).slice(0, 200)}; typeCheck=${JSON.stringify(fixed.typeCheck).slice(0, 200)})`);
  } finally {
    driver.dispose();
  }
}
