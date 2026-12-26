import { ref } from 'vue';

/** What the person is looking at, read from and written to the URL. */
export interface View {
  /** The recipe open on the page. */
  recipe?: string;
  /** The print preview of that recipe is open. */
  print: boolean;
  /** The form for a new recipe is open. */
  creating: boolean;
  /** The edit form for the open recipe is open. */
  editing: boolean;
  /** The open chat with the app's agent. */
  chat?: string;
}

function read(): View {
  const p = new URLSearchParams(location.search);
  return {
    recipe: p.get('recipe') ?? undefined,
    print: p.get('print') === '1',
    creating: p.get('new') === '1',
    editing: p.get('edit') === '1',
    chat: p.get('chat') ?? undefined,
  };
}

export const view = ref<View>(read());

/** Change what the page shows, and put it in the URL so Back returns to the one before. */
export function go(patch: Partial<View>) {
  const next = { ...view.value, ...patch };
  const url = new URL(location.href);
  const set = (key: string, value: string | undefined) => {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  };
  set('recipe', next.recipe);
  set('print', next.print ? '1' : undefined);
  set('new', next.creating ? '1' : undefined);
  set('edit', next.editing ? '1' : undefined);
  set('chat', next.chat);
  history.pushState(null, '', url);
  view.value = next;
}

/** Back or Forward put the URL there; read it again. */
export function syncFromUrl() {
  view.value = read();
}
