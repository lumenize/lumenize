// Draws the real AppChat, over made-up posts, in the themes of three apps that run.mjs kept and in the boxes apps give it.
//
//   node experiments/studio-app-looks/chat.mjs <a name for the picture>
//
// The components are packages/ui's own. The store and the Client are stand-ins, so this shows the look and no behavior.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { build, loadConfigFromFile } from 'vite';
import { chromium } from 'playwright';

const HERE = new URL('.', import.meta.url).pathname, REPO = new URL('../../', import.meta.url).pathname, SCAFFOLD = `${REPO}apps/nebula/container/app/`;
const THEMES = (process.env.THEMES ?? 'varied-wishlist-0,varied-climbs-1,varied-papers-0').split(','), out = process.argv[2] ?? 'chat';
const FRONTEND = `${REPO}packages/resources/src/frontend-index.ts`;
const STORE = `
import { reactive } from 'vue';
import { APP_CHATS_NODE_ID, ROOT_NODE_ID, agentOfStar } from 'real-frontend';
const agent = agentOfStar('acme.app.dev'), at = (m) => '2026-12-28T18:0' + m + ':00.000Z';
const node = (slug, label, parents, subs, m) => ({ value: { slug, label, parents, grants: Object.fromEntries(subs.map((s) => [s, { permission: 'write', profileId: s }])) }, meta: { validFrom: at(m) } });
const post = (sub, content, m) => ({ value: { content }, meta: { validFrom: at(m), recordedClaims: { sub, profileId: sub } } });
const few = !new URLSearchParams(location.search).has('many');
const posts = { a: post('00000000-0000-4000-8000-00000000000a', 'What do I still need for Saturday?', 1), b: post(agent, 'Three things are still open on **your list**:\\n\\n- A cast-iron pan\\n- The wool blanket\\n- Tickets for the ferry, which sell out by Thursday', 2), c: post('00000000-0000-4000-8000-00000000000a', 'Add candles', 3), d: post(agent, 'Done. Candles are on the list.', 4) };
export const store = reactive({
  resources: { _OrgNode: { [ROOT_NODE_ID]: node('root', 'Root', [], ['00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000c'], 0), [APP_CHATS_NODE_ID]: node('chats', 'Chats', [ROOT_NODE_ID], [agent], 0), own: node('own', 'Chat', [APP_CHATS_NODE_ID], ['00000000-0000-4000-8000-00000000000a'], 1), two: node('two', 'Chat', [APP_CHATS_NODE_ID], ['00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000000b'], 2) }, _ChatMessage: few ? {} : posts },
  queryCurrent: () => ({ ids: few ? [] : Object.keys(posts), hasMore: false, readError: undefined }),
  lmz: { profiles: { '00000000-0000-4000-8000-00000000000a': { value: { nickname: 'Sally' } }, '00000000-0000-4000-8000-00000000000b': { value: { nickname: 'Sam' } }, '00000000-0000-4000-8000-00000000000c': { value: { nickname: 'Charlie' } }, [agent]: { value: { nickname: 'Basil' } } }, toasts: [] },
});
export const client = { claims: { sub: '00000000-0000-4000-8000-00000000000a', profileId: '00000000-0000-4000-8000-00000000000a', aud: 'acme.app.dev' }, at: () => ({ resources: { read: async () => undefined } }), onStreamChunk: () => () => {}, dropStreams() {}, resources: { files: {} }, chats: {} };`;
const APP = `<script setup lang="ts">import AppChat from '${REPO}packages/ui/src/AppChat.vue';</script>
<template><div class="flex flex-wrap items-start gap-6 bg-base-200 p-6">
  <aside class="h-[560px] w-96 border-l border-base-300 bg-base-100"><AppChat /></aside>
  <div class="card h-[560px] w-[820px] overflow-hidden border border-base-300 bg-base-100"><AppChat /></div></div></template>`;
const PLUGINS = (await loadConfigFromFile({ command: 'build', mode: 'production' }, `${SCAFFOLD}/vite.config.ts`)).config.plugins;
const browser = await chromium.launch(), shots = [];
for (const theme of THEMES) {
  const dir = `${HERE}dist/chat/${theme}/`; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); cpSync(SCAFFOLD, dir, { recursive: true }); cpSync(`${HERE}dist/apps/${theme}/src/style.css`, `${dir}src/style.css`); cpSync(`${HERE}dist/apps/${theme}/index.html`, `${dir}index.html`);
  writeFileSync(`${dir}src/style.css`, `${readFileSync(`${dir}src/style.css`, 'utf8')}\n@source "${REPO}packages/ui/src";\n`);
  writeFileSync(`${dir}src/stand-in.ts`, STORE); writeFileSync(`${dir}src/App.vue`, APP);
  writeFileSync(`${dir}src/frontend.ts`, `export * from 'real-frontend'; import { client } from './stand-in'; export const clientOf = () => client;`);
  writeFileSync(`${dir}src/main.ts`, `import { createVaporApp } from 'vue'; import './style.css'; import App from './App.vue'; import { store } from './stand-in'; import { LUMENIZE_STORE } from '${REPO}packages/ui/src/store-key'; const app = createVaporApp(App); app.provide(LUMENIZE_STORE, store); app.mount('#app');`);
  await build({ root: dir, base: './', logLevel: 'error', configFile: false, build: { outDir: `${dir}out`, emptyOutDir: true, minify: false, target: 'es2022' },
    resolve: { dedupe: ['vue'], alias: [{ find: 'real-frontend', replacement: FRONTEND }, { find: '@lumenize/resources/frontend', replacement: `${dir}src/frontend.ts` }] },
    plugins: PLUGINS });
  for (const q of ['many', '']) {
    const page = await browser.newPage({ viewport: { width: 1290, height: 610 } }); page.on('pageerror', (e) => console.log(theme, 'page error:', e.message));
    await page.route('http://app.test/**', (r) => r.fulfill({ path: `${dir}out${new URL(r.request().url()).pathname}` })); await page.goto(`http://app.test/index.html?${q}`, { waitUntil: 'networkidle' });
    const path = `${HERE}dist/chat/${theme}-${q || 'empty'}.png`; await page.screenshot({ path }); shots.push(path); await page.close();
  }
}
const sheet = await browser.newPage({ viewport: { width: 1300, height: 600 } });
await sheet.setContent(shots.filter((p, i) => i % 2 === 0 || i === 1).map((p) => `<img style="width:100%" src="data:image/png;base64,${readFileSync(p).toString('base64')}">`).join(''));
await sheet.screenshot({ path: `${HERE}dist/${out}.png`, fullPage: true }); await browser.close(); console.log(`dist/${out}.png`);
