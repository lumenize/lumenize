/**
 * coding-your-ui.md § Forms: explicit save — the two components the section shows, `forms/TodoEditor.vue`
 * and `forms/TodoForm.vue`, which the section's blocks match verbatim, mounted in real chromium over a
 * real Star. A second Client stands in for another person, or another tab, saving the same todo.
 *
 * In the `chromium` project because the example is a pair of Vue components: they need a real DOM,
 * and their Save needs a real host's conflict check to answer it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createVaporApp, nextTick } from 'vue';
import { createNebulaClient, ROOT_NODE_ID } from '@lumenize/resources/frontend';
import { OntologyAdminClient } from './ontology-admin';
import { pageEndpoints, PAGE_STAR } from './factory-harness';
import { useNebula } from './forms/nebula';
import TodoEditor from './forms/TodoEditor.vue';

// The `todo` every chromium test installs at `v1`, so the tests agree on one ontology.
const ONTOLOGY = `interface todo { title: string; description?: string; status?: 'open' | 'done'; }`;

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

/** The page's own client and store, the other person's Client, and a todo that other person made. */
async function setUp() {
  const { baseUrl, platformOrigin } = pageEndpoints();
  const other = new OntologyAdminClient({ baseUrl, platformOrigin, ontologyVersion: 'v1' });
  cleanups.push(() => other[Symbol.dispose]());
  await vi.waitFor(() => expect(other.connectionState).toBe('connected'), { timeout: 15000 });
  other.callStarInstallOntology(PAGE_STAR, { version: 'v1', types: ONTOLOGY });
  await vi.waitFor(() => expect(other.callCompleted).toBe(true), { timeout: 10000 });

  const page = createNebulaClient({ baseUrl, platformOrigin, ontologyVersion: 'v1', onShouldRefreshUI: () => {} });
  cleanups.push(() => page.dispose());
  await page.ready;
  useNebula(page);

  const id = crypto.randomUUID();
  await other.resources.transaction({
    [id]: { op: 'create', typeName: 'todo', nodeId: ROOT_NODE_ID, value: { title: 'Buy milk', description: 'Two litres', status: 'open' } },
  });
  return { other, page, id };
}

function mount(id: string): HTMLElement {
  const host = document.createElement('div');
  host.id = `todo-editor-${crypto.randomUUID()}`;
  document.body.appendChild(host);
  const app = createVaporApp(TodoEditor, { id });
  app.mount(`#${host.id}`);
  cleanups.push(() => { app.unmount(); host.remove(); });
  return host;
}

const field = (host: HTMLElement) => host.querySelector<HTMLInputElement>('[data-testid="todo-title"]');
const button = (host: HTMLElement, testId: string) => host.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`);
async function type(input: HTMLInputElement, text: string) {
  input.value = text;
  input.dispatchEvent(new Event('input'));
  await nextTick();
}
async function openForm(host: HTMLElement): Promise<HTMLInputElement> {
  await vi.waitFor(() => expect(host.querySelector('button.btn'), 'the Edit button, once the todo arrived').toBeTruthy(), { timeout: 10000 });
  host.querySelector<HTMLButtonElement>('button.btn')!.click();
  await vi.waitFor(() => expect(field(host), 'the form, once Edit is pressed').toBeTruthy());
  return field(host)!;
}

describe('coding-your-ui § Forms: explicit save', () => {
  // Mutation: copy the fields in from the store on every render (a `computed`) instead of once in
  // setup, and the field shows what was stored, never what was typed, after Cancel and reopen.
  it('fills from the stored todo, and Cancel writes nothing', async () => {
    const { other, page, id } = await setUp();
    const host = mount(id);
    const title = await openForm(host);
    expect(title.value, 'the form copies the stored title').toBe('Buy milk');

    await type(title, 'Buy oat milk');
    button(host, 'todo-cancel')!.click();
    await vi.waitFor(() => expect(field(host), 'Cancel closes the form').toBeNull());
    expect((await other.resources.read('todo', id))?.value, 'Cancel writes nothing').toMatchObject({ title: 'Buy milk' });
    expect(page.store.resources.todo[id].value.title).toBe('Buy milk');
    expect((await openForm(host)).value, 'reopened, the form copies the stored title again').toBe('Buy milk');
  });

  // Mutations: keep naming the version the form copied from after a refusal, and the second Save is
  // refused again; drop `ifUnchangedSince`, and the first Save writes over the other person's title.
  it('a Save after someone else saved says so and keeps what was typed, and the next Save replaces theirs', async () => {
    const { other, page, id } = await setUp();
    const host = mount(id);
    const title = await openForm(host);
    await type(title, 'Buy oat milk');

    const stored = await other.resources.read('todo', id);
    await other.resources.transaction({
      [id]: { op: 'update', typeName: 'todo', ifUnchangedSince: stored!.meta.validFrom, value: { title: 'Buy almond milk', description: 'Two litres', status: 'open' } },
    });
    await vi.waitFor(() => expect(page.store.resources.todo[id].value.title, 'the page hears the other save').toBe('Buy almond milk'));
    expect(title.value, 'a save elsewhere leaves the copied fields alone').toBe('Buy oat milk');

    button(host, 'todo-save')!.click();
    await vi.waitFor(() => expect(host.querySelector('[data-testid="todo-error"]')?.textContent, 'the form says someone else saved')
      .toContain('Someone else saved this'));
    expect(field(host)?.value, 'a refused Save keeps what was typed').toBe('Buy oat milk');
    expect((await other.resources.read('todo', id))?.value, 'a refused Save writes nothing').toMatchObject({ title: 'Buy almond milk' });

    button(host, 'todo-save')!.click();
    await vi.waitFor(() => expect(field(host), 'the second Save lands and closes the form').toBeNull(), { timeout: 10000 });
    expect((await other.resources.read('todo', id))?.value, 'the second Save replaces their title').toMatchObject({ title: 'Buy oat milk' });
  });
});
