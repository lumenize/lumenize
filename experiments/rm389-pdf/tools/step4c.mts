import { open, done, D } from './kit.mts';
import { execFileSync } from 'node:child_process';
const url = 'http://abby--dev.recipes.test-1226-pdfipzg85.lumenize.localhost:5174/?recipe=46d065fb-4d03-4ecd-9913-0433e44a2c1c&print=1';
const M = { top: '0.4in', bottom: '0.4in', left: '0.4in', right: '0.4in' };
const info = (f: string) => { const t = execFileSync('pdftotext', [f, '-']).toString(); const im = execFileSync('pdfimages', ['-list', f]).toString().trim().split('\n').length - 2; return `pages ${t.split('\f').length - 1} words ${t.split(/\s+/).length} images ${im} note ${/NOTEWORD/.test(t)}`; };
const css = (p: any, text: string) => p.evaluate((t: string) => { const s = new CSSStyleSheet(); s.replaceSync(t); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; }, text);
const imgs = (p: any) => p.evaluate(`JSON.stringify([...document.querySelectorAll('.print-page img')].map(i=>i.naturalWidth))`);
// A: which of the dialog's own limits cuts the print
const p = await open(url); const d = p.locator('dialog'); await d.getByLabel('My notes').waitFor(); await p.waitForTimeout(1500); await d.getByLabel('My notes').check();
console.log('dialog print styles', await (async () => { await p.emulateMedia({ media: 'print' }); const r = await p.evaluate(`(() => { const c = getComputedStyle(document.querySelector('dialog')); return [c.position, c.height, c.maxHeight, c.overflowY, c.display].join(' | '); })()`); await p.emulateMedia({ media: null }); return r; })());
const shot = async (n: string, o = {}) => { const f = `${D}/s/r4-${n}.pdf`; await p.pdf({ path: f, format: 'Letter', margin: M, preferCSSPageSize: true, ...o }); console.log(n, info(f)); };
await shot('as-built');
await css(p, '@media print { dialog.modal { height: auto !important; max-height: none !important; overflow: visible !important } }');
await shot('dialog-freed'); await shot('dialog-freed-landscape', { landscape: true });
await p.close();
// B: photos not yet near the viewport when the person prints
const q = await open(url, { width: 1100, height: 120 }); await q.locator('dialog').getByLabel('My notes').waitFor(); await q.waitForTimeout(2000);
console.log('short window, imgs', await imgs(q));
await q.pdf({ path: `${D}/s/r4-short.pdf`, format: 'Letter', margin: M }); console.log('short window print', info(`${D}/s/r4-short.pdf`));
await q.evaluate(`(async () => { for (const img of document.querySelectorAll('.print-page img')) { img.scrollIntoView(); for (let i = 0; i < 50 && !img.naturalWidth; i++) await new Promise((r) => setTimeout(r, 100)); } })()`);
console.log('after scroll-and-wait, imgs', await imgs(q));
await q.pdf({ path: `${D}/s/r4-waited.pdf`, format: 'Letter', margin: M }); console.log('waited print', info(`${D}/s/r4-waited.pdf`));
await q.close(); done();
