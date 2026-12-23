/**
 * app-agent — what the agent of an app has of its own: its tools, what it asks other mesh nodes for,
 * and what its model is sent first. Its turns run on `agent-turn.ts`, on the app's Star.
 */
import { InvalidArgumentError, isPersonSub, newContinuation } from '@lumenize/mesh';
import type { Continuation, LmzApi } from '@lumenize/mesh';
import type { Profile, ProfileSnapshot } from '@lumenize/mesh/auth/profile';
import { AGENT_SETTINGS_ID, ANYONE, everyoneIn, NEW_AGENT_NAME, openingLineOf, writtenByAgent } from '@lumenize/resources';
import type { GrantedPerson, OrgTree, QueryPage, Resources, ResourcesRequests, Snapshot } from '@lumenize/resources';
import { postsIn, type AgentTool, type Post, type TextMessage, type TurnAt } from './agent-turn';
import { openChat, peopleIn, postAsAgent } from './app-chats';
import { ONTOLOGY_INDEX_FILE, ONTOLOGY_TYPES_FILE } from './build-report';
import { AGENTS_FILES_NODE_ID, type MessageSnapshot } from './chat-constants';
import { FilesCopy, type CopiedFile } from './files-copy';
import { FirstCalls } from './first-calls';
import type { ModelCaller } from './model-call';
import { APP_AGENT_MD } from './platform-embed';
import { CLEF_POSTS, isForAgent, tagsAgent } from './post-for-agent';
import { queryResources, readResource, resourceToolDefinitions, writeResources } from './resource-tools';
import { clipValue, readLines } from './tool-output';

/** What an app agent's tools work with: the resource plane of its Star, and what the Star keeps of
 *  the answers other mesh nodes gave. */
export interface AppAgentHost { plane: Resources; sources: AppAgentSources; lmz: () => LmzApi }

const [readDefinition, queryDefinition, writeDefinition] = resourceToolDefinitions({
  where: 'It works on this app\'s own data.',
  holds: 'The app\'s types are in types.d.ts. A query is refused at a node the person you answer may not read, which the root often is, so find the nodes they may read in the grants of the _OrgNode resources.',
  writes: 'It creates, changes, moves and deletes resources of the app\'s types. It changes no orgTree node and no grant.',
});

const tool = (name: string, description: string, properties: Record<string, { type: string; description: string; enum?: string[]; items?: { type: string } }>, optional: string[] = []) => ({
  type: 'function' as const,
  function: {
    name, description,
    parameters: { type: 'object', additionalProperties: false, required: Object.keys(properties).filter((key) => !optional.includes(key)), properties },
  },
});

/** The `sub` a grant names, as both tools that take one describe it. */
const GRANTEE = { type: 'string', description: 'The sub of a person, as the grants in the orgTree have it, or "anyone" for everybody who opens the app.' };

/** What `grant` and `revoke` answer: what `sub` may do at the orgTree node now, a grant at a node
 *  above it counted, so a revoke that changed nothing for the person never reads as done. */
const holdsNow = (tree: OrgTree, nodeId: string, sub: string) => ({ holds: tree.getEffectivePermission(nodeId, sub) ?? 'none' });

export const APP_AGENT_TOOLS: ReadonlyArray<AgentTool<AppAgentHost>> = [
  {
    definition: readDefinition, argsType: 'ReadResourceArgs', line: 'Looking something up',
    run: ({ plane }, { id, offset }) => readResource(plane, id, offset),
  },
  {
    definition: queryDefinition, argsType: 'QueryResourcesArgs', line: 'Looking something up',
    run: ({ plane }, args) => queryResources(plane, args),
  },
  {
    definition: writeDefinition, argsType: 'WriteResourcesArgs', line: 'Saving a change',
    run: ({ plane }, { ops }) => writeResources(plane, plane.installedOntology().version, ops),
  },
  {
    definition: tool('open_file',
      'Open a file of the app\'s guidance by its path: a skill in your list, or a file that a skill names. A path in a skill is taken from the skill\'s own folder. A long file is answered in parts.',
      {
        path: { type: 'string', description: 'The whole path, such as "skills/add-a-recipe/SKILL.md".' },
        offset: { type: 'number', description: 'The line to read on from, counted from 1: the offset the end of the answer before this one named.' },
      }, ['offset']),
    argsType: 'OpenFileArgs', line: 'Looking something up',
    run: ({ sources: { files } }, { path, offset }) => {
      const file = files.open(path);
      if (!file) throw new Error(`there is no file at ${JSON.stringify(path)}. The files are ${files.all().map((each) => each.path).join(', ') || 'none'}`);
      return readLines(file.text, path, offset);
    },
  },
  {
    definition: tool('create_node',
      'Create an orgTree node beneath another, and answer its id. Give a thing that someone may want to share on its own, such as one list, a node of its own, and create its resources there. Whoever may read or change the node above may do the same here. The person you answer needs write on the node above.',
      {
        parentNodeId: { type: 'string', description: 'The id of the node it goes beneath.' },
        slug: { type: 'string', description: 'Its name in a path, in lower case with hyphens, such as "party-list". No other node beneath the same parent may have it.' },
        label: { type: 'string', description: 'The name people see.' },
      }),
    argsType: 'CreateNodeArgs', line: 'Saving a change',
    run: ({ plane }, { parentNodeId, slug, label }) => {
      const nodeId = crypto.randomUUID();
      plane.requests.orgTree(undefined).ensureNode(nodeId, parentNodeId, slug, label);
      return { nodeId };
    },
  },
  {
    definition: tool('grant',
      'Give someone a permission at an orgTree node and everything beneath it, in place of the one granted to them at that node. The answer says what they hold there now. The person you answer needs admin on the node.',
      {
        nodeId: { type: 'string', description: 'The id of the node.' },
        sub: GRANTEE,
        permission: { type: 'string', enum: ['read', 'write', 'admin'], description: 'Each includes the one before it. "anyone" can be given read alone.' },
      }),
    argsType: 'GrantArgs', line: 'Saving a change',
    run: ({ plane }, { nodeId, sub, permission }) => {
      if (sub !== ANYONE && !isPersonSub(sub)) throw new InvalidArgumentError(`${JSON.stringify(sub)} is no person's sub, nor "${ANYONE}"`);
      const tree = plane.requests.orgTree(undefined);
      tree.setPermission(nodeId, sub, permission);
      return holdsNow(tree, nodeId, sub);
    },
  },
  {
    definition: tool('revoke',
      'Take away the permission granted to someone at an orgTree node. One granted at a node above still counts here, so the answer says what they hold there now. The person you answer needs admin on the node.',
      { nodeId: { type: 'string', description: 'The id of the node.' }, sub: GRANTEE }),
    argsType: 'RevokeArgs', line: 'Saving a change',
    run: ({ plane }, { nodeId, sub }) => {
      const tree = plane.requests.orgTree(undefined);
      tree.revokePermission(nodeId, sub);
      return holdsNow(tree, nodeId, sub);
    },
  },
  {
    definition: tool('find_people',
      'List the people in this app who hold a grant, each by the sub that grants name them by, with their name where they have given one. The grants themselves are in the _OrgNode resources. An admin of the whole workspace may hold no grant, so the list can leave one out.',
      { name: { type: 'string', description: 'A part of a name, to list only the people whose name has it. Left out, everyone.' } }, ['name']),
    argsType: 'FindPeopleArgs', line: 'Looking something up',
    run: async ({ plane, sources }, { name: part }) => {
      const people = everyoneIn(plane.requests.orgTree(undefined).getState());
      await sources.ask({ names: sources.oldNames(profilesOf(people)) });
      const wanted = part?.trim().toLowerCase();
      const named = people.map(({ sub, profileId }) => {
        const name = sources.nameOn(profileId);
        return { sub, ...(name ? { name } : {}) };
      });
      return clipValue({ people: named.filter(({ name }) => !wanted || name?.toLowerCase().includes(wanted)) }, 'Name a part of the name you are looking for.');
    },
  },
  {
    definition: tool('open_chat',
      'Post in another chat: the one of the person you answer and the people you name, opened if they have none yet. Everyone in it reads what you post, and each of them sees it when they next open the app. This chat stays as it is, so tell the person here what you did.',
      {
        people: { type: 'array', items: { type: 'string' }, description: 'The subs of the others in that chat. The person you answer is always in it.' },
        text: { type: 'string', description: 'Your first post there, as Markdown. They have not read this chat, so say who asks and for what.' },
      }),
    argsType: 'OpenChatArgs', line: 'Opening a chat',
    run: async ({ plane, lmz }, { people, text }, { chat }) => {
      if (text.trim() === '') throw new InvalidArgumentError('A chat opens with a post, and this text is empty');
      const opened = openChat(lmz(), plane, people);
      if (opened === chat) throw new InvalidArgumentError('That is the chat you are in, so say it in your reply');
      await postAsAgent(lmz(), plane, opened, text);
      return { opened };
    },
  },
];

/** What the Star keeps of a Profile's answer, and when it last wrote it down. */
interface KnownProfile { name?: string; keptAt: string }

/** How long a kept name is good for, where no turn in a chat with the person has asked since. */
const NAME_KEPT_MS = 24 * 60 * 60 * 1000;

/** The app's `_AgentSettings`, which its Star acts on before it calls the model. */
export interface AgentSettings { tags?: string[]; suggestionChance?: number; speaksFirstAfterDays?: number; openingLine?: string }

const SETTINGS_KEY = 'agent-settings';
const profileKey = (profileId: string): string => `profile:${profileId}`;

/** Where the answers to what an app's agent asks land, each with the id of the wait that asked. */
export interface AppAgentResults {
  onProfileRead(wait: string, profileId: string, answer?: ProfileSnapshot | Error): void;
  onSettings(wait: string, answer?: Snapshot | null | Error): void;
  onFiles(wait: string, answer?: QueryPage | Error): void;
}

/** The mesh node an app's agent runs on. Its own calls name `agentResults` through this type, so a
 *  misnamed one does not compile. The getter carries no `@mesh()`. */
export interface AppAgentNode { readonly agentResults: AppAgentResults }

/**
 * What an app's agent asks other mesh nodes for as each turn starts, and what the Star keeps of each
 * answer: the app's settings and files from its Galaxy, and people's names from their Profiles.
 */
export class AppAgentSources {
  /** The app's Galaxy, such as `acme.groceries`. */
  readonly app: string;
  readonly files: FilesCopy;
  readonly results: AppAgentResults;
  readonly #kv: DurableObjectStorage['kv'];
  readonly #lmz: () => LmzApi;
  readonly #firstCalls: FirstCalls;

  constructor({ kv, lmz, app, log, waitMs }: { kv: DurableObjectStorage['kv']; lmz: () => LmzApi; app: string; log: string; waitMs: number }) {
    this.#kv = kv;
    this.app = app;
    this.#lmz = lmz;
    this.#firstCalls = new FirstCalls(`${log}.firstCalls`, waitMs);
    this.files = new FilesCopy({
      kv, prefix: 'agents-file:', lmz, typeName: '_AgentsFile', log: `${log}.files`,
      from: { binding: 'GALAXY', instanceName: app, nodeId: AGENTS_FILES_NODE_ID },
    });
    const keep = <T>(key: string, value: T) => {
      if (JSON.stringify(value) !== JSON.stringify(kv.get<T>(key))) kv.put(key, value);
    };
    this.results = {
      onProfileRead: (wait, profileId, answer) => this.#firstCalls.answered(wait, profileKey(profileId), answer!, ({ value: { nickname, name } }) => {
        // Most turns hear the name they had, and write nothing.
        const shown = nickname || name;
        if (this.#nameIsOld(profileId) || this.nameOn(profileId) !== shown) {
          kv.put(profileKey(profileId), { ...(shown ? { name: shown } : {}), keptAt: new Date().toISOString() } satisfies KnownProfile);
        }
      }),
      onSettings: (wait, answer) => this.#firstCalls.answered(wait, 'settings', answer!, (snapshot) => keep(SETTINGS_KEY, snapshot?.value ?? {})),
      onFiles: (wait, answer) => this.#firstCalls.answered(wait, 'files', answer!, (page) => this.files.take(page)),
    };
  }

  /** Ask for the settings, the files and the names on these Profiles, and wait a few seconds for them. */
  ask({ settings, files, names = [] }: { settings?: boolean; files?: boolean; names?: string[] }): Promise<void> {
    const lmz = this.#lmz();
    const here = () => newContinuation() as Continuation<AppAgentNode>;
    const galaxy = newContinuation() as Continuation<{ resources: ResourcesRequests }>;
    const calls = new Map<string, (wait: string) => void>();
    if (settings) calls.set('settings', (wait) => lmz.call('GALAXY', this.app, galaxy.resources.read(undefined, AGENT_SETTINGS_ID), here().agentResults.onSettings(wait)));
    if (files) calls.set('files', (wait) => this.files.ask(here().agentResults.onFiles(wait)));
    for (const id of names) {
      calls.set(profileKey(id), (wait) => lmz.call('PROFILE', id, (newContinuation() as Continuation<Profile>).read(), here().agentResults.onProfileRead(wait, id)));
    }
    return this.#firstCalls.make(calls);
  }

  settings(): AgentSettings { return this.#kv.get<AgentSettings>(SETTINGS_KEY) ?? {}; }

  /** The name on a Profile, as it last answered. A grant may name no Profile, and then nobody knows. */
  nameOn(profileId: string | undefined): string | undefined {
    return profileId === undefined ? undefined : this.#kv.get<KnownProfile>(profileKey(profileId))?.name;
  }

  /** The ones of these Profiles whose name the Star lacks, or has kept for more than a day. */
  oldNames(profileIds: string[]): string[] { return profileIds.filter((id) => this.#nameIsOld(id)); }

  #nameIsOld(profileId: string): boolean {
    const known = this.#kv.get<KnownProfile>(profileKey(profileId));
    return !known || Date.parse(known.keptAt) + NAME_KEPT_MS < Date.now();
  }
}

/**
 * The line that lists a skill, from the top of its `SKILL.md`, or its path alone where that lacks a
 * name or a description. A value may be quoted, or run on over indented lines, as YAML allows.
 */
export function skillLine({ path, text }: Pick<CopiedFile, 'path' | 'text'>): string {
  const top = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '';
  const field = (name: string) => new RegExp(`^${name}:(?:[ \\t]*[>|][-+]?(?=\\r?\\n))?(.*(?:\\r?\\n[ \\t]+.*)*)`, 'm').exec(top)?.[1]!
    .replace(/\s+/g, ' ').trim().replace(/^(["'])(.*)\1$/, '$2');
  const [name, description] = [field('name'), field('description')];
  return name && description ? `- ${name} — ${description} (${path})` : `- ${path}`;
}

/** The most of a chat's earlier posts a turn is sent, in characters. The newest are kept. */
const EARLIER_POSTS_CHARS = 60_000;

/** What is shown for a person whose Profile holds no name, or has never answered. */
const NAMELESS = 'someone who has given no name yet';

/** A turn of an app's agent, for what is worked out before its model is called. */
interface AppTurn extends TurnAt { plane: Resources; sources: AppAgentSources; agent: string }

/** The Profiles these people's grants name. */
const profilesOf = (people: GrantedPerson[]): string[] => people.flatMap(({ profileId }) => (profileId ? [profileId] : []));

/** The agent's own name, and the name of each person in a chat by their `sub`, as the Star has them now. */
function namesIn(people: GrantedPerson[], sources: AppAgentSources, agent: string) {
  const names = new Map(people.map(({ sub, profileId }) => [sub, sources.nameOn(profileId)]));
  return { own: sources.nameOn(agent) || NEW_AGENT_NAME, nameOf: (sub: string): string => names.get(sub) || NAMELESS };
}

/** The chat's posts up to the one a turn answers, which is last. A person's later post waits for a
 *  turn of its own, so this one is not sent it. */
function postsUpTo(plane: Resources, chat: string, post: MessageSnapshot): Post[] {
  const posts = postsIn(plane, chat);
  return [
    ...posts.filter((other) => other.id !== post.id && (writtenByAgent(other.meta) || other.validFrom <= post.validFrom)),
    ...posts.filter(({ id }) => id === post.id),
  ];
}

/**
 * Whether the app's agent should answer a post: each one in a chat with one person, one that tags
 * the agent, and one that Clef 2 takes to be for the agent.
 *
 * Every post in a chat that people share comes through here, so it asks other mesh nodes only for
 * what this choice needs: the app's own tags where the post holds an `@`, and the names it lacks.
 */
export async function shouldAnswer({ plane, sources, agent, chat, post }: AppTurn, caller: ModelCaller): Promise<boolean> {
  const people = peopleIn(plane, chat);
  if (people.length <= 1) return true;
  const { content } = plane.doRead(post.id)!.value as Post['value'];
  const mayTag = content.includes('@');
  await plane.actUnderClaimsOf(post.id, post.validFrom, agent,
    () => sources.ask({ settings: mayTag, names: sources.oldNames([agent, ...profilesOf(people)]) }));
  if (mayTag && tagsAgent(content, sources.settings().tags)) return true;
  const { own, nameOf } = namesIn(people, sources, agent);
  return isForAgent(caller, {
    app: sources.app.split('.')[1]!,
    types: Object.keys(plane.installedOntology().fields ?? {}).filter((name) => !name.startsWith('_')),
    agentName: own,
    people: people.map(({ sub }) => nameOf(sub)),
    posts: postsUpTo(plane, chat, post).slice(-CLEF_POSTS)
      .map(({ meta, value }) => ({ from: writtenByAgent(meta) ? own : nameOf(meta.recordedClaims.sub), text: value.content })),
  });
}

/**
 * What the model is sent ahead of a turn's rounds. What stays the same from one turn to the next
 * comes first, since the model's provider keeps the start of a request it has seen. The posts are
 * one JSON object to a line, so no post can be written to look like two.
 */
export async function appAgentMessages({ plane, sources, agent, chat, post }: AppTurn): Promise<TextMessage[]> {
  const people = peopleIn(plane, chat);
  // Under the claims on the post, so each mesh node is asked by the person the turn is for.
  await plane.actUnderClaimsOf(post.id, post.validFrom, agent,
    () => sources.ask({ settings: true, files: true, names: [agent, ...profilesOf(people)] }));
  const { own, nameOf } = namesIn(people, sources, agent);

  const line = ({ validFrom, meta, value }: Post): string => JSON.stringify({
    at: validFrom,
    ...(writtenByAgent(meta) ? { from: `${own} (you)` } : { from: nameOf(meta.recordedClaims.sub), sub: meta.recordedClaims.sub }),
    text: value.content,
  });
  const earlier = postsUpTo(plane, chat, post).map(line);
  const answering = earlier.pop()!;
  // The page shows a chat with one person under this line, and "the second one" can answer it.
  if (people.length === 1) earlier.unshift(JSON.stringify({ from: `${own} (you)`, text: openingLineOf(own, sources.settings().openingLine) }));
  let from = earlier.length;
  for (let chars = 0; from > 0 && (chars += earlier[from - 1]!.length) <= EARLIER_POSTS_CHARS;) from--;

  const guidance = sources.files.open('AGENTS.md');
  const skills = sources.files.all().filter(({ path }) => /^skills\/[^/]+\/SKILL\.md$/.test(path)).map(skillLine);
  const { files } = plane.installedOntology();
  const source = [ONTOLOGY_TYPES_FILE, ONTOLOGY_INDEX_FILE].filter((path) => files[path] !== undefined)
    .map((path) => `\`${path}\`:\n\n\`\`\`ts\n${files[path]}\n\`\`\``);
  return [
    {
      role: 'system',
      content: [
        APP_AGENT_MD.trim(),
        `Your name is ${own}.`,
        ...(guidance ? [`# The app's guidance\n\n${guidance.text.trim()}`] : []),
        ...(skills.length > 0 ? [`# Skills\n\nEach says when to use it. Open its file then, and do as it says.\n\n${skills.join('\n')}`] : []),
        `# The app's data\n\nThese files say what it holds. \`types.d.ts\` has a type for each kind of resource, and \`index.ts\` says what the app sets up as it starts.\n\n${source.join('\n\n')}`,
      ].join('\n\n'),
    },
    {
      role: 'user',
      content: [
        `# This chat\n\n${people.length === 1 ? 'One person is' : 'These people are'} here with you:\n\n${people.map(({ sub }) => `- ${nameOf(sub)}, whose \`sub\` is \`${sub}\``).join('\n')}`,
        ...(from < earlier.length ? [`# The posts so far\n\n${from > 0 ? 'Older ones are left out. ' : ''}The oldest comes first.\n\n${earlier.slice(from).join('\n')}`] : []),
        `# The post to answer\n\n${answering}`,
      ].join('\n\n'),
    },
  ];
}
