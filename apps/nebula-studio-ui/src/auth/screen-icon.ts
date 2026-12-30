/**
 * The icon a platform page shows in the browser's tab. A built app's own people meet some of these pages,
 * and to them the app is its maker's, so a page they open from it shows the app's picture. Where the app
 * has none, or the page cannot tell where they came from, it shows no icon rather than our mark.
 */
import { picturePath } from '@lumenize/resources/client';
import { hostOf, openedFrom, pageQuery } from '../view-state';
import lumenizeMark from '../lumenize-mark.svg';
import { setPageIcon } from '../page-icon';
import { screenIcon, type AuthScreen } from './routes';

/** The picture of the app whose page `url` is, which that page's host names in the `Link` header of its answer. */
async function appPicture(url: string): Promise<string | undefined> {
  try {
    const { headers } = await fetch(new URL('/', url), { method: 'HEAD', credentials: 'omit', cache: 'no-store' });
    return picturePath(/<([^>]+)>; rel="icon"/.exec(headers.get('Link') ?? '')?.[1]);
  } catch {
    return undefined;
  }
}

/** Show the icon of `screen` in this page's tab. */
export async function showScreenIcon(screen: AuthScreen['screen']): Promise<void> {
  const url = screen === 'login' ? pageQuery('login', 'return_to') : openedFrom();
  const shows = screenIcon(screen, url ? hostOf(url) : undefined);
  const icon = shows === 'mark' ? lumenizeMark : shows === 'app' ? await appPicture(url!) : undefined;
  if (icon) setPageIcon(icon);
}
