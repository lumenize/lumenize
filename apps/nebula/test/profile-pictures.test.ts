/**
 * How the picture route tells what an upload is, from its first bytes. A pure function, so this is
 * the tier for it; the upload/serve round trip through real R2 is
 * `harness/scenarios/signup-to-first-app.ts` limb 8.
 */
import { describe, it, expect } from 'vitest';
import { sniffImage } from '../src/profile-pictures';

const png  = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const gif  = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0]);
const webp = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);

describe('sniffImage', () => {
  it('recognises the four served containers by magic bytes', () => {
    expect(sniffImage(png)).toEqual({ mime: 'image/png', ext: 'png' });
    expect(sniffImage(jpeg)).toEqual({ mime: 'image/jpeg', ext: 'jpg' });
    expect(sniffImage(gif)).toEqual({ mime: 'image/gif', ext: 'gif' });
    expect(sniffImage(webp)).toEqual({ mime: 'image/webp', ext: 'webp' });
  });
  it('refuses what it cannot identify — a header claiming image/png buys nothing', () => {
    expect(sniffImage(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeUndefined();
    expect(sniffImage(new TextEncoder().encode('%PDF-1.7'))).toBeUndefined();
    expect(sniffImage(new Uint8Array(0))).toBeUndefined();
    expect(sniffImage(png.slice(0, 7))).toBeUndefined(); // a truncated signature is not a signature
  });
});
