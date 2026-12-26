import { open, pdf, done, D } from './kit.mts';
const p = await open('http://abby--dev.recipes.test-1226-pdfotd4lj.lumenize.localhost:5174/?recipe=560321ee-9c7c-48f9-b0aa-9b06b44c8e1f');
await p.getByTestId('open-print').click();
const dlg = p.locator('dialog');
await dlg.getByLabel('My notes').waitFor();
await p.waitForTimeout(1500);
console.log('boxes', await dlg.getByRole('checkbox').evaluateAll((els) => els.map((e: any) => [e.parentElement.innerText.trim(), e.checked])));
await p.screenshot({ path: `${D}/r2-preview.png` });
const imgs = () => p.evaluate(`JSON.stringify([...document.querySelectorAll('.print-area img')].map(i=>[!!i.src, i.naturalWidth]))`);
console.log('imgs', await imgs());
mk: { await p.pdf({ path: `${D}/r2-none.pdf`, format: 'Letter', preferCSSPageSize: true }); }
await dlg.getByLabel('My notes').check(); await dlg.getByLabel('The place').check();
console.log('PREVIEW:', (await dlg.locator('.print-area').innerText()).replace(/\n+/g, ' / ').slice(-330));
await dlg.getByTestId('print-now').click();
console.log('prints', await p.evaluate(`JSON.stringify(window.__prints)`));
await pdf(p, `${D}/r2/print`);
console.log('imgs after', await imgs());
done();
