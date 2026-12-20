/**
 * A handle a component takes from `client.resources.subscribe` or `subscribeCurrent` in its setup
 * is released when the component unmounts, though the component never disposes it. A handle taken
 * under no effect scope stays until its caller disposes it.
 *
 * In the `chromium` project, against the lane's real Star, because the claim is about the host: the
 * roster of a query is the host's own list of who subscribes to it, so it shows whether the host
 * still holds this tab's row. It needs Vue to unmount a real component, which no `/live` scenario
 * has without a model writing one. Each fixture is a Vapor component, mounted as a generated app
 * mounts its root.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ROOT_NODE_ID } from '@lumenize/resources/frontend';
import type { QueryDescriptor } from '@lumenize/resources/frontend';
import { bootstrapFactory, pageEndpoints, PAGE_STAR } from './factory-harness';
import { OntologyAdminClient } from './ontology-admin';
import TakesRawHandles from './vapor/TakesRawHandles.vue';
import ReadsTheStore from './vapor/ReadsTheStore.vue';
import { rawHandle } from './vapor/raw-handle-state';
import { holder, selected } from './vapor/release-state';
import { mountAsApp } from './mount-as-app';

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  rawHandle.client = rawHandle.query = rawHandle.todoId = holder.store = undefined;
});

/** A query no other test holds, so its roster names only this test's handles. */
const ownQuery = (): QueryDescriptor => ({ typeName: 'todo', nodeId: ROOT_NODE_ID, filter: { resourceId: crypto.randomUUID() } });

describe('a handle a component takes from the Client in its setup', () => {
  // Mutation: in the store factory's `releaseWithScope`, return before `onScopeDispose` → the
  // roster keeps this tab and `isSubscribed` stays true after the unmount.
  it('is released when its component unmounts, and one taken under no scope stays', async () => {
    const { baseUrl, platformOrigin } = pageEndpoints();
    const admin = new OntologyAdminClient({ baseUrl, platformOrigin, ontologyVersion: 'v1' });
    await vi.waitFor(() => expect(admin.connectionState).toBe('connected'), { timeout: 15000 });
    admin.callStarInstallOntology(PAGE_STAR, { version: 'v1', types: 'interface todo { title: string }' });
    await vi.waitFor(() => expect(admin.callCompleted).toBe(true), { timeout: 10000 });
    admin[Symbol.dispose]();

    const { client, ready, dispose } = bootstrapFactory();
    cleanups.push(dispose);
    await ready;

    const inComponent = ownQuery();
    const underNoScope = ownQuery();
    const todoId = crypto.randomUUID();
    Object.assign(rawHandle, { client, query: inComponent, todoId });

    // Who the host lists for each query. A roster watches and subscribes to no data.
    const componentRoster = client.subscribeCurrentSubscribers(inComponent);
    const noScopeRoster = client.subscribeCurrentSubscribers(underNoScope);
    const kept = client.resources.subscribeCurrent(underNoScope);
    cleanups.push(() => { componentRoster[Symbol.dispose](); noScopeRoster[Symbol.dispose](); kept[Symbol.dispose](); });
    await Promise.all([componentRoster.ready, noScopeRoster.ready, kept.ready]);

    const app = mountAsApp(TakesRawHandles);
    cleanups.push(() => app.unmount());

    const me = client.claims!.sub;
    const subsOf = (roster: { subscribers: Array<{ sub: string }> }) => roster.subscribers.map((s) => s.sub);
    await vi.waitFor(() => expect(subsOf(componentRoster), 'the host lists this tab for the component\'s query').toEqual([me]), { timeout: 10000 });
    await vi.waitFor(() => expect(subsOf(noScopeRoster)).toEqual([me]), { timeout: 10000 });
    expect(client.isSubscribed('todo', todoId), 'the tab holds the component\'s resource').toBe(true);

    app.unmount();

    await vi.waitFor(() => expect(subsOf(componentRoster), 'the host lists nobody for the component\'s query').toEqual([]), { timeout: 10000 });
    expect(client.isSubscribed('todo', todoId), 'the tab let go of the component\'s resource').toBe(false);
    expect(subsOf(noScopeRoster), 'the handle taken under no scope is still held').toEqual([me]);
  });

  // Mutation: in the store factory, drop `asStore` from `trackResourceRead` → the store's own
  // handle goes with the component's scope, and the tab lets go before the grace period.
  it('leaves a store read to the store, which keeps it through the grace period', async () => {
    const { client, store, ready, dispose } = bootstrapFactory({ unsubscribeGraceMs: 1500 });
    cleanups.push(dispose);
    await ready;
    const todoId = crypto.randomUUID();
    holder.store = store;
    selected.value = todoId;
    const app = mountAsApp(ReadsTheStore);
    cleanups.push(() => app.unmount());
    expect(client.isSubscribed('todo', todoId), 'the read subscribed').toBe(true);

    app.unmount();
    expect(client.isSubscribed('todo', todoId), 'still held as the component goes').toBe(true);
    await vi.waitFor(() => expect(client.isSubscribed('todo', todoId), 'let go after the grace period').toBe(false), { timeout: 5000 });
  });
});
