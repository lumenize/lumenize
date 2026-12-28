// Builds each app that run.mjs kept, over made-up data, and takes one contact sheet of them.
//
//   node experiments/studio-app-looks/render.mjs [<words a folder's name has to hold>]
//
// The app's own App.vue, style.css and index.html are built with the scaffold's plugins. `./nebula` and
// `@lumenize/ui` are stand-ins: a store that answers with made-up values for the types in the app's own
// ontology, and a plain chat box. So this shows the look, and proves nothing about whether an app works.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, cpSync, rmSync } from 'node:fs';
import { build, loadConfigFromFile } from 'vite';
import vue from '@vitejs/plugin-vue';
import Icons from 'unplugin-icons/vite';
import tailwindcss from '@tailwindcss/vite';
import swc from 'unplugin-swc';
import { chromium } from 'playwright';

const HERE = new URL('.', import.meta.url).pathname, APPS = `${HERE}dist/apps/`, SITES = `${HERE}dist/sites/`;
const SCAFFOLD = new URL('../../apps/nebula/container/app/', import.meta.url).pathname;
const names = readdirSync(APPS).filter((n) => n.includes(process.argv[2] ?? '') && existsSync(`${APPS}${n}/src/App.vue`)).sort();
const WORDS = { title: ['Hand-thrown mugs', 'Trail running shoes', 'A week in Lisbon', 'Cast-iron pan'], client: ['Harbor Cycles', "Rosa's Bakery", 'Fern & Fig Flowers', 'Corner Books'], paper: ['Bank statement', 'Receipts', 'Loan note', 'Payroll report'] };
// Each interface of the ontology, with four resources of it.
function dataOf(types) {
  const defs = Object.fromEntries([...types.matchAll(/export interface (\w+)[^{]*\{([\s\S]*?)\n\}/g)].map(([, name, body]) => [name, [...body.matchAll(/^\s*(\w+)\??:\s*([^;]+);/gm)].map(([, f, t]) => [f, t.trim()])]));
  const idOf = (t, i) => `${t}-${i}`, out = {};
  for (const [t, fields] of Object.entries(defs)) { out[t] = {}; for (let i = 0; i < 4; i++) { const value = {};
    for (const [f, type] of fields) { const base = type.replace(/\[\]$/, '').replace(/^Array<(.*)>$/, '$1');
      value[f] = defs[base] ? (base !== type ? [0, 1, 2, 3].map((k) => idOf(base, k)) : idOf(base, i % 2)) : /\[\]|Array/.test(type) ? [] : type === 'boolean' ? i % 3 === 1 : type === 'number' ? i + 2 : /At$|date|due/i.test(f) ? '2026-12-1' + i + 'T12:00:00.000Z' : /id$/i.test(f) ? idOf(Object.keys(defs).find((d) => f.toLowerCase().startsWith(d.toLowerCase())) ?? t, i % 2) : /^'/.test(type) ? type.split('|')[0].replace(/'/g, '').trim() : (/client|customer/i.test(t) ? WORDS.client : /paper|doc|item/i.test(t) && 'Client' in defs ? WORDS.paper : WORDS.title)[i]; }
    out[t][idOf(t, i)] = { value, meta: { typeName: t, nodeId: 'n', validFrom: `2026-12-1${i}T12:00:00.000Z` } }; } }
  return out;
}
const NEBULA = (data) => `
const any = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : any()), apply: () => any() });
const data = ${JSON.stringify(data)};
const list = ({ typeName }) => ({ ids: Object.keys(data[typeName] ?? {}), hasMore: false, readError: undefined, ready: Promise.resolve(), dispose() {} });
export const store = { resources: new Proxy(data, { get: (d, t) => d[t] ?? {} }), queryCurrent: (q) => list(typeof q === 'function' ? q() : q), queryLatest: list, lmz: { profiles: {}, connection: { state: 'connected' }, toasts: [] } };
export const client = { claims: { sub: 'me', profileId: 'p' }, resources: { permissionAt: () => 'admin', transaction: async () => ({}), read: async () => undefined }, orgTree: { ensureNode: async () => {} }, chats: any() };
export const ready = Promise.resolve();`;
const CHAT = `<script setup lang="ts">defineProps<{ chat?: string }>(); defineEmits(['update:chat']);</script>
<template><section class="flex h-full min-h-80 w-full flex-col gap-2 p-2"><h2 class="font-semibold">Assistant</h2><div class="flex-1"><div class="chat chat-start"><div class="chat-bubble">Hello. Ask me about this app.</div></div></div><textarea class="textarea w-full" placeholder="Write a message"></textarea></section></template>`;
// The lines the build adds ahead of an app's `src/style.css`.
const APP_STYLES = (await loadConfigFromFile({ command: 'build', mode: 'production' }, `${SCAFFOLD}/vite.config.ts`)).config.plugins.find((p) => p.name === 'lumenize-app-styles');
async function site(name) {
  const dir = `${SITES}${name}/`; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  cpSync(SCAFFOLD, dir, { recursive: true }); cpSync(APPS + name, dir, { recursive: true });
  writeFileSync(`${dir}src/nebula.ts`, NEBULA(dataOf(readFileSync(`${dir}src/ontology/types.d.ts`, 'utf8'))));
  writeFileSync(`${dir}src/AppChat.vue`, CHAT);
  writeFileSync(`${dir}src/ui.ts`, `export { default as AppChat } from './AppChat.vue'; const None = { render: () => null }; export { default as Modal } from './AppChat.vue'; export const FileImage = None, FileLink = None; export const createLumenizeUi = () => ({ install() {} }); export const loadFileImages = async () => {};`);
  await build({ root: dir, base: './', logLevel: 'error', configFile: false, build: { outDir: `${dir}out`, emptyOutDir: true, minify: false },
    resolve: { alias: { '@lumenize/ui': `${dir}src/ui.ts` } }, plugins: [APP_STYLES, swc.vite({ tsconfigFile: false, include: /\.ts$/, exclude: [], jsc: { parser: { syntax: 'typescript', decorators: true }, transform: { decoratorVersion: '2022-03' }, target: 'es2022' } }), vue({ features: { vapor: true } }), Icons({ compiler: 'vue-vapor' }), tailwindcss()] });
}
const failed = {}; let next = 0;
await Promise.all([0, 1, 2, 3].map(async () => { while (next < names.length) { const n = names[next++]; await site(n).catch((e) => { failed[n] = e.message.slice(0, 200); }); } }));
const browser = await chromium.launch(); const shots = [];
const page0 = await browser.newContext({ viewport: { width: 1180, height: 760 } });
await page0.route('http://app.test/**', (r) => { const f = SITES + decodeURIComponent(new URL(r.request().url()).pathname.slice(1)); return existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: '' }); });
await Promise.all(names.filter((n) => !failed[n]).map(async (n) => { const p = await page0.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); await p.goto(`http://app.test/${n}/out/index.html`, { waitUntil: 'networkidle' }).catch((e) => errs.push(e.message)); await p.screenshot({ path: `${SITES}${n}.png` }); if (errs.length) failed[n] = `page: ${errs[0].slice(0, 160)}`; shots.push(n); await p.close(); }));
const sheet = await browser.newPage({ viewport: { width: 1900, height: 600 } });
await sheet.setContent(`<body style="margin:8px;font:14px sans-serif;display:grid;grid-template-columns:repeat(${process.env.COLS ?? 4},1fr);gap:10px">${shots.sort().map((n) => `<div>${n}<img style="width:100%;border:1px solid #999" src="data:image/png;base64,${readFileSync(`${SITES}${n}.png`).toString('base64')}"></div>`).join('')}</body>`);
await sheet.screenshot({ path: `${HERE}dist/sheet.png`, fullPage: true }); await browser.close();
console.log(`${shots.length} drawn`, failed);
