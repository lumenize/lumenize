/** The most of one tool result's text the model is sent, in UTF-8 bytes. A turn's round keeps each
 *  result in one row of at most 8 MB, so about thirty of full length fit. */
export const TOOL_OUTPUT_MAX_BYTES = 256 * 1024;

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
