import { open, done, D } from './kit.mts';
import { execFileSync } from 'node:child_process';
const url = 'http://abby--dev.recipes.test-1226-pdft09ez7.lumenize.localhost:5174/?recipe=0917608c-9917-404b-a945-bb784d107fe6&print=1';
const M = { top: '0.4in', bottom: '0.4in', left: '0.4in', right: '0.4in' };
const info = (f: string) => { const t = execFileSync('pdftotext', [f, '-']).toString(); const im = execFileSync('pdfimages', ['-list', f]).toString().trim().split('\n').length - 2; return `pages ${t.split('\f').length - 1} words ${t.split(/\s+/).length} images ${im}`; };
const imgs = (p: any) => p.evaluate(`JSON.stringify([...document.querySelectorAll('article img')].map(i=>[!!i.src, i.naturalWidth, Math.round(i.getBoundingClientRect().top)]))`);
// 1. a phone, nothing scrolled
const ph = await open(url, { width: 390, height: 664 });
await ph.getByLabel('My notes').waitFor(); await ph.waitForTimeout(2500);
console.log('phone, unscrolled: print button top', await ph.getByRole('button', { name: 'Print or save as PDF' }).evaluate((e: any) => Math.round(e.getBoundingClientRect().top)), 'imgs', await imgs(ph));
await ph.screenshot({ path: `${D}/r3-phone.png` });
await ph.pdf({ path: `${D}/r3-phone.pdf`, format: 'Letter', margin: M, preferCSSPageSize: true }); console.log(' ', info(`${D}/r3-phone.pdf`));
await ph.close();
// 2. paper sizes and margins, as built
const p = await open(url); await p.getByLabel('My notes').waitFor(); await p.waitForTimeout(2000);
const cases: [string, any][] = [['letter 0.4in', { format: 'Letter', margin: M }], ['A4 0.4in', { format: 'A4', margin: M }], ['letter no margins', { format: 'Letter' }], ['letter landscape', { format: 'Letter', landscape: true, margin: M }], ['A4 landscape', { format: 'A4', landscape: true, margin: M }]];
const go = async (tag: string) => { for (const [n, o] of cases) { const f = `${D}/s/${tag}-${n.replace(/\W+/g, '-')}.pdf`; await p.pdf({ path: f, preferCSSPageSize: true, ...o }); console.log(tag, n, info(f)); } };
await go('as-built');
// 3. the same with the grid turned off for print
await p.evaluate(`document.querySelector('main').parentElement.classList.add('print:block')`);
await p.evaluate(`(() => { const s = new CSSStyleSheet(); s.replaceSync('@media print { main { display:block } .print\\\\:block { display:block !important } h1,h2,dt { break-after: avoid } dl > div, li, img { break-inside: avoid } }'); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; })()`);
await go('grid-off');
done();
