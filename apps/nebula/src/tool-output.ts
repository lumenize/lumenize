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
