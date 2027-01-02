/**
 * What only some agents hand {@link AgentTurns}, for a test's Star to hand in as well. An app's own
 * agent has none of it. Each tool does what its arguments say, so a script says it all.
 */
import { debug } from '@lumenize/debug';
import type { ParserValidator } from '@lumenize/ts-runtime-parser-validator/runtime';
import { Later, type AgentTool, type AgentTurns, type CallAt, type TurnParts } from '../../../src/agent-turn';
import type { AppAgentHost } from '../../../src/app-agent';
import { STEP_PARAMS } from '../../../src/model-reply';
import { PNG } from './png';

/** What a test sets of these parts. */
export interface MoreParts {
  /** What is kept with each prompt that is made from now on. */
  commit?: string;
  /** What each reply is stored with: an `Item` by this id, on this orgTree node. */
  creates?: { id: string; nodeId: string };
  signalMs?: number;
  /** Whether each thing a turn sends a page fails to go. */
  sendsFail?: boolean;
  maxRounds?: number;
}

export const KV_MORE_PARTS = 'test:moreParts';
/** The call that a tool asked for, which waits for {@link StarTest.answerForTest}: a {@link CallAt}. */
export const KV_ASKED = 'test:asked';

/** The arguments of a tool of these, which its definition alone describes. */
const ANY_ARGS = 'TestArgs';
const define = (name: string, ...takes: string[]): Pick<AgentTool<AppAgentHost>, 'definition' | 'argsType'> => ({
  argsType: ANY_ARGS,
  definition: { type: 'function', function: { name, description: name, parameters: { properties: Object.fromEntries(takes.map((arg) => [arg, { type: 'string' }])), required: [] } } },
});

/** One line for each thing a test's tool did, so that a test can tell what ran, and in what order. */
const log = () => debug('nebula.StarTest.parts');
const did = (tool: string, args: object) => log().info('ran', { tool, ...args });

export function moreParts(parts: TurnParts<AppAgentHost>, kv: DurableObjectStorage['kv'], turns: () => AgentTurns<AppAgentHost>): Partial<TurnParts<AppAgentHost>> {
  const set = () => kv.get<MoreParts>(KV_MORE_PARTS)!;
  const tools: AgentTool<AppAgentHost>[] = [
    {
      ...define('mark_complete', 'message'), namesNoPost: true,
      run: (_, args: { message: string }) => {
        if (!args.message.trim()) throw new Error('the message is empty');
        return { ok: true };
      },
      ends: ({ args }) => ({ stop: 'complete', detail: 'mark_complete', reply: args.message }),
    },
    {
      ...define('write_test', 'path'), line: (args, result) => `wrote ${args.path} as ${result.oid}`,
      run: (_, { path }: { path: string }) => { did('write_test', { path }); return { path, oid: `oid-of-${path}` }; },
    },
    {
      ...define('read_test', 'path'), mayRepeat: true, line: 'Reading',
      run: (_, { path }: { path: string }) => (path.endsWith('.png')
        ? { file: { id: 'a-picture', name: path, type: 'image/png' }, picture: { type: 'image', mediaType: 'image/png', bytes: PNG.length, fileId: 'a-picture' } }
        : { path, oid: `oid-of-${path}` }),
      forModel: (_, { path, oid }) => {
        did('content', { path });
        if (path === 'gone') throw new Error('the file is gone');
        return { path, content: `what ${oid} holds` };
      },
    },
    {
      // A build: `box` is whether its box ran, `clean` what it found, and `install` when its app answers.
      ...define('build_test', 'box', 'clean', 'install'), mayRepeat: true,
      run: (_, { box = true, clean = true, install }: { box?: boolean; clean?: boolean; install?: 'at once' | 'later' | 'throws' }, { chat, call }) => {
        const report = { box, clean: box && clean };
        if (!install) return report;
        return new Later(30_000, { result: { install: 'no answer' } }, {
          first: report,
          ask: () => {
            if (install === 'throws') throw new Error('it could not be asked');
            if (install === 'at once') turns().answered(chat, call, { result: { install: 'took' } });
            else kv.put(KV_ASKED, { chat, call } satisfies CallAt);
          },
        });
      },
      toFix: ({ result }) => [
        ...(!result.box ? ['Build no more.'] : !result.clean ? ['Fix it, and build again.'] : []),
        ...(result.install === 'refused' ? ['Fix what the app refused, and build again.'] : []),
      ],
      ends: (call, before) => {
        const failed = ({ name, result }: typeof call) => name === 'build_test' && result?.box === false;
        return failed(call) && before.some(failed) ? { stop: 'build-unavailable', detail: 'the box failed twice' } : undefined;
      },
    },
    {
      ...define('ask_test', 'question'),
      run: (_, { question }: { question: string }, { chat, call }) => new Later(30_000, { error: 'no answer' }, {
        ask: () => {
          if (question === 'throws') throw new Error('it could not be asked');
          kv.put(KV_ASKED, { chat, call } satisfies CallAt);
        },
      }),
    },
  ];
  return {
    tools: [...parts.tools, ...tools],
    toolArgs: () => {
      const validator = parts.toolArgs();
      return { ...validator, parse: (value: unknown, type: string) => (type === ANY_ARGS ? Promise.resolve({ valid: true, value }) : validator.parse(value, type)) } as ParserValidator;
    },
    pictureBytes: async (picture) => ('fileId' in picture && picture.fileId === 'a-picture' ? PNG : parts.pictureBytes(picture)),
    model: (chat) => ({ ...parts.model(chat), fixParams: { ...STEP_PARAMS, temperature: 0.2 } }),
    maxRounds: set().maxRounds ?? parts.maxRounds,
    keepWithPrompt: async () => set().commit,
    stopsRepeats: true,
    notJsonAdvice: 'Write a smaller file.',
    replyFor: ({ stop, detail, reply, rounds, kept }) => {
      const { creates } = set();
      const lastWords = rounds.filter(({ text }) => text.trim()).at(-1)?.text;
      return {
        content: [reply ?? lastWords, ...(reply === undefined ? [`Stopped by ${stop}: ${detail}.`] : []), ...(kept !== undefined ? [`From commit ${kept}.`] : [])].filter(Boolean).join('\n'),
        ...(creates ? { creates: { [creates.id]: { typeName: 'Item', nodeId: creates.nodeId, value: { name: stop, bought: false } } } } : {}),
      };
    },
    eachRun: (chat) => {
      log().info('run began', { chat });
      return async () => {
        // It takes a moment, as the end of a build box does, so a run that did not wait begins first.
        await new Promise((r) => setTimeout(r, 50));
        log().info('run over', { chat });
      };
    },
    signalMs: set().signalMs,
    ...(set().sendsFail ? {
      plane: new Proxy(parts.plane, {
        get: (plane, key) => {
          if (key === 'streamProgress') return () => { log().info('a send failed'); throw new Error('injected send failure (test)'); };
          const member = Reflect.get(plane, key, plane) as unknown;
          return typeof member === 'function' ? member.bind(plane) : member;
        },
      }),
    } : {}),
    sendsReasoning: true,
  };
}
