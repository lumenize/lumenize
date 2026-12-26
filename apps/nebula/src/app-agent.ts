/**
 * app-agent — what the agent of an app has of its own: its tools, what it asks other mesh nodes for,
 * and what its model is sent first. Its turns run on `agent-turn.ts`, on the app's Star.
 */
import { InvalidArgumentError, isAgentSub, isPersonSub, newContinuation } from '@lumenize/mesh';
import type { Continuation, LmzApi } from '@lumenize/mesh';
import type { AuthClaims, InviteSummary } from '@lumenize/mesh/auth';
import type { AuthFacade } from '@lumenize/mesh/auth/facade';
import type { Profile, ProfileSnapshot } from '@lumenize/mesh/auth/profile';
import { AGENT_SETTINGS_ID, answeredPosts, ANYONE, byMoment, everyoneIn, NEW_AGENT_NAME, openingLineOf, writtenByAgent } from '@lumenize/resources';
import type { GrantedPerson, OrgTree, QueryPage, Resources, ResourcesRequests, Snapshot } from '@lumenize/resources';
import { actForPost, asMessages, Later, postsIn, type AgentTool, type AgentTurns, type Post, type TurnAt } from './agent-turn';
import { openChat, peopleIn, postAsAgent } from './app-chats';
import { promptAttachments, readAttachment, withPictures, type ReadFile } from './attachments';
import { ONTOLOGY_INDEX_FILE, ONTOLOGY_TYPES_FILE } from './build-report';
import { AGENTS_FILES_NODE_ID, type MessageSnapshot } from './chat-constants';
import type { ChatMessage, StoredImagePart } from './codegen-loop';
import { FilesCopy, type CopiedFile } from './files-copy';
import { FirstCalls } from './first-calls';
import type { ModelCaller } from './model-call';
import { APP_AGENT_MD } from './platform-embed';
import { CLEF_POSTS, isForAgent, tagsAgent, tagsOf } from './post-for-agent';
import { queryResources, readResource, resourceToolDefinitions, writeResources } from './resource-tools';
import { clipValue, readLines } from './tool-output';

/** What an app agent's tools work with: the resource plane of its Star, what the Star keeps of the
 *  answers other mesh nodes gave, and the bytes of the files stored under its name. */
export interface AppAgentHost { plane: Resources; sources: AppAgentSources; lmz: () => LmzApi; fileBytes: ReadFile }

const [readDefinition, queryDefinition, writeDefinition] = resourceToolDefinitions({
  where: 'It works on this app\'s own data.',
  holds: 'The app\'s types are in types.d.ts. A query is refused at a node that the person whose post you name may not read, which the root often is, so find the nodes they may read in the grants of the _OrgNode resources.',
  writes: 'It creates, changes, moves and deletes resources of the app\'s types. It changes no orgTree node and no grant. To keep a file from a post, write its whole entry from the post\'s files into a field declared _File, with nothing changed.',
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

/** Refuse a value that names nobody, such as a person's name, before a grant is looked for under it. */
function requireGrantee(sub: string): void {
  if (sub !== ANYONE && !isPersonSub(sub)) throw new InvalidArgumentError(`${JSON.stringify(sub)} is no person's sub, nor "${ANYONE}"`);
}

/** How long a turn waits to hear what became of an invite. */
const INVITE_WAIT_MS = 60_000;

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
    argsType: 'OpenFileArgs', line: 'Looking something up', withoutPost: true,
    run: ({ sources: { files } }, { path, offset }) => {
      const file = files.open(path);
      if (!file) throw new Error(`there is no file at ${JSON.stringify(path)}. The files are ${files.all().map((each) => each.path).join(', ') || 'none'}`);
      return readLines(file.text, path, offset);
    },
  },
  {
    definition: tool('create_node',
      'Create an orgTree node beneath another, and answer its id. Give a thing that someone may want to share on its own, such as one list, a node of its own, and create its resources there. Whoever may read or change the node above may do the same here. The person whose post you name needs write on the node above.',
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
      'Give someone a permission at an orgTree node and everything beneath it, in place of the one granted to them at that node. The answer says what they hold there now. The person whose post you name needs admin on the node. It lasts until someone takes it away, so a yes to tell something once is no yes to this.',
      {
        nodeId: { type: 'string', description: 'The id of the node.' },
        sub: GRANTEE,
        permission: { type: 'string', enum: ['read', 'write', 'admin'], description: 'Each includes the one before it. "anyone" can be given read alone.' },
      }),
    argsType: 'GrantArgs', line: 'Saving a change',
    run: ({ plane }, { nodeId, sub, permission }) => {
      requireGrantee(sub);
      const tree = plane.requests.orgTree(undefined);
      tree.setPermission(nodeId, sub, permission);
      return holdsNow(tree, nodeId, sub);
    },
  },
  {
    definition: tool('revoke',
      'Take away the permission granted to someone at an orgTree node. One granted at a node above still counts here, so the answer says what they hold there now. The person whose post you name needs admin on the node.',
      { nodeId: { type: 'string', description: 'The id of the node.' }, sub: GRANTEE }),
    argsType: 'RevokeArgs', line: 'Saving a change',
    run: ({ plane }, { nodeId, sub }) => {
      requireGrantee(sub);
      const tree = plane.requests.orgTree(undefined);
      tree.revokePermission(nodeId, sub);
      return holdsNow(tree, nodeId, sub);
    },
  },
  {
    definition: tool('find_people',
      'List the people in this app who hold a grant, each by the sub that grants name them by, with their name where they have given one. The grants themselves are in the _OrgNode resources. An admin of the whole workspace may hold no grant, so the list can leave one out.',
      { name: { type: 'string', description: 'A part of a name, to list only the people whose name has it. Left out, everyone.' } }, ['name']),
    argsType: 'FindPeopleArgs', line: 'Looking something up', withoutPost: true,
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
      'Post in another chat, which is opened if it is not there yet: the one of the person whose post you name and the people whose subs you give. Everyone in it reads what you post, and each of them sees it when they next open the app. This chat stays as it is, so tell the person here what you did.',
      {
        people: { type: 'array', items: { type: 'string' }, description: 'The subs of the others in that chat. The person whose post you name is always in it.' },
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
  {
    definition: tool('invite',
      'Invite a person into this app by email, for the person whose post you name. The answer gives the sub of whoever has that address, and says whether they were invited or are a member already. Either way, call open_chat with that sub before you reply, so a chat with the two of them is there when they come: your post in it says who invited them. An invite lets them see nothing else in the app, which takes a grant.',
      { email: { type: 'string', description: 'The address, as the person gave it.' } }),
    argsType: 'InviteArgs', line: 'Inviting someone',
    run: ({ sources }, { email }, { chat, call }) => {
      sources.invite(email, chat, call);
      return new Later(INVITE_WAIT_MS, { error: 'No answer came, so nobody knows whether the invite was sent. Say so, and don\'t send it again unless you are asked to.' });
    },
  },
  {
    definition: tool('read_attachment',
      'Open a file that a resource holds, to see a picture or read a text. The files of the posts you are to answer are open already. A post is a resource too: its id is the post\'s id, and its validFrom is the post\'s at. A picture is shown to you in a message after this round\'s results.',
      {
        resourceId: { type: 'string', description: 'The id of the resource that holds the file.' },
        validFrom: { type: 'string', description: 'The validFrom of that resource, as you read it.' },
        fileId: { type: 'string', description: 'The id of the file, from the _File value that the resource holds.' },
      }),
    argsType: 'ReadAttachmentArgs', line: 'Looking at a file',
    run: ({ plane, fileBytes }, file) => readAttachment(plane.fileIn(file), fileBytes),
  },
  {
    definition: tool('edit_notes',
      'Change your notes about the person whose post you name. You are given them with that person\'s posts in every chat and every workspace of this app. With an anchor, the replacement takes its place, and an empty one removes it. Without an anchor, the replacement is added as a line of its own. Note what they say about themselves that lasts, how they want you to work, and what they ask you to remember. Leave out what the app\'s data already holds, what you only guess, and what they might not want the people who run this app to read.',
      {
        anchor: { type: 'string', description: 'The passage to change, exactly as the notes have it. They hold it once.' },
        replacement: { type: 'string', description: 'What stands there instead, such as "- Allergic to peanuts."' },
      }, ['anchor']),
    argsType: 'EditNotesArgs', line: 'Making a note',
    run: ({ sources }, edit) => sources.editNotes(edit),
  },
];

/** What the model asks of the notes: a passage and what takes its place, or a line to add. */
export interface NotesEdit { anchor?: string; replacement: string }

/**
 * The notes with an edit made in them, or as they are where they already hold what it adds. A turn
 * that is cut off after its write makes the same edit again, and must not add the line twice.
 *
 * @throws where the notes hold the anchor more than once, or lack both it and its replacement. A
 *   passage to remove that they lack is refused too, since the model may have copied it wrong, and
 *   would tell the person that it is gone.
 */
export function withEdit(notes: string, { anchor, replacement }: NotesEdit): string {
  const wanted = replacement.trim();
  if (!anchor?.trim()) {
    if (wanted === '' || `\n${notes}\n`.includes(`\n${wanted}\n`)) return notes;
    return notes ? `${notes}\n${wanted}` : wanted;
  }
  const found = notes.split(anchor).length - 1;
  // Made already: the anchor is gone, or it stands inside what took its place.
  if (wanted !== '' && (found === 0 || replacement.includes(anchor)) && notes.includes(wanted)) return notes;
  if (found === 0) throw new InvalidArgumentError('Your notes don\'t hold that passage, and nothing was changed. Copy it exactly as they have it, unless you have removed it already');
  if (found > 1) throw new InvalidArgumentError(`Your notes hold that ${found} times, and nothing was changed. Name a longer passage that they hold once`);
  const edited = notes.replace(anchor, () => replacement);
  // What an emptied line leaves behind, a bullet say, goes with it.
  return wanted === '' ? edited.split('\n').filter((line) => !/^\s*[-*]?\s*$/.test(line)).join('\n') : edited;
}

/** What the Star keeps of a Profile's answer, and when it last wrote it down. */
interface KnownProfile { name?: string; keptAt: string }

/** How long a kept name is good for, where no turn in a chat with the person has asked since. */
const NAME_KEPT_MS = 24 * 60 * 60 * 1000;

/** The app's `_AgentSettings`, which its Star acts on before it calls the model. */
export interface AgentSettings { tags?: string[]; suggestionChance?: number; speaksFirstAfterDays?: number; openingLine?: string }

const SETTINGS_KEY = 'agent-settings';
const profileKey = (profileId: string): string => `profile:${profileId}`;
const invitedKey = (sub: string): string => `invited:${sub}`;

/** Where the answers to an app's agent's own calls land: to what it asks as a turn starts, each with
 *  the id of the wait that asked, and to an `invite`, with the chat and the call that wait for it. */
export interface AppAgentResults {
  onProfileRead(wait: string, profileId: string, answer?: ProfileSnapshot | Error): void;
  onSettings(wait: string, answer?: Snapshot | null | Error): void;
  onFiles(wait: string, answer?: QueryPage | Error): void;
  /** An answer about the notes, to a read of them or to a write. It is kept nowhere. */
  onNotes(wait: string, answer?: unknown): void;
  onInvited(chat: string, call: string, answer?: InviteSummary | Error): void;
}

/** The mesh node an app's agent runs on. Its own calls name `agentResults` through this type, so a
 *  misnamed one does not compile. The getter carries no `@mesh()`. */
export interface AppAgentNode { readonly agentResults: AppAgentResults }

/**
 * What an app's agent asks other mesh nodes for ahead of a prompt, and what the Star keeps of each
 * answer: the app's settings and files from its Galaxy, and people's names from their Profiles. The
 * daily run that looks for quiet chats asks for the settings too.
 * It also reads and edits the agent's notes about a person. Nothing here stores those, and the turn
 * they are read for keeps them in its record, inside what its model is sent, until it ends.
 */
export class AppAgentSources {
  /** The app's Galaxy, such as `acme.groceries`. */
  readonly app: string;
  readonly files: FilesCopy;
  readonly results: AppAgentResults;
  readonly #kv: DurableObjectStorage['kv'];
  readonly #lmz: () => LmzApi;
  readonly #firstCalls: FirstCalls;

  /** `answered` hands a turn the answer it waits for. */
  constructor({ kv, lmz, app, log, waitMs, answered }: {
    kv: DurableObjectStorage['kv']; lmz: () => LmzApi; app: string; log: string; waitMs: number; answered: AgentTurns<AppAgentHost>['answered'];
  }) {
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
      onNotes: (wait, answer) => this.#firstCalls.answered(wait, 'notes', answer),
      onInvited: (chat, call, answer) => answered(chat, call, this.#invited(answer!)),
    };
  }

  /**
   * Ask for the settings, the files and the names on these Profiles, and wait a few seconds for them.
   * Anyone may read each of them.
   */
  async ask({ settings, files, names = [] }: { settings?: boolean; files?: boolean; names?: string[] }): Promise<void> {
    const lmz = this.#lmz();
    const here = () => newContinuation() as Continuation<AppAgentNode>;
    const galaxy = newContinuation() as Continuation<{ resources: ResourcesRequests }>;
    const calls = new Map<string, (wait: string) => void>();
    if (settings) calls.set('settings', (wait) => lmz.call('GALAXY', this.app, galaxy.resources.read(undefined, AGENT_SETTINGS_ID), here().agentResults.onSettings(wait)));
    if (files) calls.set('files', (wait) => this.files.ask(here().agentResults.onFiles(wait)));
    for (const id of names) {
      calls.set(profileKey(id), (wait) => lmz.call('PROFILE', id, (newContinuation() as Continuation<Profile>).read(), here().agentResults.onProfileRead(wait, id)));
    }
    const make = () => this.#firstCalls.make(calls);
    // An agent principal's claims never leave its mesh node, so where a turn answers nobody the Star
    // asks as itself.
    await (isAgentSub(lmz.callContext.originAuth!.sub) ? lmz.asSystemPrincipal(make) : make());
  }

  /**
   * The notes about the person whose claims are in hand, or `undefined` where nothing is noted or
   * their Profile gave no answer.
   */
  async notes(): Promise<string | undefined> {
    try {
      return (await this.#readNotes()).text;
    } catch { return undefined; } // logged as it came back
  }

  /**
   * Make an edit in the notes about that person. It reads them first, since another turn may have
   * changed them after this one was sent them. Where one writes between that read and this write,
   * the Profile writes nothing and answers what it has now, and the edit is made in that.
   *
   * @throws where the edit cannot be made, and where the Profile fails or gives no answer.
   */
  async editNotes(edit: NotesEdit): Promise<{ saved: true }> {
    let now = await this.#readNotes();
    for (;;) {
      const text = withEdit(now.text, edit);
      if (text === now.text) return { saved: true };
      const { written, ...stands } = await this.#askAboutNotes((profile) => profile.writePrivateNotes(text, now.validFrom),
        'No answer came about your notes, so nobody knows whether the change was saved. Say so if it matters to them');
      if (written) return { saved: true };
      now = stands;
    }
  }

  #readNotes(): Promise<Awaited<ReturnType<Profile['readPrivateNotes']>>> {
    return this.#askAboutNotes((profile) => profile.readPrivateNotes(), 'Your notes could not be read, so nothing was changed');
  }

  /** Ask the Profile of that person. Throws `unanswered` where no answer comes in time. */
  async #askAboutNotes<T>(call: (profile: Continuation<Profile>) => Continuation<Promise<T>>, unanswered: string): Promise<T> {
    const lmz = this.#lmz();
    const { profileId } = lmz.callContext.originAuth!.claims as unknown as AuthClaims;
    const answers = await this.#firstCalls.make(new Map([['notes', (wait) => lmz.call('PROFILE', profileId,
      call(newContinuation() as Continuation<Profile>), (newContinuation() as Continuation<AppAgentNode>).agentResults.onNotes(wait))]]));
    if (!answers.has('notes')) throw new Error(unanswered);
    const answer = answers.get('notes');
    if (answer instanceof Error) throw answer;
    return answer as T;
  }

  /** Ask for an invite into this app, in the name of the person whose claims are in hand. */
  invite(email: string, chat: string, call: string): void {
    const lmz = this.#lmz();
    const { profileId } = lmz.callContext.originAuth!.claims as unknown as AuthClaims;
    lmz.call('AUTH_FACADE', undefined,
      (newContinuation() as Continuation<AuthFacade>).invite(lmz.instanceName!, [{ email }], this.nameOn(profileId)),
      (newContinuation() as Continuation<AppAgentNode>).agentResults.onInvited(chat, call));
  }

  /** What the model reads of an invite's answer. The Profile it names is kept, for
   *  {@link invitedProfile}, since the person has no grant yet to hold it. */
  #invited(answer: InviteSummary | Error): { result: unknown } | { error: string } {
    if (answer instanceof Error) return { error: answer.message };
    const [person] = answer.results;
    if (!person) return { error: answer.errors.map(({ error }) => error).join('\n') };
    this.#kv.put(invitedKey(person.sub), person.profileId);
    return { result: { sub: person.sub, outcome: person.outcome } };
  }

  /** The Profile of someone the agent has invited, as the Registry named it. */
  invitedProfile(sub: string): string | undefined { return this.#kv.get<string>(invitedKey(sub)); }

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

/** What stands in the place of a post to answer, in a turn where the agent speaks first. */
const SPEAK_FIRST = '# You speak first\n\nThis chat has gone quiet, so there is no post to answer. Write one now, with an idea that the app\'s guidance has for a quiet chat. Nobody asked for this, so you can\'t read or change the app\'s data until they answer.';

/** What a reply is told that was drawn, and what any other is. Told nothing, the model takes "in some of
 *  your replies" as its own to judge, and suggests far more often than the app asked. */
const SUGGEST_NOW = '# A suggestion\n\nThis reply gets one of the suggestions that the app\'s guidance has for some of your replies. End with it.';
const SUGGEST_NONE = '# No suggestion\n\nThis reply gets none of the suggestions that the app\'s guidance has for some of your replies. One that has a condition of its own still goes in where that is met.';

/** A turn of an app's agent, for what is worked out before its model is called. */
interface AppTurn extends TurnAt { plane: Resources; sources: AppAgentSources; agent: string }
/** One whose prompt, or a later message of it, is made from the posts in `thread`. */
interface AppPromptTurn extends AppTurn { fileBytes: ReadFile; thread: Post[] }

/** A post's text and the name of each of its files, since a post may hold a file and no text. */
const withFileNames = ({ content, attachments = [] }: Post['value']): string => [content, ...attachments.map(({ name }) => `[${name}]`)].join(' ').trim();

/** The Profiles these people's grants name. */
const profilesOf = (people: GrantedPerson[]): string[] => people.flatMap(({ profileId }) => (profileId ? [profileId] : []));

/** The agent's own name, and the name of each person in a chat by their `sub`, as the Star has them now. */
function namesIn(people: GrantedPerson[], sources: AppAgentSources, agent: string) {
  const names = new Map(people.map(({ sub, profileId }) => [sub, sources.nameOn(profileId)]));
  return { own: sources.nameOn(agent) || NEW_AGENT_NAME, nameOf: (sub: string): string => names.get(sub) || NAMELESS };
}

/**
 * The ones of these posts that the app's agent should answer: each one in a chat with one person, one
 * that tags the agent, and one that Clef 2 takes to be for the agent.
 *
 * Every post in a chat that people share comes through here, so it asks other mesh nodes only for
 * what this choice needs: the app's own tags where a post holds an `@`, the agent's name, which its
 * user-developer may have changed since the last turn, and the people's names it lacks.
 */
export async function postsForAgent({ plane, sources, agent, chat, posts }: AppTurn, caller: ModelCaller): Promise<MessageSnapshot[]> {
  const people = peopleIn(plane, chat);
  if (people.length <= 1) return posts;
  const thread = postsIn(plane, chat);
  const asked = posts.map(({ id }) => thread.findIndex((post) => post.id === id));
  const mayTag = asked.some((at) => thread[at]!.value.content.includes('@'));
  await actForPost(plane, agent, posts[0], () => sources.ask({ settings: mayTag, names: [agent, ...sources.oldNames(profilesOf(people))] }));
  const { own, nameOf } = namesIn(people, sources, agent);
  const types = Object.keys(plane.installedOntology().fields ?? {}).filter((name) => !name.startsWith('_'));
  const forAgent = await Promise.all(asked.map((at) => {
    const { id, value: { content } } = thread[at]!;
    if (tagsAgent(content, sources.settings().tags)) return true;
    return isForAgent({ ...caller, about: { ...caller.about, post: id } }, {
      app: sources.app.split('.')[1]!, types, agentName: own, people: people.map(({ sub }) => nameOf(sub)),
      posts: thread.slice(0, at + 1).slice(-CLEF_POSTS)
        .map(({ meta, value }) => ({ from: writtenByAgent(meta) ? own : nameOf(meta.recordedClaims.sub), text: withFileNames(value) })),
    });
  }));
  return posts.filter((_, i) => forAgent[i]);
}

/** One post as the model is sent it: a JSON object on a line of its own, so no post can be written to
 *  look like two. */
const lineOf = ({ id, validFrom, meta, value }: Post, { own, nameOf }: ReturnType<typeof namesIn>): string => JSON.stringify({
  id, at: validFrom,
  ...(writtenByAgent(meta) ? { from: `${own} (you)` } : { from: nameOf(meta.recordedClaims.sub), sub: meta.recordedClaims.sub }),
  text: value.content,
  ...(value.attachments?.length ? { files: value.attachments } : {}),
});

/** The notes about each person whose first post for the turn to answer is in `thread`, beside their
 *  `sub`. Each person's are read under the claims on that post. */
async function notesAbout({ plane, sources, agent, posts, thread }: AppPromptTurn): Promise<Array<{ sub: string; text: string }>> {
  const firsts = new Map<string, MessageSnapshot>();
  for (const post of posts) {
    const { sub } = plane.doRead(post.id)!.meta.recordedClaims;
    if (!firsts.has(sub)) firsts.set(sub, post);
  }
  const theirs = [...firsts].filter(([, { id }]) => thread.some((post) => post.id === id));
  const notes = await Promise.all(theirs.map(async ([sub, post]) => ({ sub, text: await actForPost(plane, agent, post, () => sources.notes()) })));
  return notes.flatMap(({ sub, text }) => (text ? [{ sub, text }] : []));
}

/** How much {@link writtenSince} says: the newest few of the agent's own posts, and the newest few that
 *  each person wrote after one. A long post of the agent's is cut to its end, where it asks something, and
 *  one of a person's to its start. */
const [OWN_POSTS, OWN_CHARS, THEIR_POSTS, THEIR_CHARS] = [5, 1_000, 10, 200];

/**
 * The agent's newest posts in the chat, each with what the people this turn answers have written since. A
 * model left to work this out from the times of the posts takes Sam's "sure" to one thing for a yes to
 * what it asked him a moment later. So it is told who has written nothing since, and what the others
 * wrote. A post that no turn answers was for someone else, and is said to be: Sam's "sure" may be to
 * Sally, who had asked him to fetch the kids. Only those who wrote a post for this turn to answer are
 * told of, because a call can use nobody else's yes.
 */
function writtenSince({ plane, chat, posts, thread }: AppPromptTurn, nameOf: (sub: string) => string): string[] {
  // A post after the last one in `thread` is for the next message, so nobody has said yet whom it is for.
  const all = postsIn(plane, chat).filter((post) => byMoment(post, thread.at(-1)!) <= 0);
  const answered = new Set([...posts.map(({ id }) => id), ...answeredPosts(asMessages(all))]);
  const askers = new Set(all.filter(({ id }) => posts.some((post) => post.id === id)).map(({ meta }) => meta.recordedClaims.sub));
  const own = all.flatMap((post, i) => (writtenByAgent(post.meta) ? [{ said: post.value.content, after: all.slice(i + 1) }] : [])).slice(-OWN_POSTS);
  if (own.length === 0) return [];
  const told = own.map(({ said, after }) => {
    const lines = [...askers].map((sub) => {
      const theirs = after.filter(({ meta }) => meta.recordedClaims.sub === sub);
      if (theirs.length === 0) return `- ${nameOf(sub)} has written nothing since, so has not answered it.`;
      const quoted = theirs.slice(-THEIR_POSTS).map(({ id, value }) => {
        const text = withFileNames(value);
        return `${JSON.stringify(text.length > THEIR_CHARS ? `${text.slice(0, THEIR_CHARS)}…` : text)}, in the post \`${id}\`${answered.has(id) ? '' : ', which was for someone else'}`;
      });
      return `- ${nameOf(sub)} has written ${theirs.length > THEIR_POSTS ? `${theirs.length} posts since, and these are the newest` : 'this since'}: ${quoted.join('; then ')}`;
    });
    return `You posted this:\n\n${JSON.stringify(said.length > OWN_CHARS ? `…${said.slice(-OWN_CHARS)}` : said)}\n\n${lines.join('\n')}`;
  });
  return [`# What has been written since your posts\n\n${told.join('\n\n')}`];
}

/**
 * What a message says of the posts in `thread` that the agent is to answer: the notes about who wrote
 * them, which ones they are, and the files they hold. `lead` begins the list, `others` says why the rest
 * are not on it, and `shownBytes` is the size of the pictures the turn has been shown already.
 *
 * Each message has {@link writtenSince} too. A model told of that only as the turn began still takes
 * Sam's "sure" for a yes, once Sally's next post asks for the answer. In a chat with several people, each
 * message also says who reads the reply. Without it, a model that answers Sam sometimes tells him what is
 * on his own list, and so tells Sally.
 */
async function whatToAnswer(turn: AppPromptTurn, { notes, nameOf, lead, others, shownBytes }: {
  notes: Awaited<ReturnType<typeof notesAbout>>; nameOf: (sub: string) => string; lead: string; others: string; shownBytes: number;
}): Promise<{ parts: string[]; pictures: StoredImagePart[] }> {
  const { plane, chat, posts, thread, fileBytes } = turn;
  const people = peopleIn(plane, chat);
  const asked = thread.filter(({ id }) => posts.some((post) => post.id === id));
  const { text: files, pictures } = await promptAttachments(asked.flatMap(({ value }) => value.attachments ?? []), fileBytes, shownBytes);
  const list = asked.map(({ id, meta }) => `- the post \`${id}\`, from ${nameOf(meta.recordedClaims.sub)}`).join('\n');
  return {
    parts: [
      ...notes.map(({ sub, text }) => `# Your notes about ${nameOf(sub)}\n\n${text}`),
      `# What to answer\n\n${asked.length > 0 ? `${lead}\n\n${list}\n\n${others}` : 'None of those posts is for you.'}`,
      ...writtenSince(turn, nameOf),
      ...(files ? [files] : []),
      ...(people.length > 1 ? [`# Who reads your reply\n\n${people.map(({ sub }) => nameOf(sub)).join(', ')}. What you tell one of them, you tell them all.`] : []),
    ],
    pictures,
  };
}

/**
 * What the model is sent as a turn starts. What stays the same from one turn to the next comes first,
 * since the model's provider keeps the start of a request it has seen.
 *
 * `draw` is a number from 0 up to 1, drawn for this turn. It decides whether a reply gets the
 * suggestion that the app wants in only some of them, since a model does not keep to a rate it is told.
 */
export async function appAgentMessages(turn: AppPromptTurn & { draw: number }): Promise<ChatMessage[]> {
  const { plane, sources, agent, chat, posts, thread, draw } = turn;
  const people = peopleIn(plane, chat);
  const [notes] = await Promise.all([
    notesAbout(turn),
    actForPost(plane, agent, posts[0], () => sources.ask({ settings: true, files: true, names: [agent, ...profilesOf(people)] })),
  ]);
  const names = namesIn(people, sources, agent);
  const { own, nameOf } = names;
  const { openingLine, suggestionChance = 0, tags } = sources.settings();
  const { parts, pictures } = posts.length > 0
    ? await whatToAnswer(turn, { notes, nameOf, lead: 'Your reply answers:', others: 'The other posts are answered already, or are for someone else.', shownBytes: 0 }) : { parts: [SPEAK_FIRST], pictures: [] };

  const lines = thread.map((post) => lineOf(post, names));
  // The first post to answer and what came after it are always sent, and so many of the ones before it.
  let from = posts.length > 0 ? thread.findIndex(({ id }) => id === posts[0]!.id) : lines.length;
  // The page shows a chat with one person under this line, and "the second one" can answer it.
  if (people.length === 1) { lines.unshift(JSON.stringify({ from: `${own} (you)`, text: openingLineOf(own, openingLine) })); from++; }
  for (let chars = 0; from > 0 && (chars += lines[from - 1]!.length) <= EARLIER_POSTS_CHARS;) from--;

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
        `Your name is ${own}. A post that says ${tagsOf(tags).map((tag) => `@${tag}`).join(' or ')} is talking to you, whatever your name is.`,
        ...(guidance ? [`# The app's guidance\n\n${guidance.text.trim()}`] : []),
        ...(skills.length > 0 ? [`# Skills\n\nEach says when to use it. Open its file then, and do as it says.\n\n${skills.join('\n')}`] : []),
        `# The app's data\n\nThese files say what it holds. \`types.d.ts\` has a type for each kind of resource, and \`index.ts\` says what the app sets up as it starts.\n\n${source.join('\n\n')}`,
      ].join('\n\n'),
    },
    {
      role: 'user',
      content: withPictures([
        `# This chat\n\n${people.length === 1 ? 'One person is' : 'These people are'} here with you:\n\n${people.map(({ sub }) => `- ${nameOf(sub)}, whose \`sub\` is \`${sub}\``).join('\n')}`,
        ...(from < lines.length ? [`# The posts so far\n\n${from > 0 ? 'Older ones are left out. ' : ''}The oldest comes first.\n\n${lines.slice(from).join('\n')}`] : []),
        ...parts,
        ...(posts.length > 0 ? [draw < suggestionChance ? SUGGEST_NOW : SUGGEST_NONE] : []),
      ].join('\n\n'), pictures),
    },
  ];
}

/** What the model is sent of the posts that came while a turn ran, ahead of its next call. */
export async function appAgentLaterMessages(turn: AppPromptTurn & { shownBytes: number }): Promise<ChatMessage[]> {
  const { plane, sources, agent, chat, thread, shownBytes } = turn;
  const notes = await notesAbout(turn);
  const names = namesIn(peopleIn(plane, chat), sources, agent);
  const { parts, pictures } = await whatToAnswer(turn, { notes, nameOf: names.nameOf, lead: 'Your reply answers these too:', others: 'Any other new post is for someone else.', shownBytes });
  return [{
    role: 'user',
    content: withPictures([
      `# New posts\n\nThese came while you worked.\n\n${thread.map((post) => lineOf(post, names)).join('\n')}`, ...parts,
    ].join('\n\n'), pictures),
  }];
}
