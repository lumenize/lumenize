/**
 * What a PDF that Chromium printed holds. Nothing in this repo reads a PDF, and a person's own
 * `pdftotext` is no part of a test, so this reads the few parts of one that the test asks about.
 */
import { inflateSync } from 'node:zlib';

export interface PrintedPdf {
  pages: number;
  /** The text of every page with all white space taken out, since a PDF places each run by itself. */
  text: string;
  /** The width in pixels of each picture some page draws, in order, a picture drawn twice once. */
  pictureWidths: number[];
}

interface PdfObject { head: string; stream?: Buffer }

export function readPdf(bytes: Buffer): PrintedPdf {
  const raw = bytes.toString('latin1');
  const objects = new Map<string, PdfObject>();
  for (const found of raw.matchAll(/(?:^|\n)(\d+) 0 obj\n/g)) {
    const start = found.index + found[0].length;
    const end = raw.indexOf('endobj', start);
    const at = raw.indexOf('stream\n', start);
    if (at === -1 || at > end) { objects.set(found[1]!, { head: raw.slice(start, end) }); continue; }
    const head = raw.slice(start, at);
    const length = Number(/\/Length (\d+)/.exec(head)![1]);
    const from = at + 'stream\n'.length;
    const body = bytes.subarray(from, from + length);
    objects.set(found[1]!, { head, stream: /\/FlateDecode/.test(head) && !/\/Subtype \/Image/.test(head) ? inflateSync(body) : body });
  }
  const object = (id: string): PdfObject => {
    const found = objects.get(id);
    if (!found) throw new Error(`the PDF names object ${id} and holds none`);
    return found;
  };
  /** Each `/Name 12 0 R` in `text`. */
  const refs = (text: string) => [...text.matchAll(/\/(\w+) (\d+) 0 R/g)].map(([, name, id]) => ({ name: name!, id: id! }));

  /** What each code of the font `id` spells, from its ToUnicode table. */
  const lettersOf = (id: string): Map<string, string> => {
    const spells = new Map<string, string>();
    const table = /\/ToUnicode (\d+) 0 R/.exec(object(id).head);
    const text = table ? object(table[1]!).stream!.toString('latin1') : '';
    const spell = (hex: string) => String.fromCharCode(...hex.match(/.{4}/g)!.map((unit) => Number.parseInt(unit, 16)));
    for (const [, block] of text.matchAll(/beginbfchar\n([\s\S]*?)endbfchar/g)) {
      for (const [, code, to] of block!.matchAll(/<(\w+)> <(\w+)>/g)) spells.set(code!.toUpperCase(), spell(to!));
    }
    for (const [, block] of text.matchAll(/beginbfrange\n([\s\S]*?)endbfrange/g)) {
      for (const [, from, to, first] of block!.matchAll(/<(\w+)> <(\w+)> <(\w+)>/g)) {
        for (let i = 0; i <= Number.parseInt(to!, 16) - Number.parseInt(from!, 16); i++) {
          const code = (Number.parseInt(from!, 16) + i).toString(16).toUpperCase().padStart(from!.length, '0');
          spells.set(code, String.fromCharCode(Number.parseInt(first!, 16) + i));
        }
      }
    }
    return spells;
  };

  let text = '';
  const drawn = new Map<string, number>();
  /** Read one stream of drawing, with the fonts and pictures `resources` names for it. */
  const read = (stream: Buffer, resources: string): void => {
    const named = new Map(refs(resources).map(({ name, id }) => [name, id]));
    let font: Map<string, string> | undefined;
    for (const [, chosen, shows, draws] of stream.toString('latin1').matchAll(/\/(\w+) [\d.]+ Tf|((?:<\w*>|\[[^\]]*\]) ?T[jJ])|\/(\w+) Do/g)) {
      if (chosen) font = lettersOf(named.get(chosen)!);
      else if (shows) {
        for (const [, hex] of shows.matchAll(/<(\w*)>/g)) {
          const wide = [...font!.keys()][0]?.length ?? 4;
          for (const code of hex!.match(new RegExp(`.{${wide}}`, 'g')) ?? []) text += font!.get(code.toUpperCase()) ?? '�';
        }
      } else if (draws) {
        const id = named.get(draws)!;
        const { head, stream: inner } = object(id);
        if (/\/Subtype \/Image/.test(head)) drawn.set(id, Number(/\/Width (\d+)/.exec(head)![1]));
        else read(inner!, resourcesOf(head));
      }
    }
  };
  /** The fonts and pictures an object's `/Resources` name, written in it or in an object of their own. */
  const resourcesOf = (head: string): string => {
    const away = /\/Resources (\d+) 0 R/.exec(head);
    return away ? object(away[1]!).head : head.slice(head.indexOf('/Resources'));
  };

  const pages = [...objects.values()].filter(({ head }) => /\/Type \/Page\b(?!s)/.test(head));
  for (const { head } of pages) read(object(/\/Contents (\d+) 0 R/.exec(head)![1]!).stream!, resourcesOf(head));
  return { pages: pages.length, text: text.replace(/\s/g, ''), pictureWidths: [...drawn.values()] };
}
