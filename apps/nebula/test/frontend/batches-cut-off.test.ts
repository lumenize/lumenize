/**
 * How the store shows a connection that keeps dropping: `lmz.connection.batchesCutOff` mirrors the
 * Client's count, the count reaching three adds one toast, and the count back at zero takes it away.
 *
 * It runs here, over the real store with counts handed to its adapter, because it checks what the
 * store does with a sequence of counts, and the running system gives a chosen sequence only by
 * chance: a fall from four to three needs one mesh node to take a step while another stays cut
 * off. `store-views.test.ts` holds two mesh nodes at different counts on a real Client, and
 * `catch-up-keeps-failing` limbs 2 and 5 drive the count on the running system, from the drops that
 * make it to the step and the stop that end it.
 */
import { describe, it, expect } from 'vitest';
import { createNebulaStore } from '../../../../packages/resources/src/frontend/create-nebula-client';
import { MockClient } from './mock-client';

const TOAST = { message: 'Your connection keeps dropping. Recent changes are not saved yet.', color: 'warning' };

function setup() {
  const client = new MockClient({ quietMs: 0, timeoutMs: 1_000 });
  const factory = createNebulaStore(client, {});
  client.simulateConnectionState('connected');
  return { client, store: factory.store as any };
}

describe('a connection that keeps dropping, as the store shows it', () => {
  it('mirrors the count, adds one toast at the third cut-off, and takes it away at zero', () => {
    const { client, store } = setup();
    expect(store.lmz.connection.batchesCutOff, 'the seed').toBe(0);
    client.cutOff(1);
    client.cutOff(2);
    expect(store.lmz.connection.batchesCutOff, 'the store must mirror the count').toBe(2);
    expect(store.lmz.toasts, 'two cut-offs in a row must add no toast').toEqual([]);
    client.cutOff(3);
    expect(store.lmz.toasts, 'the third cut-off in a row must add one toast').toEqual([TOAST]);
    client.cutOff(4);
    expect(store.lmz.toasts, 'a fourth must add no second toast').toEqual([TOAST]);
    client.cutOff(0);
    expect(store.lmz.connection.batchesCutOff, 'the store must mirror the count back at zero').toBe(0);
    expect(store.lmz.toasts, 'the count back at zero must take the toast away').toEqual([]);
  });

  it('adds back a toast the person cleared only after the count was below three again', () => {
    const { client, store } = setup();
    client.cutOff(3);
    client.cutOff(4);
    store.lmz.toasts.splice(0);
    // One mesh node at four takes a step while another stays at three, so the most falls to three.
    client.cutOff(3);
    expect(store.lmz.toasts, 'a fall back to three must not add back a toast the person cleared').toEqual([]);
    client.cutOff(0);
    client.cutOff(3);
    expect(store.lmz.toasts, 'a new run of three cut-offs must add the toast again').toEqual([TOAST]);
  });

  it('takes away only its own toast', () => {
    const { client, store } = setup();
    const apps = { message: 'Saved your draft.', color: 'info' };
    client.cutOff(3);
    // The app's toast comes after the platform's, so taking away the last toast would take the app's.
    store.lmz.toasts.push(apps);
    client.cutOff(0);
    expect(store.lmz.toasts, "the count back at zero must leave the app's toast").toEqual([apps]);
  });
});
