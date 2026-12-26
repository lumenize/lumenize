/** The path of a picture the platform serves: which names the route takes, and which stored values a page shows. Pure functions over a string. */
import { describe, expect, it } from 'vitest';
import { isPictureKey, picturePath } from '../src/picture-path';

describe('isPictureKey', () => {
  const uuid = '3fa85f64-5717-4562-b3fc-2c963f66afa6';
  it('admits exactly {uuid}.{ext} for the served containers', () => {
    for (const ext of ['png', 'jpg', 'gif', 'webp']) expect(isPictureKey(`${uuid}.${ext}`)).toBe(true);
  });
  it('rejects anything that could name a different object', () => {
    expect(isPictureKey(`${uuid}.svg`)).toBe(false);
    expect(isPictureKey(`../${uuid}.png`)).toBe(false);
    expect(isPictureKey(`other/${uuid}.png`)).toBe(false);
    expect(isPictureKey(`${uuid}.png?x=1`)).toBe(false);
    expect(isPictureKey(`${uuid.toUpperCase()}.png`)).toBe(false); // the key is minted lowercase
    expect(isPictureKey('')).toBe(false);
  });
});

describe('picturePath', () => {
  const uuid = '3fa85f64-5717-4562-b3fc-2c963f66afa6';
  it('answers a path the picture route returned', () => {
    expect(picturePath(`/pictures/${uuid}.webp`)).toBe(`/pictures/${uuid}.webp`);
  });
  it('answers nothing for any other value, so no page renders it', () => {
    // `//ab.test/` is as long as `/pictures/`, so cutting the prefix's length off this URL leaves a
    // bare key. Mutation: drop the check of the prefix, and this row passes.
    expect(picturePath(`//ab.test/${uuid}.png`), 'an off-site host as long as the prefix').toBeUndefined();
    expect(picturePath(`https://pictures.example.invalid/${uuid}.png`)).toBeUndefined();
    expect(picturePath(`//pictures.example.invalid/pictures/${uuid}.png`)).toBeUndefined();
    expect(picturePath('data:image/png;base64,iVBORw0KGgo=')).toBeUndefined();
    expect(picturePath(`/other/${uuid}.png`)).toBeUndefined();
    expect(picturePath(`/pictures/../auth/${uuid}.png`)).toBeUndefined();
    expect(picturePath(undefined)).toBeUndefined();
    expect(picturePath(42)).toBeUndefined();
  });
});
