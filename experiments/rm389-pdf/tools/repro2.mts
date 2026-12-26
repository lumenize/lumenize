import { open, done, D } from './kit.mts';
const p = await open('http://abby--dev.recipes.test-1226-pdfipzg85.lumenize.localhost:5174/'); let refusals = 0;
const cdp = await p.context().newCDPSession(p); await cdp.send('Network.enable');
cdp.on('Network.webSocketFrameReceived', (e: any) => { if (/holds no file/.test(e.response.payloadData)) refusals++; });
await p.reload(); const tally: Record<string, number[]> = {};
for (let i = 0; i < 8; i++) {
  await p.goto('http://abby--dev.recipes.test-1226-pdfipzg85.lumenize.localhost:5174/'); await p.getByRole('button', { name: /Add a recipe/ }).first().click();
  await p.getByLabel('Recipe title').fill('Repro ' + i); await p.waitForTimeout(1200);
  const f = i % 2 ? 'r2/print-2.png' : 'cobbler.jpg'; const b = refusals;
  await p.getByLabel('Add photos').setInputFiles(`${D}/${f}`);
  await p.waitForFunction(() => [...document.querySelectorAll('img')].some((i) => i.naturalWidth > 0)); await p.waitForTimeout(500);
  (tally[f] ??= []).push(refusals - b);
}
console.log('refusals per add', JSON.stringify(tally)); await p.close(); done();
