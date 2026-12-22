/** What the person is looking at rides the URL, so a shared link lands on the same view. */

export function urlParam(name: string): string | null {
  return new URLSearchParams(location.search).get(name);
}

export function setUrlParams(next: Record<string, string | null>): void {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries(next)) {
    if (value === null) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  history.pushState(null, '', url);
}
