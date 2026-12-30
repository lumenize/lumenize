/** The contrast of every text a page shows, as the browser drew it. */
import type { Page } from 'playwright';

/** One text of a page that is too close to what it is drawn on. `needs` is WCAG 2 AA's. */
export interface FaintText { text: string; has: number; needs: number; where: string }

/**
 * Every text `page` shows now with less contrast than it needs, 4.5 to 1, or 3 for large text, and how
 * many it looked at. It reads each text's drawn color, with the opacity of whatever holds it, over the
 * backgrounds beneath. A disabled control is left out, as WCAG leaves it out, and so is a text over a
 * picture. A field's placeholder counts as a text.
 */
export async function faintTexts(page: Page): Promise<{ looked: number; faint: FaintText[] }> {
  // A string, not a function: tsx wraps a named arrow inside a function in `__name`, which the page does
  // not define.
  return await page.evaluate(`(() => {
    const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    canvas.canvas.width = canvas.canvas.height = 1;
    const read = (color) => {
      canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = color; canvas.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
      return { rgb: [r, g, b], a: a / 255 };
    };
    const over = (top, under, a) => top.map((n, i) => n * a + under[i] * (1 - a));
    const bright = (rgb) => { const [r, g, b] = rgb.map((n) => { n /= 255; return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const chain = (el) => { const all = []; for (let e = el; e; e = e.parentElement) all.push(e); return all; };
    const beneath = (el) => {
      let under = [255, 255, 255];
      if (matchMedia('(prefers-color-scheme: dark)').matches && getComputedStyle(document.documentElement).colorScheme.includes('dark')) under = [18, 18, 18];
      for (const e of chain(el).reverse()) {
        const style = getComputedStyle(e);
        // daisyUI lays a grain over a button, at no size where the theme asks for none.
        if (style.backgroundImage.includes('url(') && !/(^|, )0(%|px)/.test(style.backgroundSize)) return undefined;
        const { rgb, a } = read(style.backgroundColor);
        under = over(rgb, under, a);
      }
      return under;
    };
    const faint = [];
    let looked = 0;
    const look = (el, text, color, style) => {
      const under = beneath(el);
      if (!under) return;
      looked++;
      const { rgb, a } = read(color);
      const shown = over(rgb, under, a * chain(el).reduce((all, e) => all * Number(getComputedStyle(e).opacity), 1));
      const [hi, lo] = [bright(shown), bright(under)].sort((x, y) => y - x);
      const has = (hi + 0.05) / (lo + 0.05);
      const size = parseFloat(style.fontSize);
      const needs = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
      if (has < needs) faint.push({ text: text.trim().slice(0, 60), has: Math.round(has * 100) / 100, needs, where: el.tagName.toLowerCase() + '.' + el.className });
    };
    for (const el of document.querySelectorAll('body, body *')) {
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || el.closest(':disabled, [aria-disabled="true"], script, style')) continue;
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('');
      if (own.trim()) look(el, own, getComputedStyle(el).color, getComputedStyle(el));
      if (el.placeholder && !el.value) { const style = getComputedStyle(el, '::placeholder'); look(el, el.placeholder, style.color, style); }
    }
    return { looked, faint };
  })()`) as { looked: number; faint: FaintText[] };
}
