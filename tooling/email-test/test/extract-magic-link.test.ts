/**
 * Which link `extractMagicLink` takes out of a letter: the one that carries a token, whichever page
 * it opens. The `/live` scenarios follow what this returns, so a letter it cannot read stops them all.
 */
import { describe, it, expect } from 'vitest';
import { extractMagicLink } from '../src/client';

const letter = (...hrefs: string[]) => ({
  subject: 'A letter', html: hrefs.map((href) => `<p><a href="${href}" style="color:#fff">Go</a></p>`).join('\n'),
}) as Parameters<typeof extractMagicLink>[0];

describe('extractMagicLink', () => {
  it.each([
    ['a sign-in link', 'https://platform.lumenize.dev/auth/magic-link?token=abc'],
    ['a signup link', 'https://platform.lumenize.dev/auth/signup?token=abc'],
    ["`@lumenize/auth`'s link", 'https://app.example.com/auth/magic-link?one_time_token=abc'],
  ])('finds %s among a letter\'s others', (_what, link) => {
    expect(extractMagicLink(letter('https://platform.lumenize.dev/auth/login', link))).toBe(link);
  });

  it('takes the link the letter is for, never the one that reports it, though both carry the token', () => {
    const report = 'https://platform.lumenize.dev/auth/report?token=abc';
    const link = 'https://platform.lumenize.dev/auth/signup?token=abc';
    expect(extractMagicLink(letter(report, link))).toBe(link);
    expect(() => extractMagicLink(letter(report))).toThrow('No magic link found in email HTML.');
  });

  it('takes no link to the signup page that carries no token', () => {
    expect(() => extractMagicLink(letter('https://platform.lumenize.dev/auth/signup'))).toThrow('No magic link found in email HTML. Subject: "A letter"');
  });
});
