/** Where a long tool answer is cut. Pure, so it needs no running system. */
import { describe, it, expect } from 'vitest';
import { TOOL_OUTPUT_MAX_BYTES, clipOutput, firstBytes, readLines } from '../src/tool-output';

const bytesOf = (text: string) => new TextEncoder().encode(text);

describe('firstBytes', () => {
  // Mutation: decode the cut bytes without `stream` → a half character reads as U+FFFD.
  it('ends at a whole character', () => {
    expect([1, 2, 3, 4].map((max) => firstBytes(bytesOf('éé'), max))).toEqual(['', 'é', 'é', 'éé']);
  });
});

describe('clipOutput', () => {
  // Mutation: count characters in place of bytes → the second is not cut.
  it('answers a text at the limit whole, and one byte past it cut with its length', () => {
    const at = 'é'.repeat(TOOL_OUTPUT_MAX_BYTES / 2);
    expect(clipOutput(at, 'Less.')).toBe(at);
    expect(clipOutput(`${at}x`, 'Less.')).toBe(`${at}\n[cut: the first ${TOOL_OUTPUT_MAX_BYTES} of ${TOOL_OUTPUT_MAX_BYTES + 1} bytes. Less.]\n`);
  });
});

describe('readLines', () => {
  // Mutations: count from the line after the offset, or stop at the limit in place of past it → the
  // answer holds one line too many, or one too few.
  it('answers lines whose bytes fill the limit exactly, and names the next as the offset', () => {
    const half = `${'a'.repeat(TOOL_OUTPUT_MAX_BYTES / 2 - 1)}\n`;
    const text = `${half}${half}c\n`;
    expect(readLines(text, 'a.txt')).toBe(`${half}${half}[lines 1 to 2 of 3; read on with offset 3]`);
    expect(readLines(text, 'a.txt', 3)).toBe('c\n');
  });
});
