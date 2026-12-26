/**
 * **A build follows a head that moved back, and the next turn's record names it** — with the real
 * model running `git reset --hard`. The scenario makes both edits itself through `writeSource`, whose
 * answer names each commit, and builds after each, so only the reset and its build are the model's.
 *
 * Limbs, in the order they run:
 *
 *  1. **A build after a reset serves the earlier edit, back at the earlier ontology version.** The
 *     second edit changes the page's text and adds a field to the types. A post asks the model to reset
 *     to the first edit's commit and build. The rounds hold the reset with exit code 0 and a build that
 *     landed. `.dev` serves the first edit's text, and its page names the ontology version the first
 *     build landed. *Reds when anything the Galaxy or `.dev` keeps still holds to the second edit.*
 *  2. **The next turn's record names the moved head.** A turn records its `sourceCommit` before its
 *     first model call, so the turn that resets names the old head. A second post asks for
 *     `git rev-parse HEAD`, and the reply's `sourceCommit` is the id that call answered. *Reds when
 *     the record is kept from before the reset.*
 *
 * `needsContainer = true`: every build runs in the build container.
 */
import assert from 'node:assert/strict';
import type { Galaxy } from '@lumenize/nebula';
import { postsOf } from '@lumenize/resources/client';
import type { BuildReport } from '../../src/build-report';
import { StudioClient, MESSAGES_NODE_ID } from '@lumenize/nebula/client';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar } from '../lib/harness';
import { scenarioApp } from '../lib/kept-apps';
import { limbs } from '../lib/limbs';
import { servedOntologyVersion, servedScript } from '../lib/own-app';
import { waitForReply } from '../lib/replies';
import { exitCode, gitArgs, gitCalls, turnCallsOf } from '../lib/turn-calls';
import { within } from '../lib/within';

export const needsContainer = true;
export const needsGalaxy = true;

const BUILD_TIMEOUT_MS = 240_000;
const REPLY_TIMEOUT_MS = 600_000;
const FIRST = 'reset-first-edit';
const SECOND = 'reset-second-edit';
const appShowing = (mark: string) => `<template>\n  <main class="p-8"><h1 class="text-2xl font-bold">${mark}</h1></main>\n</template>\n`;
const NOTE = `
/** @title Note */
export interface Note {
  /** @title Title */
  title: string;
}
`;
const NOTE_WITH_BODY = NOTE.replace('  title: string;\n', '  title: string;\n  /** @title Body */\n  body?: string;\n');

export async function run(stack: DevStack): Promise<void> {
  const app = await scenarioApp(stack, 'resetbuild', readDevVar('TEST_TOKEN'), 'rb');
  console.log(`  scope: ${app.galaxy}`);
  const owner = await connectDriver(stack, { scope: app.galaxy, email: app.ownerEmail, Client: StudioClient });
  try {
    const { limb, finish } = limbs();
    const dev = `${app.galaxy}.dev`;
    const { client } = owner;
    using thread = client.resources.subscribeCurrent(postsOf(MESSAGES_NODE_ID));
    await within(thread.ready, 'the chat subscription');
    /** Post `text`, and answer the agent's reply and its turn's calls. */
    const ask = async (text: string) => {
      const reply = await waitForReply(owner, thread, await client.postUserMessage(text), REPLY_TIMEOUT_MS);
      const { content = '' } = reply.value as { content?: string };
      const calls = await turnCallsOf(client, reply.id);
      return { content, sourceCommit: reply.summary?.sourceCommit, calls, said: JSON.stringify(calls.map((c) => [c.name, c.args, c.error])).slice(0, 900) };
    };
    const galaxyCall = <T>(chain: unknown, timeoutMs = 30_000): Promise<T> =>
      client.lmz.callAsync('GALAXY', app.galaxy, chain as never, { timeoutMs }) as Promise<T>;
    const write = (path: string, content: string) => galaxyCall<{ oid: string }>(client.ctn<Galaxy>().writeSource(path, content));
    /** Build, and answer the ontology version `.dev`'s page then names. */
    const landed = async (): Promise<string> => {
      const report = await galaxyCall<BuildReport>(client.ctn<Galaxy>().buildNow(), BUILD_TIMEOUT_MS);
      assert.ok(report.preview.refreshed, `the build should land: ${JSON.stringify(report).slice(0, 600)}`);
      const version = await servedOntologyVersion(stack, dev);
      assert.ok(version, '.dev\'s page should name an ontology version');
      return version;
    };

    await write('src/ontology/types.d.ts', NOTE);
    const first = (await write('src/App.vue', appShowing(FIRST))).oid;
    const firstVersion = await landed();
    await write('src/ontology/types.d.ts', NOTE_WITH_BODY);
    const second = (await write('src/App.vue', appShowing(SECOND))).oid;
    const secondVersion = await landed();
    assert.notEqual(secondVersion, firstVersion, 'the added field should change the ontology version');
    assert.ok((await servedScript(stack, dev)).includes(SECOND), '.dev should serve the second edit before the reset');

    // Mutation: serve `.dev` from the build before → the page keeps the second edit's text.
    await limb('a build after git reset --hard serves the first edit at its ontology version', async () => {
      const { calls, content, said } = await ask(`Go back to an earlier version of the app: run git reset --hard ${first}, then build. Change no file yourself.`);
      const reset = gitCalls(calls, 'reset').find((c) => exitCode(c) === 0 && gitArgs(c).includes('--hard') && gitArgs(c).includes(first));
      assert.ok(reset, `the turn should reset with exit code 0: ${said}; it said ${content}`);
      assert.ok(calls.slice(calls.indexOf(reset)).some((c) => c.name === 'build' && (c.result as BuildReport | undefined)?.preview?.refreshed), `a build after the reset should land: ${said}`);
      const script = await servedScript(stack, dev);
      assert.ok(script.includes(FIRST) && !script.includes(SECOND), '.dev should serve the first edit\'s text');
      assert.equal(await servedOntologyVersion(stack, dev), firstVersion, 'the version .dev\'s page names');
    });

    // Mutation: keep the turn's `sourceCommit` across turns → it names the second edit.
    await limb('the next turn\'s record names the head the reset moved to', async () => {
      const { calls, sourceCommit, said } = await ask('Run git rev-parse HEAD and tell me the id. Change nothing, and do not build.');
      const head = (gitCalls(calls, 'rev-parse')[0]?.result as { stdout?: string } | undefined)?.stdout?.trim();
      assert.match(head ?? '', /^[0-9a-f]{40}$/, `the turn should run rev-parse: ${said}`);
      assert.equal(sourceCommit, head, 'the commit the reply\'s record names');
      assert.notEqual(sourceCommit, second, 'the second edit\'s commit');
    });
    finish();
  } finally {
    owner.dispose();
  }
}
