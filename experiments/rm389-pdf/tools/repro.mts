import { open, done, D } from './kit.mts';
const p = await open('http://abby--dev.recipes.test-1226-pdfipzg85.lumenize.localhost:5174/'); const t0 = Date.now(); const refusals: string[] = [];
const cdp = await p.context().newCDPSession(p); await cdp.send('Network.enable');
cdp.on('Network.webSocketFrameReceived', (e: any) => { const s = e.response.payloadData; const m = /The version of resource[^"\\]*holds no file[^"\\]*/.exec(s); if (m) refusals.push(m[0]); });
await p.reload(); 
await p.getByRole('button', { name: /Add a recipe/ }).first().click();
await p.getByLabel('Recipe title').fill('Repro soup'); await p.waitForTimeout(1500);
for (const f of ['cobbler.jpg', 'oven.jpg', 'r1-edit.png', 'cobbler.jpg']) {
  const before = refusals.length; const n = await p.locator('main img, img').count();
  await p.getByLabel('Add photos').setInputFiles(`${D}/${f}`);
  await p.waitForFunction((k) => document.querySelectorAll('img').length > k, n); await p.waitForTimeout(2500);
  console.log(f, 'refusals', refusals.length - before, 'pictures shown', await p.locator('img').evaluateAll((a: any[]) => a.filter((i) => i.naturalWidth > 0).length), '/', n + 1);
}
console.log(refusals[0]); await p.close(); done();
