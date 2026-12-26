/** The most of one tool result's text the model is sent, in UTF-8 bytes. A turn's round keeps each
 *  result in one row of at most 8 MB, so about thirty of full length fit. */
export const TOOL_OUTPUT_MAX_BYTES = 256 * 1024;

/** How many matches a `grep` answers when the model names no `limit`. */
export const GREP_LIMIT = 1000;

/** `bytes` as text, whole or its first `max` bytes, ending at a whole character. */
export function firstBytes(bytes: Uint8Array, max: number): string {
  // `stream` holds back a character the cut split, where a plain decode would write U+FFFD for it.
  return new TextDecoder().decode(bytes.subarray(0, max), { stream: bytes.length > max });
}

/** `text` whole, or its first {@link TOOL_OUTPUT_MAX_BYTES} and a line with its full length and
 *  `advice`, how to ask for less. */
export function clipOutput(text: string, advice: string): string {
  // No character is more than three bytes per UTF-16 unit, so a short text needs no count.
  if (text.length * 3 <= TOOL_OUTPUT_MAX_BYTES) return text;
  const bytes = new TextEncoder().encode(text);
  if (bytes.length <= TOOL_OUTPUT_MAX_BYTES) return text;
  return `${firstBytes(bytes, TOOL_OUTPUT_MAX_BYTES)}\n[cut: the first ${TOOL_OUTPUT_MAX_BYTES} of ${bytes.length} bytes. ${advice}]\n`;
}

/**
 * A text file from line `offset`, counted from 1, as `read_file` answers it: whole lines, up to
 * {@link TOOL_OUTPUT_MAX_BYTES}, and then a line naming the offset to read on from. A line longer
 * than that by itself is cut inside, and the last line says so. An answer that reaches the file's
 * end has no such line, so the answers from each offset in turn are the file.
 */
export function readLines(text: string, path: string, offset = 1): string {
  const whole = text.length * 3 <= TOOL_OUTPUT_MAX_BYTES;
  if (offset === 1 && whole) return text;
  const lines = text.split(/(?<=\n)/);
  if (!Number.isInteger(offset) || offset < 1) throw new Error(`offset is a line number, counted from 1: ${offset}`);
  if (offset > lines.length) throw new Error(`offset ${offset} is past the end of ${path}, which has ${lines.length} lines`);
  const encoder = new TextEncoder();
  let bytes = 0;
  let next = offset - 1;
  for (; next < lines.length; next++) {
    bytes += encoder.encode(lines[next]).length;
    if (bytes > TOOL_OUTPUT_MAX_BYTES) break;
  }
  if (next === lines.length) return lines.slice(offset - 1).join('');
  const on = (line: number): string => (line <= lines.length ? `; read on with offset ${line}` : '');
  if (next >= offset) return `${lines.slice(offset - 1, next).join('')}[lines ${offset} to ${next} of ${lines.length}${on(next + 1)}]`;
  return `${firstBytes(encoder.encode(lines[next]), TOOL_OUTPUT_MAX_BYTES)}\n[line ${offset} of ${lines.length} is cut at ${TOOL_OUTPUT_MAX_BYTES} of its ${bytes} bytes${on(offset + 1)}]`;
}

/**
 * A value as the text a model reads, which is the one place a tool's result stops being the value
 * it is. JSON's own rendering turns a `Map`, a `Set` or an `Error` into `{}`, which a model reads
 * as an empty one, and throws on a cycle. So a `Map` is an array of its entries, a `Set` an array
 * of its members, an `Error` its name, message and own fields, a `bigint` its digits, a number
 * JSON has no word for its name (`"NaN"`), and an object met again inside itself `"[cycle]"`.
 * Plain data comes out exactly as `JSON.stringify` has it.
 */
export function modelText(value: unknown): string {
  const within = new Set<object>();
  const plain = (v: unknown): unknown => {
    if (typeof v === 'bigint') return v.toString();
    if (typeof v === 'number') return Number.isFinite(v) ? v : String(v);
    if (v === null || typeof v !== 'object') return v;
    if (within.has(v)) return '[cycle]';
    within.add(v);
    try {
      // What JSON itself asks first: a `Date` is its ISO string, a `URL` its href.
      const toJSON = (v as { toJSON?: unknown }).toJSON;
      if (typeof toJSON === 'function') return plain(toJSON.call(v));
      if (v instanceof Map) return [...v].map(([key, item]) => [plain(key), plain(item)]);
      if (v instanceof Set) return [...v].map(plain);
      if (Array.isArray(v)) return v.map(plain);
      const fields = Object.fromEntries(Object.entries(v).map(([key, item]) => [key, plain(item)]));
      return v instanceof Error ? { ...fields, name: v.name, message: v.message } : fields;
    } finally {
      within.delete(v);
    }
  };
  return JSON.stringify(plain(value)) ?? 'undefined';
}

/** The most a value a tool answers may add to the transcript, in characters of the text the model reads. */
export const RESULT_MAX_CHARS = 20_000;
/** The most of a thrown error's text a `run_in_tab` result keeps. */
export const RUN_ERROR_MAX_CHARS = 2_000;

/** What stands in for a value {@link clipValue} cut. */
export interface ClippedValue { clipped: true; text: string; note: string }

/**
 * `value` as a turn's record keeps it: whole, as the object it is, so a `Map` stays a `Map`
 * (ADR-002), and only the model's copy is text ({@link modelText}). One whose text runs past
 * {@link RESULT_MAX_CHARS} is replaced by the first characters of that text and a note, since a
 * value cannot be cut as text can. The note ends with `advice`, how to ask for less. What the
 * record keeps goes into every later round's request, and to every subscriber of the chat.
 */
export function clipValue<T>(value: T, advice: string): T | ClippedValue {
  return cutOf(value, advice) ?? value;
}

/** What stands in for `value` where it is too long, or `undefined`. */
function cutOf(value: unknown, advice: string): ClippedValue | undefined {
  const text = modelText(value);
  if (text.length <= RESULT_MAX_CHARS) return undefined;
  return {
    clipped: true, text: text.slice(0, RESULT_MAX_CHARS),
    note: `The value was ${text.length} characters as text and only the first ${RESULT_MAX_CHARS} are here. ${advice}`,
  };
}

/**
 * `value` for a tool that reads one value on from character `offset` of its text, as
 * {@link readLines} reads a file: whole where it fits, or up to {@link RESULT_MAX_CHARS} of that
 * text, with the offset to read on from. So the answers from each offset in turn are the value.
 */
export function valueFrom<T>(value: T, offset = 0): T | ClippedValue {
  const text = modelText(value);
  if (offset === 0 && text.length <= RESULT_MAX_CHARS) return value;
  if (!Number.isInteger(offset) || offset < 0 || offset >= text.length) {
    throw new Error(`offset counts characters from 0, and this has ${text.length} of them as text: ${offset}`);
  }
  const end = Math.min(offset + RESULT_MAX_CHARS, text.length);
  return {
    clipped: true, text: text.slice(offset, end),
    note: `These are characters ${offset} to ${end} of ${text.length} as text.${end < text.length ? ` Read on with offset ${end}.` : ''}`,
  };
}

/** A `run_in_tab` result as the record keeps it: its value as {@link clipValue} cuts it, and an
 *  error's text cut at {@link RUN_ERROR_MAX_CHARS}. */
export function clipRunResult(
  result: { ok: true; value: unknown } | { ok: false; error: string },
): { ok: true; value: unknown } | { ok: false; error: string } | ({ ok: true } & ClippedValue) {
  if (!result.ok) {
    return result.error.length <= RUN_ERROR_MAX_CHARS ? result
      : { ok: false, error: `${result.error.slice(0, RUN_ERROR_MAX_CHARS)}… (${result.error.length} characters in all)` };
  }
  return { ok: true, ...(cutOf(result.value, 'Return less.') ?? { value: result.value }) };
}
