/**
 * How text that a person chose goes into what a model reads. A turn runs each call under the claims of
 * whoever wrote the post it names, so no text may look like a line of ours: a line that seems to be
 * another person's post would have the model act as that person.
 */

/** Every character, or pair, that a model may read as the end of a line. */
const LINE_BREAK = /\r\n?|[\n\v\f\u0085\u2028\u2029]/g;

/** `text` on one line, for a name in a list or a heading. */
export const oneLine = (text: string): string => text.replaceAll(LINE_BREAK, ' ');

/** `text` with each line after its first set in, for a post in a list of them. */
export const setIn = (text: string): string => text.replaceAll(LINE_BREAK, '\n  ');

/** `value` as JSON on one line, for a post or a quotation. `JSON.stringify` leaves some line breaks as
 *  they are, and each of those is escaped here too. */
export const asJson = (value: unknown): string =>
  JSON.stringify(value).replaceAll(/[\u0085\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** `text` in a fence no line of it can close. */
export function fenced(text: string, language = ''): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}${language}\n${text}\n${fence}`;
}
