/**
 * What a chat draws from the Markdown of a post, element by element.
 *
 * In the `chromium` project, because the page it runs on has no Content-Security-Policy. An app's
 * own page would refuse the script and the picture that a hostile post holds even if this view let
 * them through, so only here can a test tell that the view itself does not.
 */
import { afterEach, describe, expect, it } from 'vitest';
import MarkdownView from '../../../../packages/ui/src/MarkdownView.vue';
import { mountAsApp, unmountAll } from './mount-as-app';

afterEach(() => { unmountAll(); });

const draw = (text: string): HTMLElement => mountAsApp(MarkdownView, { props: { text } }).host;
/** The tags in `host` in document order, each with the text it holds, but for what only lays them out. */
const elements = (host: HTMLElement): Array<[string, string]> => [...host.querySelectorAll('*')]
  .filter(({ tagName }) => !['DIV', 'SPAN'].includes(tagName))
  .map((element) => [element.tagName.toLowerCase(), element.textContent!.trim()]);

describe('the Markdown of a post', () => {
  // MUTATION, for each row: take the branch for its token out of `MarkdownTokens.vue`.
  it.each<[string, string, Array<[string, string]>]>([
    ['a heading', '## Dinners', [['h2', 'Dinners']]],
    ['emphasis', 'A **big** and *slow* and ~~old~~ `pot`', [['p', 'A big and slow and old pot'], ['strong', 'big'], ['em', 'slow'], ['del', 'old'], ['code', 'pot']]],
    ['a line break someone typed', 'one\ntwo', [['p', 'onetwo'], ['br', '']]],
    ['a list', '- eggs\n- **milk**', [['ul', 'eggsmilk'], ['li', 'eggs'], ['li', 'milk'], ['strong', 'milk']]],
    ['a list in a list', '1. eggs\n   - brown', [['ol', 'eggsbrown'], ['li', 'eggsbrown'], ['ul', 'brown'], ['li', 'brown']]],
    ['a task', '- [x] eggs', [['ul', 'eggs'], ['li', 'eggs'], ['input', '']]],
    ['a quoted block', '> Use *no* streaks.', [['blockquote', 'Use no streaks.'], ['p', 'Use no streaks.'], ['em', 'no']]],
    ['a fenced block whose label nothing draws', '```chart\nbar 1\n```', [['pre', 'bar 1'], ['code', 'bar 1']]],
    ['a table', '| Day | Dinner |\n|---|---|\n| Mon | *Pie* |', [
      ['table', 'DayDinnerMonPie'], ['thead', 'DayDinner'], ['tr', 'DayDinner'], ['th', 'Day'], ['th', 'Dinner'],
      ['tbody', 'MonPie'], ['tr', 'MonPie'], ['td', 'Mon'], ['td', 'Pie'], ['em', 'Pie'],
    ]],
    ['a rule', 'one\n\n---\n\ntwo', [['p', 'one'], ['hr', ''], ['p', 'two']]],
    ['characters HTML has names for', 'Bread & butter < 5 "and" \\*salt\\*', [['p', 'Bread & butter < 5 "and" *salt*']]],
  ])('draws %s', (_what, text, expected) => {
    expect(elements(draw(text))).toEqual(expected);
  });

  // MUTATION: draw nothing for a `def` token, and the bubble is empty while the agent reads the words.
  it('shows as text what Markdown would read as the definition of a link', () => {
    for (const text of ['[Sam]: yes', '[x]: a "hidden words"']) expect(draw(text).textContent).toBe(text);
  });

  // MUTATIONS, for each row: draw it however deep it goes. Leave out what sits in a table's cells.
  it.each<[string, string]>([
    ['two hundred quoted blocks', `${'>'.repeat(200)} deep`],
    ['more than `marked` can read', `${'>'.repeat(20_000)} deep`],
    ['emphasis in a table', `| a |\n|---|\n| ${'*a **b '.repeat(60)}deep${'***'.repeat(60)} |`],
  ])('shows a text as it was typed where it nests too deep: %s', (_what, text) => {
    const host = draw(text);
    expect(host.textContent).toBe(text);
    expect(elements(host)).toEqual([]);
  });

  it('draws what a person may well nest', () => {
    const host = draw(Array.from({ length: 10 }, (_, level) => `${'  '.repeat(level)}- level ${level}`).join('\n'));
    expect(host.querySelectorAll('ul')).toHaveLength(10);
  });

  it('starts a numbered list where the text does', () => {
    expect(draw('3. eggs').querySelector('ol')!.start).toBe(3);
  });

  // MUTATIONS: let any address through `addressOf`. Drop the `rel`.
  it('opens an https: or a mailto: address in a tab of its own, and shows any other as text', () => {
    const { children: [view] } = draw([
      '[the recipe](https://pies.example/apple)', '[Sue](mailto:sue@example.com)', '<https://pies.example/>',
      '[mine](javascript:window.hacked=1)', '[plain](http://pies.example/)', '[here](/settings)', '[data](data:text/html,hi)',
    ].join('\n\n'));
    const links = [...view!.querySelectorAll('a')];
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['the recipe', 'https://pies.example/apple'], ['Sue', 'mailto:sue@example.com'], ['https://pies.example/', 'https://pies.example/'],
    ]);
    for (const a of links) expect([a.target, a.rel]).toEqual(['_blank', 'noopener noreferrer']);
    for (const raw of ['[mine](javascript:window.hacked=1)', '[plain](http://pies.example/)', '[here](/settings)', '[data](data:text/html,hi)']) {
      expect(view!.textContent).toContain(raw);
    }
  });

  // MUTATIONS: draw an `html` token with `v-html`, and the picture's `onerror` sets the flag. Draw an
  // `image` token as an `img`.
  it('draws nothing a hostile post holds as part of the page', async () => {
    const page = window as { hacked?: unknown };
    delete page.hacked;
    const host = draw([
      '# Dinners', '- pie', '<script>window.hacked = "script"</script>', '<img src="/no-such-picture" onerror="window.hacked = \'onerror\'">',
      'inline <img src="/none" onerror="window.hacked = \'inline\'"> too', '[click](javascript:window.hacked="link")', '![a pie](https://pies.example/pie.png)',
    ].join('\n\n'));
    expect(host.textContent).toContain('<script>window.hacked = "script"</script>');
    expect(host.textContent).toContain('<img src="/no-such-picture" onerror=');
    expect(host.textContent).toContain('inline <img src="/none" onerror=');
    expect(host.querySelectorAll('img, script, a[href^="javascript"]')).toHaveLength(0);
    expect([...host.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['a pie', 'https://pies.example/pie.png']]);
    // A picture that fails to load says so within a few milliseconds of its `src`: this one shows it would.
    await new Promise<void>((resolve) => {
      const witness = document.createElement('img');
      witness.onerror = () => resolve();
      witness.src = '/no-such-picture-either';
    });
    expect(page.hacked).toBeUndefined();
  });
});
