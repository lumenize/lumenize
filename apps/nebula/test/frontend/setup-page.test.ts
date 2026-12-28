/**
 * The decisions of the page a new app is waited for on (`setup-page.ts`, `setup-part.ts` and
 * `about-form.ts` in `apps/nebula-studio-ui/src`), each of them a function rather than the order of a
 * template's branches.
 *
 * In-lane for what no running page can be made to show on demand: a host that answers late, a second
 * save pressed while the first is storing, a picture that fails and is tried again. `waiting-page`
 * drives the page itself against a real stack.
 */
import { describe, it, expect } from 'vitest';
import { appExists, setupStage, stageModeOf } from '../../../nebula-studio-ui/src/setup-page';
import { asPatch, setupPart, stillEmpty, type PartValues } from '../../../nebula-studio-ui/src/setup-part';
import { withParts } from '../../../nebula-studio-ui/src/about-form';

describe('stageModeOf', () => {
  it('draws the setup page only where the path asks for one, on an account that has connected', () => {
    const mode = (over: Partial<Parameters<typeof stageModeOf>[0]>) => stageModeOf({ connected: true, workspace: false, settingUp: undefined, ...over });
    expect(mode({}), "an account's own page").toBe('universe');
    expect(mode({ settingUp: 'crm' }), 'its setup page').toBe('setup');
    expect(mode({ settingUp: null }), 'a setup path that names no app').toBe('setup');
    expect(mode({ workspace: true }), "an app's Studio").toBe('preview');
    expect(mode({ connected: false, settingUp: 'crm' }), 'before the client connects').toBe('connecting');
  });
});

describe('appExists', () => {
  const apps = [{ scope: 'acme.crm' }];
  it('waits for the list, then answers from it', () => {
    expect(appExists('acme', 'crm', undefined)).toBeUndefined();
    expect(appExists('acme', 'crm', apps)).toBe(true);
    expect(appExists('acme', 'cr', apps)).toBe(false);
  });
  it('answers no at once for a path that held no slug', () => {
    expect(appExists('acme', null, undefined)).toBe(false);
  });
});

describe('setupStage', () => {
  const stage = (over: Partial<Parameters<typeof setupStage>[0]>) =>
    setupStage({ exists: true, phase: 'ready', busy: false, asked: false, ...over });
  it('opens Studio by itself only when nothing holds the person here', () => {
    expect(stage({})).toBe('leaving');
    expect(stage({ busy: true }), 'something is unsaved').toBe('ready');
    expect(stage({ asked: true }), 'it already said the app is ready').toBe('ready');
    expect(stage({ phase: 'late' }), 'it already said the setup went wrong').toBe('ready');
  });
  it('shows the wait only once the app is known to exist and its host has missed', () => {
    expect(stage({ exists: undefined })).toBe('checking');
    expect(stage({ phase: 'asking' })).toBe('checking');
    expect(stage({ phase: 'waiting', busy: true })).toBe('waiting');
    expect(stage({ phase: 'overdue', busy: true })).toBe('gone-wrong');
    expect(stage({ exists: false, phase: 'waiting' })).toBe('no-such-app');
  });
});

describe('stillEmpty', () => {
  it('offers what is absent or blank, in the order asked for', () => {
    expect(stillEmpty({ name: 'CRM', description: ' ' }, ['picture', 'name', 'description'])).toEqual(['picture', 'description']);
  });
});

describe('asPatch', () => {
  it('removes what was cleared, and leaves out what was not touched', () => {
    expect(asPatch({ name: '', picture: '/pictures/1' })).toEqual({ name: null, picture: '/pictures/1' });
  });
});

describe('withParts', () => {
  it('keeps what the change leaves out, and removes what it blanks', () => {
    expect(withParts({ name: 'CRM', picture: '/pictures/1', description: 'Sales' }, { description: 'Deals', name: '' }))
      .toEqual({ picture: '/pictures/1', description: 'Deals' });
    expect(withParts(undefined, { name: 'CRM' })).toEqual({ name: 'CRM' });
  });
});

/** A promise and what settles it. */
function gate<T>() {
  let open!: (v: T) => void; let fail!: (e: Error) => void;
  const promise = new Promise<T>((res, rej) => { open = res; fail = rej; });
  return { promise, open, fail };
}
const PNG = new File(['x'], 'logo.png');

describe('setupPart', () => {
  it('counts a picture as unsaved from the moment it is chosen until it is stored', async () => {
    const upload = gate<string>();
    const saved: PartValues[] = [];
    const part = setupPart({ fields: ['picture', 'description'], upload: () => upload.promise, save: async (c) => { saved.push(c); } });
    expect(part.unsaved, 'nothing chosen yet').toBe(false);
    const chosen = part.choosePicture(PNG);
    expect(part.unsaved, 'still uploading, with every field blank').toBe(true);
    upload.open('/pictures/1');
    await chosen;
    expect(part.unsaved, 'uploaded and not stored').toBe(true);
    expect(await part.save()).toBe(true);
    expect({ unsaved: part.unsaved, saved: part.saved }).toEqual({ unsaved: false, saved: true });
    expect(saved).toEqual([{ picture: '/pictures/1' }]);
  });

  it('waits for the upload when Save comes first, and stores the picture with the text', async () => {
    const upload = gate<string>();
    const saved: PartValues[] = [];
    const part = setupPart({ fields: ['picture', 'description'], upload: () => upload.promise, save: async (c) => { saved.push(c); } });
    void part.choosePicture(PNG);
    part.typed.description = ' Deals ';
    const save = part.save();
    upload.open('/pictures/1');
    expect(await save).toBe(true);
    expect(saved).toEqual([{ picture: '/pictures/1', description: 'Deals' }]);
  });

  it('keeps a picture that failed, says so, and tries it again at Save', async () => {
    let tries = 0;
    const part = setupPart({
      fields: ['picture'], save: async () => {},
      upload: async () => { if (++tries === 1) throw new Error('too big'); return '/pictures/1'; },
    });
    await part.choosePicture(PNG);
    expect({ unsaved: part.unsaved, error: part.error }).toEqual({ unsaved: true, error: 'Could not upload that picture: too big' });
    expect(await part.save()).toBe(true);
    expect({ tries, unsaved: part.unsaved, error: part.error }).toEqual({ tries: 2, unsaved: false, error: undefined });
  });

  it('keeps what was typed when the save is refused, and says so', async () => {
    const part = setupPart({ fields: ['description'], upload: async () => '', save: async () => { throw new Error('refused'); } });
    part.typed.description = 'Deals';
    expect(await part.save()).toBe(false);
    expect({ typed: part.typed.description, unsaved: part.unsaved, error: part.error, saving: part.saving })
      .toEqual({ typed: 'Deals', unsaved: true, error: 'Could not save this: refused', saving: false });
  });

  it('stores once for two presses, and both hear how it went', async () => {
    const store = gate<void>();
    let stores = 0;
    const part = setupPart({ fields: ['description'], upload: async () => '', save: () => { stores++; return store.promise; } });
    part.typed.description = 'Deals';
    const presses = Promise.all([part.save(), part.save()]);
    await Promise.resolve();
    store.open();
    expect(await presses).toEqual([true, true]);
    expect(stores).toBe(1);
  });

  it('sends a field cleared after it was stored as blank, which removes it', async () => {
    const saved: PartValues[] = [];
    const part = setupPart({ fields: ['name'], upload: async () => '', save: async (c) => { saved.push(c); } });
    part.typed.name = 'Robin';
    await part.save();
    part.typed.name = '';
    expect(part.unsaved).toBe(true);
    await part.save();
    expect(saved).toEqual([{ name: 'Robin' }, { name: '' }]);
  });
});
