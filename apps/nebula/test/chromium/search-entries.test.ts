/**
 * coding-your-ui.md § Search a list by keyword — the component the section shows,
 * `search/SearchEntries.vue`, which the section's block matches whole, mounted in real chromium over a
 * real Star.
 *
 * In the `chromium` project because the word the person types rides the page's URL.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from '@vitest/browser/context';
import { createVaporApp } from 'vue';
import { createNebulaClient, ROOT_NODE_ID, type FactoryResult } from '@lumenize/resources/frontend';
import { OntologyAdminClient } from './ontology-admin';
import { pageEndpoints } from './factory-harness';
import { useNebula } from './search/nebula';
import { ENTRIES_NODE_ID } from './search/ontology';
import SearchEntries from './search/SearchEntries.vue';

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

const entry = (title: string, value: { ingredients?: string[]; steps?: string[]; note?: string } = {}) =>
  ({ op: 'create' as const, typeName: 'Entry', nodeId: ENTRIES_NODE_ID, value: { title, ingredients: [], steps: [], ...value } });

/** The page's own client and store, with `entries` stored at a node of their own. */
async function setUp(entries: Record<string, ReturnType<typeof entry>>): Promise<FactoryResult> {
  const { baseUrl, platformOrigin } = pageEndpoints();
  const admin = new OntologyAdminClient({ baseUrl, platformOrigin, ontologyVersion: 'v1' });
  cleanups.push(() => admin[Symbol.dispose]());
  await vi.waitFor(() => expect(admin.connectionState).toBe('connected'), { timeout: 15000 });
  admin.installOntology();
  await vi.waitFor(() => expect(admin.callCompleted).toBe(true), { timeout: 10000 });
  const page = createNebulaClient({ baseUrl, platformOrigin, ontologyVersion: 'v1', onShouldRefreshUI: () => {} });
  cleanups.push(() => page.dispose());
  await page.ready;
  useNebula(page);
  await page.client.orgTree.ensureNode(ENTRIES_NODE_ID, ROOT_NODE_ID, `entries-${ENTRIES_NODE_ID.slice(0, 8)}`, 'Entries');
  await page.client.resources.transaction(entries);
  return page;
}

/** The component at `?q=<word>`, and every Error it threw while it drew. */
function mount(word?: string) {
  const url = new URL(location.href);
  if (word) url.searchParams.set('q', word);
  else url.searchParams.delete('q');
  history.replaceState(null, '', url);
  const host = document.createElement('div');
  host.id = `search-${crypto.randomUUID()}`;
  document.body.appendChild(host);
  const app = createVaporApp(SearchEntries);
  const thrown: unknown[] = [];
  app.config.errorHandler = (error) => { thrown.push(error); };
  app.mount(`#${host.id}`);
  cleanups.push(() => { app.unmount(); host.remove(); });
  return {
    thrown,
    box: host.querySelector('input')!,
    says: () => host.querySelector('p')?.textContent,
    titles: () => [...host.querySelectorAll('li')].map((li) => li.textContent).sort(),
  };
}

describe('coding-your-ui § Search a list by keyword', () => {
  // MUTATIONS: leave any one field out of an entry's text. Leave out either `toLowerCase`, or the
  // `trim`. Say "0 found" while the entries load. Leave the word out of the URL, or read none from it.
  // Leave out the `popstate` listener.
  // Read the entry of an id the list no longer holds, and the delete throws.
  it('finds an entry by a word in any of its fields, and keeps the word in the URL', async () => {
    const soup = crypto.randomUUID();
    const page = await setUp({
      [crypto.randomUUID()]: entry('Peach pie', { ingredients: ['Six of them'], steps: ['Bake it.'] }),
      [crypto.randomUUID()]: entry('Summer tart', { ingredients: ['4 PEACHES'], note: 'For Ruth' }),
      [crypto.randomUUID()]: entry('Cobbler', { steps: ['Lay the peach slices out.'] }),
      [soup]: entry('Leek soup', { note: 'For Ruth, who dislikes a peach' }),
      [crypto.randomUUID()]: entry('Bread'),
    });
    const list = mount('ruth');
    expect(list.says()).toBe('Loading entries…');
    await vi.waitFor(() => { expect(list.titles()).toEqual(['Leek soup', 'Summer tart']); });
    expect(list.box.value).toBe('ruth');

    await userEvent.fill(list.box, ' Peach ');
    await vi.waitFor(() => { expect(list.titles()).toEqual(['Cobbler', 'Leek soup', 'Peach pie', 'Summer tart']); });
    expect(new URLSearchParams(location.search).get('q')).toBe(' Peach ');
    await page.client.resources.transaction({ [soup]: { op: 'delete', typeName: 'Entry' } });
    await vi.waitFor(() => { expect(list.titles()).toEqual(['Cobbler', 'Peach pie', 'Summer tart']); });

    history.pushState(null, '', location.href); // something else on the page moves on
    await userEvent.fill(list.box, 'bread');
    await vi.waitFor(() => { expect(list.titles()).toEqual(['Bread']); });
    history.back();
    await vi.waitFor(() => { expect(list.box.value).toBe(' Peach '); });

    await userEvent.fill(list.box, 'undefined'); // most entries have no note
    await vi.waitFor(() => { expect(list.says()).toBe('0 found'); });
    await userEvent.clear(list.box);
    await vi.waitFor(() => { expect(list.says()).toBe('4 found'); });
    expect(new URLSearchParams(location.search).has('q')).toBe(false);
    expect(list.thrown).toEqual([]);
  });

  // MUTATION: show every match.
  it('shows the first 50 matches, and says how many there are', async () => {
    await setUp(Object.fromEntries(Array.from({ length: 51 }, (_, i) => [crypto.randomUUID(), entry(`Jam ${i}`)])));
    const list = mount('jam');
    await vi.waitFor(() => { expect(list.says()).toBe('51 found'); });
    expect(list.titles()).toHaveLength(50);
  });
});
