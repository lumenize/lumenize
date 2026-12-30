#!/usr/bin/env node
/**
 * Two checks on every URL Studio's source touches or spells (`.claude/rules/ui-routing.md`,
 * ADR-017). It exits 1 with the offenders; `npm run audit:urls`.
 *
 *  - **Who touches the URL.** `src/view-state.ts` is the ONLY file that may touch `location` or
 *    `history` or listen for `popstate`. Everything else reads `viewState` and calls `navigate` or
 *    `leaveTo`.
 *  - **How a link names a page.** A page of ours is declared once, in Mesh's `PLATFORM_PAGES` or in
 *    `src/scope-pages.ts`, and a link names it: `platformUrl('login')`. A path written as text where a
 *    link goes fails, whether or not a page is declared there, and so does an address on our own
 *    domain. A link goes in an `href`, in an argument of `leaveTo`, `platformUrl` or `scopeUrl`, and in
 *    a move of `location`. The compiler refuses the wrong name in code and cannot see text in a
 *    template. This check reads Studio's source and the files in `LINKS_ONLY`. A `fetch` to a route is
 *    no link, and is not read.
 *
 * `--selftest` feeds the second check a path in each place a link goes, and exits 1 on a surprise.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ONLY = join(root, 'src', 'view-state.ts');
/**
 * The files outside Studio that send a person to a page of ours: the one page the Worker draws
 * itself, and the client's moves to sign in and out. Read for links, not for who touches the URL.
 */
const LINKS_ONLY = [
  'apps/nebula/src/serve.ts', 'packages/mesh/src/mesh-client.ts', 'packages/resources/src/frontend/create-nebula-client.ts',
].map((f) => join(root, '..', '..', f));
const PATTERN = /\b(?:window\.)?(?:location|history)\.(?:pathname|search|hash|href|host|hostname|origin|protocol|port|assign|replace|reload|pushState|replaceState|back|forward|go)\b|\bdocument\.referrer\b|['"](?:popstate|hashchange)['"]/;

/** A path from the root, where some text or a `${…}` ends, or a whole address on our own domain. */
const WRITTEN = /(?:^|["'`}])\/|https?:\/\/[^\s"'`]*\blumenize(?:-test)?\.dev\b/;

/** The arguments of the call whose `(` is at `open`, by counting brackets. */
function argumentsAt(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return text.slice(open + 1, i);
  }
  return text.slice(open + 1);
}

/** Every place in `text` that holds a link: where it starts, and what it holds. */
function* links(text) {
  for (const m of text.matchAll(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) yield { at: m.index, holds: m[1] ?? m[2] ?? m[3] };
  for (const m of text.matchAll(/\b(?:leaveTo|platformUrl|scopeUrl|location\.assign|location\.replace)\(/g)) {
    yield { at: m.index, holds: argumentsAt(text, m.index + m[0].length - 1) };
  }
  for (const m of text.matchAll(/\blocation(?:\.href)?\s*=(?!=)\s*([^;\n]*)/g)) yield { at: m.index, holds: m[1] };
}

/** The lines of `text` where a link is written as text. */
function pathsWrittenAsText(text) {
  const hits = new Set();
  for (const { at, holds } of links(text)) {
    if (WRITTEN.test(holds)) hits.add(text.slice(0, at).split('\n').length);
  }
  return [...hits].sort((a, b) => a - b);
}

function* files(dir) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) yield* files(p); else if (/\.(ts|vue)$/.test(p)) yield p;
  }
}

function selftest() {
  const cases = [
    ['a path in a template', '<a class="btn" href="/auth/login">Sign in</a>', true],
    ['a path in code', "leaveTo('/auth/logout');", true],
    ['a path in one arm of a choice', 'leaveTo(platformUrl(everywhere ? "/auth/logout?everywhere=1" : "/auth/logout"));', true],
    ["a path in the Worker's own HTML", '<a href="${platformOrigin}/home" data-testid="menu-home">Home</a>', true],
    ['the root, which is a page too', "leaveTo(platformUrl('/'));", true],
    ['a dialog over the root', "leaveTo(scopeUrl(m.scope, '/?app'));", true],
    ['a template literal in a bound href', '<a :href="`${origin}/auth/emails`">Emails</a>', true],
    ['a path chosen inside the Worker\'s own HTML', `<a href="\${all ? '/auth/logout' : next}">Log out</a>`, true],
    ['a path after an expression with braces of its own', '<a href="${origin({ kind: 1 })}/home">Home</a>', true],
    ['a path with its query added', 'leaveTo(`/auth/logout${all ? "?everywhere=1" : ""}`);', true],
    ["a client's own move", 'window.location.assign(`${platformOrigin}/auth/login`);', true],
    ['a call over several lines', "leaveTo(\n  platformUrl(\n    '/auth/login',\n  ),\n);", true],
    ['a path that holds a value', 'leaveTo(`${origin}/setup/${app}`);', true],
    ['a page nobody declared', '<a href="/auth/sign-up">Sign up</a>', true],
    ['a page nobody declared, in code', "leaveTo('/account');", true],
    ['a path with no quotes around it', '<a href=/auth/login>Sign in</a>', true],
    ['a whole address of ours', '<a href="https://platform.lumenize.dev/auth/login">Sign in</a>', true],
    ["an app's whole address, on the test domain", 'leaveTo(`https://${app}.acme.lumenize-test.dev`);', true],
    ["a client's move that leaves no way back", "window.location.replace('/auth/login');", true],
    ["a client's move by assignment", 'window.location.href = `${platformOrigin}/auth/login`;', true],
    ['a page named', `<a :href="platformUrl('login')">Sign in</a>`, false],
    ['a page named with its value', "leaveTo(scopeUrl(account, { page: 'setup', app }));", false],
    ['a dialog named', "leaveTo(scopeUrl(m.scope, { dialog: 'app' }));", false],
    ['a page the server named', 'leaveTo(redirect);', false],
    ['a POST to a route', "await fetch('/auth/logout', { method: 'POST' });", false],
    ['a page named in a move by assignment', "window.location.href = platformPageUrl(platformOrigin, 'login');", false],
    ['a place on the page', '<a href="#top">Top</a>', false],
    ['an email address', '<a href="mailto:support@lumenize.io">Write to us</a>', false],
    ["another site's root", '<a href="https://www.cloudflare.com/">Cloudflare</a>', false],
  ];
  let surprises = 0;
  for (const [label, text, refused] of cases) {
    const got = pathsWrittenAsText(text).length > 0;
    if (got !== refused) surprises++;
    console.log(`  ${got === refused ? '✓' : '✘'} ${label} ${refused ? 'fails' : 'passes'}`);
  }
  console.log(surprises ? `audit:urls selftest: ${surprises} surprise(s)` : `audit:urls selftest: ${cases.length} cases passed`);
  process.exit(surprises ? 1 : 0);
}

if (process.argv.includes('--selftest')) selftest();

const touches = [];
const paths = [];
for (const f of [...files(join(root, 'src')), ...LINKS_ONLY]) {
  const text = readFileSync(f, 'utf8');
  const lines = text.split('\n');
  const at = (i) => `${relative(root, f)}:${i + 1}: ${lines[i].trim()}`;
  if (f !== ONLY && !LINKS_ONLY.includes(f)) lines.forEach((line, i) => { if (PATTERN.test(line)) touches.push(at(i)); });
  for (const line of pathsWrittenAsText(text)) paths.push(at(line - 1));
}
if (touches.length) console.error(`✘ ${touches.length} URL read/write(s) outside src/view-state.ts:\n  ${touches.join('\n  ')}`);
if (paths.length) console.error(`✘ ${paths.length} link(s) are written as text; name the page instead, as platformUrl('login') does:\n  ${paths.join('\n  ')}`);
if (touches.length || paths.length) process.exit(1);
console.log('✓ the URL is read and written only in src/view-state.ts, and every link names its page');
