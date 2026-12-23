/**
 * Jennifer's grocery app, for the scenarios about an app's agent and its chats: two lists on one
 * shared orgTree node, a page that shows them, and Sally and Sam, who are personas.
 *
 * Each scenario claims an app of its own. A leased app's reset leaves its members behind, and a
 * chat is opened with members.
 *
 * Every step is one a person takes. Jennifer signs in by email and claims the app, writes its files
 * through Studio's own entry and builds, and invites each persona at the address its host spells.
 */
import assert from 'node:assert/strict';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import { personaAddress } from '@lumenize/mesh/client';
import { ROOT_NODE_ID } from '@lumenize/resources/client';
import type { Galaxy } from '@lumenize/nebula';
import type { BuildReport } from '../../src/build-report';
import { buildIsClean } from '../../src/build-report';
import { connectDriver, inviteViaMesh, readDevVar } from './harness';
import type { DevStack, Driver } from './harness';
import { servedOntologyVersion } from './own-app';
import { testSlug } from './test-scopes';
import { provisionAndLogin, refreshAccessToken, refreshCookie, scopeOriginFrom } from '../../test/lib/email-login';

/** The orgTree node both lists are on, fixed in the app's own hook. */
export const HOUSEHOLD_NODE_ID = '5f0b6c1e-8a3d-4c52-9d7e-1b2a3c4d5e6f';

const TYPES = `/** One shopping list, such as this week's. */
export interface GroceryList {
  title: string;
}

/** One thing to buy, on one list. */
export interface Item {
  name: string;
  bought: boolean;
  list: GroceryList;
}
`;

const INDEX = `import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

// The family's lists are on one node, which each of them is granted.
export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await orgTree.ensureNode('${HOUSEHOLD_NODE_ID}', rootNodeId, 'household', 'Household');
}
`;

const PAGE = `<script setup lang="ts">
import { computed } from 'vue';
import { store } from './nebula';

const node = '${HOUSEHOLD_NODE_ID}';
const lists = computed(() => store.queryCurrent({ typeName: 'GroceryList', nodeId: node }));
const items = computed(() => store.queryCurrent({ typeName: 'Item', nodeId: node }));
</script>

<template>
  <main class="mx-auto max-w-xl p-8 flex flex-col gap-4">
    <h1 class="text-2xl font-bold">Groceries</h1>
    <section v-for="list in lists" :key="list.resourceId">
      <h2 class="text-lg">{{ list.value.title }}</h2>
      <ul class="list-disc pl-6">
        <li v-for="item in items.filter((one) => one.value.list === list.resourceId)" :key="item.resourceId">{{ item.value.name }}</li>
      </ul>
    </section>
  </main>
</template>
`;

/** How long a persona's host may take to open after its invite: the mail's round trip. */
const ACCEPT_BY_MAIL_MS = 90_000;

export interface GroceryApp {
  galaxy: string;
  /** The app's `.dev` Star. */
  dev: string;
  /** The app's agent, `agent:` and the Galaxy's name. */
  agent: string;
  /** Jennifer in Studio, and each person on the `.dev` Star's page. */
  studio: Driver;
  jennifer: Driver;
  sally: Driver;
  sam: Driver;
  /** The ids of the two lists. Milk is on this week's, and nothing is on the party's. */
  lists: { thisWeek: string; party: string };
  /** The items on one list, by name. */
  itemsOn(list: string): Promise<string[]>;
  /** Write files, build, and answer the version the `.dev` page then carries. */
  build(files: Record<string, string>): Promise<string>;
  dispose(): void;
}

export async function groceryApp(stack: DevStack, label: string): Promise<GroceryApp> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl.replace(/\/$/, '');
  const galaxy = `${testSlug(label)}.groceries`;
  const dev = `${galaxy}.dev`;
  const drivers: Driver[] = [];
  const open = async (opts: Parameters<typeof connectDriver>[1]): Promise<Driver> => {
    const driver = await connectDriver(stack, opts);
    drivers.push(driver);
    return driver;
  };
  const dispose = (): void => { for (const driver of drivers.reverse()) driver.dispose(); };

  try {
    const { session } = await provisionAndLogin({ baseUrl: origin, scope: galaxy, email: uniqueTestEmail(), testToken, nickname: 'Jennifer' });
    const studio = await open({ scope: galaxy, session: await refreshAccessToken(origin, session, galaxy) });
    const build = async (files: Record<string, string>): Promise<string> => {
      const ask = <T>(remote: unknown, timeoutMs: number) => studio.client.lmz.callAsync('GALAXY', galaxy, remote as never, { timeoutMs }) as Promise<T>;
      for (const [path, text] of Object.entries(files)) await ask(studio.client.ctn<Galaxy>().writeSource(path, text), 30_000);
      const report = await ask<BuildReport>(studio.client.ctn<Galaxy>().buildNow(), 240_000);
      assert.ok(buildIsClean(report), `the build should be clean: ${JSON.stringify(report).slice(0, 800)}`);
      const version = await servedOntologyVersion(stack, dev);
      assert.ok(version, 'the .dev page should carry the version the build landed');
      return version;
    };
    const ontologyVersion = await build({ 'src/ontology/types.d.ts': TYPES, 'src/ontology/index.ts': INDEX, 'src/App.vue': PAGE });
    const jennifersDev = await refreshAccessToken(origin, session, dev);
    const jennifer = await open({ scope: dev, ontologyVersion, session: jennifersDev });

    /** Invite a persona, open its page as Jennifer's browser does, and grant it the household. */
    const persona = async (name: string): Promise<Driver> => {
      const slug = name.toLowerCase();
      const invited = await inviteViaMesh(stack, jennifersDev, dev, [{ email: await personaAddress({ persona: slug, scope: dev }, stack.personaMailDomain) }]);
      assert.deepEqual(invited.errors, [], `the invite of ${name}`);
      const page = scopeOriginFrom(origin, dev).replace('//dev.', `//${slug}--dev.`);
      const refresh = () => fetch(`${origin}/auth/refresh-token`, {
        method: 'POST',
        headers: { Origin: page, Cookie: refreshCookie(session.authScope, session.refreshToken), 'Sec-Fetch-Site': 'same-site' },
      });
      let res = await refresh();
      for (const deadline = Date.now() + ACCEPT_BY_MAIL_MS; res.status === 401 && Date.now() < deadline;) {
        await res.body?.cancel();
        await new Promise((r) => setTimeout(r, 1_000));
        res = await refresh();
      }
      assert.equal(res.status, 200, `${name}'s page never opened`);
      const { access_token: accessToken, sub } = await res.json() as { access_token: string; sub: string };
      const driver = await open({ scope: dev, ontologyVersion, session: { accessToken, sub } });
      await driver.client.patchMyProfile({ nickname: name });
      await jennifer.client.orgTree.setPermission(HOUSEHOLD_NODE_ID, sub, 'write');
      return driver;
    };
    const [sally, sam] = await Promise.all([persona('Sally'), persona('Sam')]);

    const lists = { thisWeek: crypto.randomUUID(), party: crypto.randomUUID() };
    const list = (title: string) => ({ op: 'create', typeName: 'GroceryList', nodeId: HOUSEHOLD_NODE_ID, value: { title } }) as const;
    await jennifer.client.resources.transaction({
      [lists.thisWeek]: list('This week'), [lists.party]: list('Sunday party'),
      [crypto.randomUUID()]: { op: 'create', typeName: 'Item', nodeId: HOUSEHOLD_NODE_ID, value: { name: 'Milk', bought: false, list: lists.thisWeek } },
    });
    return {
      galaxy, dev, agent: `agent:${galaxy}`, studio, jennifer, sally, sam, lists, build, dispose,
      itemsOn: async (id) => (await jennifer.client.resources.queryCurrent({ typeName: 'Item', nodeId: ROOT_NODE_ID, filter: {} })).snapshots
        .map(({ value }) => value as { name: string; list: string }).filter(({ list: on }) => on === id).map(({ name }) => name).sort(),
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
