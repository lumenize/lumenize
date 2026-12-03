/**
 * A host's `installOntologyVersion` takes a row from one principal, the installer its source names.
 * A Star's installer is its Galaxy acting as its own system principal, and the test worker's host
 * follows the same rule: `system:` and the first two labels of its name. So the host `u.crm.dev`
 * admits `system:u.crm` and nobody else, a person holding dominion over it included.
 *
 * In-lane rather than `/live`: the refusals need callers no running stack makes, a system
 * principal one tier too high and a claim-free call from the host itself, and the joined and
 * replaced runs need a row landed mid-run. The `app-creates-its-nodes` scenario drives the
 * landing's real call.
 */
import { describe, it, expect, vi } from 'vitest';
import { env } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { NebulaClient } from '@lumenize/resources/client';
import { INSTALLER_REQUIRED_MESSAGE } from '@lumenize/resources';
import { PLATFORM } from '../../mesh/test/auth/test-helpers';
import { loginAt, uniqueScope, type Login } from '../../mesh/test/support/login';
import { ONTOLOGY_VERSION, rowFor } from './test-worker';
import type { ResourcesHostDO } from './test-worker';

const uuid = () => crypto.randomUUID();
const host = (name: string) => env.STAR.getByName(name);
const versionOf = (prefix: string) => `${prefix}${uuid().replaceAll('-', '').slice(0, 10)}`;

/** A hook module: `body` runs inside `onNewOntologyVersion`. */
const hookOf = (body: string) =>
  `export async function onNewOntologyVersion({ resources, orgTree, rootNodeId }) {\n${body}\n}\n`;

/** The kept answer to `from`'s call under `key`, once it arrives. */
async function answerOf(from: string, key: string): Promise<any> {
  let answer: unknown;
  await vi.waitFor(async () => {
    answer = await host(from).installAnswerForTest(key);
    expect(answer).toBeDefined();
  }, { timeout: 20000 });
  return answer;
}

/** `from` hands `target` the row for `version` with `hook`, and the answer it kept. */
async function send(from: string, target: string, version: string, hook: string | undefined, asSystem: boolean): Promise<any> {
  const key = uuid();
  await host(from).sendInstallForTest(target, version, hook, asSystem, key);
  return answerOf(from, key);
}

/** A page's client at the login's host, with no subscriptions. */
async function pageClient(login: Login): Promise<NebulaClient> {
  const browser = new Browser();
  browser.setCookie(login.cookie.name, login.cookie.value, { domain: new URL(PLATFORM).hostname, path: '/' });
  const page = browser.context(login.baseUrl);
  const client = new NebulaClient({
    instanceName: `${login.sub}.${uuid().slice(0, 8)}`, baseUrl: login.baseUrl, platformOrigin: PLATFORM,
    ontologyVersion: ONTOLOGY_VERSION, fetch: page.fetch, WebSocket: page.WebSocket,
  });
  await vi.waitFor(() => expect(client.connectionState).toBe('connected'), { timeout: 10000 });
  return client;
}

/** The installer refusal, as the caller's handler keeps it. */
const REFUSAL = { name: 'PermissionDeniedError', message: INSTALLER_REQUIRED_MESSAGE };

describe('installOntologyVersion admits only the installer its source names', { timeout: 90000 }, () => {
  // Mutations: check dominion in place of the installer, and the person's call installs. Admit
  // any `system:` prefix, and `system:u` installs.
  it('refuses a person holding dominion, a system principal that is not the installer, and a claim-free call, then installs under the installer', async () => {
    const universe = uniqueScope('in');
    const [galaxy, target] = [`${universe}.crm`, `${universe}.crm.dev`];
    const version = versionOf('in-');

    // The universe's founder holds dominion over the Star, and is refused at the door.
    using client = await pageClient(await loginAt(universe));
    const byPerson = await client.lmz.callAsync('STAR', target,
      client.ctn<ResourcesHostDO>().resources.installOntologyVersion(rowFor(version, undefined))).then(() => undefined, (e: Error) => e);
    expect(byPerson).toMatchObject(REFUSAL);

    // `system:u` holds dominion over the Star too, and is not its installer.
    expect((await send(universe, target, version, undefined, true)).error).toMatchObject(REFUSAL);
    // A call the Star starts itself carries no claims.
    expect((await send(target, target, version, undefined, false)).error).toMatchObject(REFUSAL);
    expect(await host(target).installedVersionForTest()).toBe('');

    expect(await send(galaxy, target, version, undefined, true)).toEqual({ outcome: 'installed', version, differs: [], refused: [] });
    expect(await host(target).installedVersionForTest()).toBe(version);
  });

  // Mutation: compare an absent installer with absent claims, and the claim-free call installs.
  it('refuses the Galaxy\'s system principal and a claim-free call alike on a host whose source names no installer', async () => {
    const universe = uniqueScope('in');
    const [galaxy, target] = [`${universe}.crm`, `${universe}.crm.dev`];
    const version = versionOf('none-');
    await host(target).setInstallerForTest(null);
    expect((await send(galaxy, target, version, undefined, true)).error).toMatchObject(REFUSAL);
    expect((await send(target, target, version, undefined, false)).error).toMatchObject(REFUSAL);
    expect(await host(target).installedVersionForTest()).toBe('');
  });
});

describe('installOntologyVersion answers what the install did', { timeout: 90000 }, () => {
  /** A Star with `ONTOLOGY_VERSION` installed by its Galaxy, which stamps its name. */
  async function installedStar() {
    const universe = uniqueScope('ia');
    const [galaxy, target] = [`${universe}.crm`, `${universe}.crm.dev`];
    expect((await send(galaxy, target, ONTOLOGY_VERSION, undefined, true)).outcome).toBe('installed');
    return { galaxy, target };
  }

  // Mutation: answer a joined run with the stored record's lists, read before the run records,
  // and the call answers no refusal.
  it('answers a row already in flight with that run\'s lists, and the same row again as already installed with the stored lists', async () => {
    const { galaxy, target } = await installedStar();
    const version = versionOf('join-');
    // The hook waits before its calls, so the landing's call arrives while the run is in flight,
    // and sends both together, so the one refused for its slug leaves the version to install.
    const hook = hookOf(`
      await new Promise((r) => setTimeout(r, 1500));
      await Promise.allSettled([
        orgTree.ensureNode('${uuid()}', rootNodeId, 'dup', 'First'),
        orgTree.ensureNode('${uuid()}', rootNodeId, 'dup', 'Second'),
      ]);
    `);
    await host(target).setCurrentForTest(version, hook, true);
    const joined = await send(galaxy, target, version, hook, true);
    expect(joined).toMatchObject({ outcome: 'installed', version, differs: [] });
    expect(joined.refused).toHaveLength(1);
    expect(joined.refused[0]).toMatchObject({ call: 'ensureNode', error: { name: 'SlugTakenError' } });

    const again = await send(galaxy, target, version, hook, true);
    expect(again).toMatchObject({ outcome: 'already-installed', version, differs: [] });
    expect(again.refused[0]).toMatchObject({ call: 'ensureNode', error: { name: 'SlugTakenError' } });
  });

  // Mutation: list each mismatch as the hook meets it, and the node is listed twice.
  it('lists a node the hook found unlike what it asked for once, however often it asked', async () => {
    const { galaxy, target } = await installedStar();
    const version = versionOf('differs-');
    const node = uuid();
    const hook = hookOf(`
      await orgTree.ensureNode('${node}', rootNodeId, 'first', 'First');
      await orgTree.ensureNode('${node}', rootNodeId, 'second', 'Second');
      await orgTree.ensureNode('${node}', rootNodeId, 'second', 'Second');
    `);
    expect(await send(galaxy, target, version, hook, true)).toEqual({ outcome: 'installed', version, differs: [node], refused: [] });
  });

  // Mutation: resolve a thrown run, and the call answers `installed`.
  it('rejects a run whose hook threw with OntologyHookError naming the version, the hook\'s error its cause', async () => {
    const { galaxy, target } = await installedStar();
    const version = versionOf('throw-');
    const answer = await send(galaxy, target, version, hookOf(`throw new Error('the hook gave up');`), true);
    expect(answer.error).toMatchObject({ name: 'OntologyHookError', version, cause: 'the hook gave up' });
    expect(answer.error.message).toContain('the hook gave up');
    expect(await host(target).installedVersionForTest()).toBe(ONTOLOGY_VERSION);
  });

  // Mutation: let a pull's answer naming the installed version replace the run, and the call is
  // answered OntologyStaleError naming the installed version.
  it('lets a run finish when a late pull answer names the version already installed', async () => {
    const { galaxy, target } = await installedStar();
    const slow = versionOf('slow-');
    const key = uuid();
    const started: unknown[] = [];
    setDebugSink((entry) => {
      const e = entry as { namespace: string; message: string; data?: Record<string, unknown> };
      if (e.namespace === 'nebula.Resources.hook' && e.message === 'run' && e.data?.instanceName === target && e.data?.version === slow) started.push(e);
    });
    try {
      await host(galaxy).sendInstallForTest(target, slow, hookOf('await new Promise((r) => setTimeout(r, 2000));'), true, key);
      await vi.waitFor(() => expect(started).toHaveLength(1), { timeout: 20000 });
    } finally {
      clearDebugSink();
    }
    // The answer to an ask made before the push, naming what was installed then.
    await host(target).pullAnswerForTest(ONTOLOGY_VERSION);
    expect(await answerOf(galaxy, key)).toEqual({ outcome: 'installed', version: slow, differs: [], refused: [] });
    expect(await host(target).installedVersionForTest()).toBe(slow);
  });

  // Mutation: answer a replaced run as an OntologyHookError, and the call names no newer version.
  it('rejects a run another version replaced with OntologyStaleError naming that version', async () => {
    const { galaxy, target } = await installedStar();
    const [held, next] = [versionOf('held-'), versionOf('next-')];
    const key = uuid();
    const started: unknown[] = [];
    setDebugSink((entry) => {
      const e = entry as { namespace: string; message: string; data?: Record<string, unknown> };
      if (e.namespace === 'nebula.Resources.hook' && e.message === 'run' && e.data?.instanceName === target && e.data?.version === held) started.push(e);
    });
    try {
      await host(galaxy).sendInstallForTest(target, held, hookOf('await new Promise(() => {});'), true, key);
      await vi.waitFor(() => expect(started).toHaveLength(1), { timeout: 20000 });
    } finally {
      clearDebugSink();
    }
    await host(target).setCurrentForTest(next, undefined, true);
    const answer = await answerOf(galaxy, key);
    expect(answer.error).toMatchObject({ name: 'OntologyStaleError', clientVersion: held, currentVersion: next });
    expect(await host(target).installedVersionForTest()).toBe(next);
  });
});
