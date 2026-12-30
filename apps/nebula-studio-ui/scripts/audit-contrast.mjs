#!/usr/bin/env node
/**
 * Every color pair our pages draw one over the other MUST have enough contrast, in each of our themes:
 * 4.5 to 1 for text, and 3 to 1 for the edge of a control and the color that shows a state (WCAG 2 AA).
 *
 * It reads the `@plugin "daisyui/theme"` blocks, so a color changed there is checked with no page drawn.
 * The pairs are the ones daisyUI's classes and ours make. The faintest text we draw is at 70%, as
 * `opacity-70` or `text-base-content/70`. Run it after any change to a theme (`npm run audit:contrast`); exits 1 with the pairs
 * that fall short.
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const TEXT = 4.5, SHAPE = 3;

/** `oklch(97% 0.006 85)` as linear sRGB, each channel cut to what a screen can show. */
function linearOf(value) {
  const [, l, c, h] = /^oklch\(([\d.]+)%\s+([\d.]+)\s+([\d.]+)\)$/.exec(value) ?? (() => { throw new Error(`not an oklch color: ${value}`); })();
  const L = l / 100, a = c * Math.cos(h * Math.PI / 180), b = c * Math.sin(h * Math.PI / 180);
  const [x, y, z] = [L + 0.3963377774 * a + 0.2158037573 * b, L - 0.1055613458 * a - 0.0638541728 * b, L - 0.0894841775 * a - 1.291485548 * b].map((n) => n ** 3);
  return [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z]
    .map((n) => Math.min(1, Math.max(0, n)));
}
const encode = (n) => (n <= 0.0031308 ? 12.92 * n : 1.055 * n ** (1 / 2.4) - 0.055);
const decode = (n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4);
/** `top` drawn at `alpha` over `under`, mixed as a browser mixes it, in encoded sRGB. */
const over = (top, under, alpha) => top.map((n, i) => decode(encode(n) * alpha + encode(under[i]) * (1 - alpha)));
const lightness = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
export function contrast(a, b) {
  const [hi, lo] = [lightness(a), lightness(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Each theme in a stylesheet: its name, and its colors by the part after `--color-`. */
export function themesIn(css) {
  return [...css.matchAll(/@plugin "daisyui\/theme" \{([^}]*)\}/g)].map(([, body]) => ({
    name: /name:\s*"([^"]+)"/.exec(body)[1],
    colors: Object.fromEntries([...body.matchAll(/--color-([a-z0-9-]+):\s*([^;]+);/g)].map(([, key, value]) => [key, linearOf(value.trim())])),
  }));
}

const FILLED = ['primary', 'secondary', 'accent', 'neutral', 'info', 'success', 'warning', 'error'];
const PAPER = ['base-100', 'base-200'];
/** How strongly `base.css` draws the edge of a field, as a part of `base-content`. */
const edgeIn = (css) => Number(/--input-color:\s*color-mix\(in oklab, var\(--color-base-content\) (\d+)%/.exec(css)?.[1] ?? NaN) / 100;

export function shortfalls({ name, colors: c }, edge) {
  const pairs = [
    ...PAPER.flatMap((paper) => [
      [`text on ${paper}`, c['base-content'], c[paper], TEXT],
      [`text at 70% on ${paper}`, over(c['base-content'], c[paper], 0.7), c[paper], TEXT],
      ...['error', 'success', 'accent'].map((key) => [`${key} as text on ${paper}`, c[key], c[paper], TEXT]),
      [`a field's edge on ${paper}`, over(c['base-content'], c[paper], edge), c[paper], SHAPE],
    ]),
    ['text on base-300', c['base-content'], c['base-300'], TEXT],
    ...FILLED.map((key) => [`text on ${key}`, c[`${key}-content`], c[key], TEXT]),
    ['text on a post of mine', c['base-content'], c.secondary, TEXT],
  ];
  return pairs.map(([what, a, b, needs]) => ({ theme: name, what, needs, has: contrast(a, b) })).filter(({ has, needs }) => !(has >= needs));
}

const read = (path) => readFileSync(join(src, path), 'utf8');
const themes = [...themesIn(read('style.css')), ...themesIn(read('auth/style.css'))];
if (process.argv.includes('--selftest')) {
  const [white, black] = [linearOf('oklch(100% 0 0)'), linearOf('oklch(0% 0 0)')];
  if (Math.abs(contrast(white, black) - 21) > 0.01) throw new Error('white on black must be 21 to 1');
  // A pale grey as the text of a real theme, which must be caught.
  const faint = { name: 'faint', colors: { ...themes[0].colors, 'base-content': linearOf('oklch(80% 0 0)') } };
  if (!shortfalls(faint, 1).some(({ what }) => what === 'text on base-100')) throw new Error('faint text must fall short');
}
const short = themes.flatMap((theme) => shortfalls(theme, edgeIn(read('base.css'))));
for (const { theme, what, has, needs } of short) console.error(`✘ ${theme}: ${what} has ${has.toFixed(2)} to 1, and needs ${needs}`);
if (short.length) process.exit(1);
console.log(`✓ every pair has enough contrast in ${themes.map(({ name }) => name).join(', ')}`);
