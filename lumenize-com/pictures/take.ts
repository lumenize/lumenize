/**
 * Takes the home page's pictures of Lumenize Studio from Big Day, the wedding planner's app, running on
 * a local stack. `big-day.tgz` holds that app and its data. From the repo root:
 *
 *   npx tsx lumenize-com/pictures/take.ts --replace-local-data
 *
 * ⚠️ It puts Big Day's data where the local stack keeps its own, so the flag is required when any is
 * there. It writes the pictures into `public/img`. Rosie's picture, `rosie.webp`, is not one of them.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { bootDevStack, readDevVar } from '../../apps/nebula/harness/lib/harness';
import { launchChromium, bootStudioVite, signInByLetter } from '../../apps/nebula/harness/lib/browser';

/** The address Dana, who builds Big Day, signs in with. */
const DANA = 'test-50e42deb-54dc-4ef3-ba23-30350d21352f@lumenize-test.dev';
const TABS = ['me', 'betty', 'charlie'];
/** What the chat shows. Larry asked for these words to be written for the site (2026-12-29). */
const CHAT: [string, string[]][] = [
  ['Dana', ['Marcus and I have planned weddings for 20 years. We want an app we can sell to other planners. They’d see all their weddings, but a couple should only ever see their own.']],
  ['Lumenize', ['Each planner sees all their weddings, and each couple sees only their own. Got it.', 'Before I build: think of one real wedding. What do you keep track of, from the first call to the day itself?']],
  ['Dana', ['@Marcus, can you answer?']],
  ['Marcus', ['Sure. The date, the venue and how many guests.', 'Every vendor, what they cost, and whether we’ve booked them yet.', 'Then the to-do list. Some of it waits on us and some waits on the couple, like picking the menu. They always ask us what’s left, so they should see their part.', 'And the budget, because it changes every week.']],
];

const images = resolve(import.meta.dirname, '../public/img');
const data = resolve(import.meta.dirname, '../../apps/nebula/.wrangler/state');
if (existsSync(data) && !process.argv.includes('--replace-local-data')) {
  console.error(`There is local data at ${data}. Pass --replace-local-data to delete it.`);
  process.exit(2);
}
rmSync(data, { recursive: true, force: true });
mkdirSync(data, { recursive: true });
execFileSync('tar', ['-xzf', resolve(import.meta.dirname, 'big-day.tgz'), '-C', data]);

const stack = await bootDevStack({ withContainer: false, keepState: true });
const browser = await launchChromium();
const vite = await bootStudioVite(stack.baseUrl);
let failed = false;
try {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 860 }, deviceScaleFactor: 2 })).newPage();
  await signInByLetter(page, vite.viteBaseUrl, { email: DANA, testToken: readDevVar('TEST_TOKEN') });
  await page.waitForURL((u) => !u.pathname.includes('magic-link'), { timeout: 60_000 });
  await page.goto(`${vite.scopeUrl('danas-apps.big-day')}/`);
  await page.getByTestId('tab-charlie').waitFor({ timeout: 60_000 });
  await page.waitForTimeout(5000);

  const take = async (name: string, clip?: { x: number; y: number; width: number; height: number }) => {
    // A string, since a function tsx compiles gains a helper the page lacks.
    await page.evaluate(`(() => {
      const posts = [...document.querySelectorAll('[data-testid="chat-post"]:not([data-site])')];
      const list = posts[0].parentElement;
      list.querySelectorAll('[data-site]').forEach((e) => e.remove());
      const by = (who) => posts.find((e) => e.querySelector('[data-testid="chat-byline"]').textContent.trim() === who);
      const made = ${JSON.stringify(CHAT)}.map(([who, paragraphs]) => {
        const post = by(who).cloneNode(true);
        post.dataset.site = '1';
        post.style.display = '';
        const body = post.querySelector('.break-words');
        body.innerHTML = '';
        for (const text of paragraphs) { const p = document.createElement('p'); p.textContent = text; body.append(p); }
        return post;
      });
      for (const e of list.children) e.style.display = 'none';
      list.prepend(...made);
      list.scrollTop = 0;
      for (const n of document.querySelector('[data-testid="preview-address"]').childNodes)
        if (n.nodeType === 3) n.data = n.data.replace(/lumenize\\.localhost(:\\d+)?/, 'lumenize.dev');
      document.activeElement?.blur();
    })()`);
    await page.waitForTimeout(300);
    const file = resolve(images, `${name}.webp`);
    const { width, height } = await sharp(await page.screenshot({ clip })).webp({ quality: 88 }).toFile(file);
    console.log(name, width, height);
  };

  for (const tab of TABS) {
    await page.getByTestId(`tab-${tab}`).click();
    await page.waitForTimeout(3000);
    await page.mouse.move(900, 30);
    await take(`studio-${tab}`);
  }
  await take('chat', { x: 0, y: 52, width: 384, height: 706 });
  await page.setViewportSize({ width: 1200, height: 980 });
  await page.getByTestId('size-phone').click();
  for (const tab of TABS) {
    await page.getByTestId(`tab-${tab}`).click();
    await page.waitForTimeout(3000);
    const { x, y, width, height } = (await page.locator(`iframe[title="${tab === 'me' ? 'Preview' : `Preview as ${tab}`}"]`).boundingBox())!;
    await take(`app-${tab}-phone`, { x, y, width, height: Math.min(height, 740) });
  }
} catch (e) {
  failed = true;
  console.error('FAILED', e);
}
await browser.close();
await vite.close();
await stack.cleanup();
process.exit(failed ? 1 : 0);
