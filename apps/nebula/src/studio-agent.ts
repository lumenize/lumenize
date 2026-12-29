/**
 * studio-agent — what Studio's agent hands the turn code it shares with an app's agent (`agent-turn.ts`):
 * its tools, what its model is sent, and what a turn's reply and `TurnSummary` say. `galaxy.ts` hosts it,
 * and `codegen-loop.ts` holds the tools' definitions and the contract its model reads first.
 */
import { debug } from '@lumenize/debug';
import { NEBULA_SUB } from '@lumenize/mesh/auth';
import { waitingPosts, writtenByAgent, type InstallOntologyVersionAnswer, type OrgNodeValue, type Resources, type WireOperationDescriptor } from '@lumenize/resources';
import { isOntologyHookError } from '@lumenize/resources/errors';
import { actForPost, asMessages, asRan, everyPage, MODEL_CALL_FAILED, postsIn, type AgentTool, type CallAt, type EndedTurn, type Later, type Post, type RanCall, type StopReason, type TurnAt } from './agent-turn';
import { attachmentLabel, promptAttachments, withPictures, type AttachmentRead, type NamedFile, type ReadFile } from './attachments';
import { labelsOf, NAMELESS, type ProfileNames } from './profile-names';
import { asJson, fenced, oneLine, setIn } from './prompt-text';
import { buildIsClean, buildNeverRan, formatProblemsInline, problemsOf, problemsOfRecord, stepFailed, stepOk, type BuildReport } from './build-report';
import { MESSAGES_NODE_ID, type MessageSnapshot, type TurnSummary } from './chat-constants';
import { CODEGEN_TOOLS, HISTORY_HEADER, TOOL_CONTRACT } from './codegen-loop';
import type { FileListing, GrepAnswer, GrepOptions, PictureRead } from './file-tools';
import { gitSubcommand, gitWroteWorkspace, type GitResult } from './git-tool';
import type { ModelCaller } from './model-call';
import { assertModelPath, isMissing, resolveModelPath } from './model-paths';
import { ran, type ChatMessage, type StoredImagePart, type StoredRound } from './model-reply';
import { peopleInStudio, TURN_SUMMARIES } from './participants';
import { PLATFORM_AGENTS_MD } from './platform-embed';
import { inPlatform, readPlatformFile } from './platform-files';
import { CLEF_POSTS, inStudio, isForAgent, tagsAgent } from './post-for-agent';
import type { QueryResourcesArgs, WriteAnswer } from './resource-tools';
import { modelText, readLines } from './tool-output';
import { withFileNames, writtenSince } from './written-since';
import { formatProblems } from './thought-process';

/**
 * What the tools of Studio's agent are handed, and all they may call of the Galaxy. Each method runs under
 * the claims on the post its call is for, and makes the checks of its own that it needs beyond
 * {@link StudioHost.requireChatFloor}. A throw is the call's error, which the model reads.
 */
export interface StudioHost {
  /** Throws where whoever wrote the post may no longer post in the chat. */
  requireChatFloor(): void;
  /** A file of the app's own, whole. */
  readSource(path: string): Promise<string>;
  /** A file of a reference, whole, or the bytes of a picture there. */
  readReference(path: string): Promise<string | PictureRead>;
  /** Write a file of the app's own and commit it. */
  writeSource(path: string, content: string): Promise<{ oid: string; path: string }>;
  /** Open a file that a post in the chat holds. Throws for one the model can't read. */
  readAttachment(id: string): Promise<AttachmentRead>;
  /** Copy a text file that a post holds into the app's own files, its bytes unchanged, and commit it. */
  keepAttachment(id: string, path: string): Promise<{ oid: string; path: string }>;
  /** Run one git command. What git answers is the result, a failure included. */
  runGit(args: string[]): Promise<GitResult>;
  listFiles(path: string): Promise<FileListing>;
  grepFiles(pattern: string, path: string, options: GrepOptions): Promise<GrepAnswer>;
  removeReference(name: string): Promise<{ removed: string }>;
  readResource(id: string, offset?: number): unknown;
  queryResources(query: QueryResourcesArgs): unknown;
  writeResources(ops: Record<string, WireOperationDescriptor>): Promise<WriteAnswer>;
  /** Invite a person into the app, as a collaborator or as an admin of it. Only an admin may. */
  invite(email: string, scopeAdmin?: boolean): unknown;
  /** Give the app's agent a name, a picture or both. Only an admin may. */
  setAgentProfile(change: AgentProfileChange): unknown;
  /** Have a preview tab of whoever wrote the post run `code`. The answer comes later. */
  runInTab(tab: string, code: string, at: CallAt): Later;
  /** Build the app. The report comes back at once, and what `.dev` says of a new ontology version later. */
  buildForTurn(options: { preview?: boolean }, at: CallAt): Promise<BuildReport | Later>;
  /** Keep the content of a file the model read, so that a round holds only its id. */
  writeBlob(content: string | Uint8Array): Promise<string>;
  readBlob(oid: string): Promise<string>;
  /** Start the build box ahead of the build that a write leads to. Only a run's first call does anything. */
  warmBuildBox(): void;
}

/** What `set_agent_profile` changes: the name, and the picture as the id of a post's file. */
export interface AgentProfileChange { name?: string; pictureId?: string }

/** What came of the install a build's landing sent `.dev`: its answer, or the Error it rejected the
 *  install with, or our line for an answer that never came. */
export type InstallOutcome = InstallOntologyVersionAnswer | { error: unknown };

/** A `build` call's result: its report, and once `.dev` has answered, `install`. */
type BuildCallResult = BuildReport & { install?: InstallOutcome };

/** What a `mark_complete` with a blank message is told. */
export const EMPTY_MESSAGE = 'mark_complete\'s message is empty. Write the message everyone in the chat reads, then call mark_complete again.';

/** The answer to a path under `.universe/`, which is kept for a layer that does not exist yet. */
export const UNIVERSE_RESERVED_MESSAGE = '.universe/ is reserved — no Universe layer exists yet';

// ─── The tools ───────────────────────────────────────────────────────────────

const define = (name: (typeof CODEGEN_TOOLS)[number]['function']['name'], argsType: string): Pick<AgentTool<StudioHost>, 'definition' | 'argsType'> =>
  ({ definition: CODEGEN_TOOLS.find((tool) => tool.function.name === name)!, argsType });

/** The error for a read that found no file, which names the path as the model wrote it. */
function noSuchFile(path: string, e: unknown): unknown {
  return isMissing(e) ? new Error(`no such file: ${path}`) : e;
}

/** The file at a path `read_file` was given, whole: the platform's own, a reference's or the app's. */
async function openFile(host: StudioHost, path: string): Promise<string | PictureRead> {
  const { rel, inReferences } = resolveModelPath(path);
  if (inPlatform(rel)) return readPlatformFile(rel);
  if (rel.startsWith('.universe/')) throw new Error(UNIVERSE_RESERVED_MESSAGE);
  try { return await (inReferences ? host.readReference(path) : host.readSource(path)); } catch (e) { throw noSuchFile(path, e); }
}

/** A text the model read, as a round holds it: its size and the id it is kept under, and never the text,
 *  since everyone who can read the chat can read the round. */
const keptText = async (host: StudioHost, named: object, text: string): Promise<object> =>
  ({ ...named, bytes: new TextEncoder().encode(text).length, oid: await host.writeBlob(text) });

const boxFailed = ({ name, result, error }: RanCall): boolean => name === 'build' && error === undefined && stepFailed((result as BuildReport).container);

/**
 * Studio's tools. `mark_complete` ends the turn and names no post. Of the others, one that {@link AgentTool.mayRepeat}
 * is rightly called again with the same arguments: a build after a fix, a read after a change, and a run in a
 * persona's tab, which opens a few seconds after its invite.
 */
const TOOLS: ReadonlyArray<AgentTool<StudioHost>> = [
  {
    ...define('read_file', 'ReadFileArgs'), mayRepeat: true,
    line: ({ path }) => `read ${path}`,
    run: async (host, { path, offset }: { path: string; offset?: number }) => {
      const read = await openFile(host, path);
      if (typeof read === 'string') return keptText(host, { path }, readLines(read, path, offset));
      const { bytes, mediaType } = read;
      return { file: { name: path, type: mediaType }, picture: { type: 'image', mediaType, bytes: bytes.length, oid: await host.writeBlob(bytes) } };
    },
    forModel: async (host, { path, oid }: { path: string; oid: string }) => ({ path, content: await host.readBlob(oid) }),
  },
  {
    ...define('read_attachment', 'ReadAttachmentArgs'), mayRepeat: true,
    line: (_, { name, file }: Partial<NamedFile> & { file?: NamedFile }) => `opened ${file?.name ?? name}`,
    run: async (host, { id }: { id: string }) => {
      const read = await host.readAttachment(id);
      return 'picture' in read ? read : keptText(host, read.file, read.text);
    },
    forModel: async (host, { id, name, oid }: NamedFile & { oid: string }) => ({ id, name, content: await host.readBlob(oid) }),
  },
  {
    ...define('keep_attachment', 'KeepAttachmentArgs'),
    line: (_, { kept }) => `kept ${kept}`,
    run: async (host, { id, path }: { id: string; path: string }) => {
      host.warmBuildBox();
      const written = await host.keepAttachment(id, path);
      return { kept: written.path, oid: written.oid };
    },
  },
  {
    ...define('write_file', 'WriteFileArgs'),
    line: (_, { written }) => `wrote ${written}`,
    run: async (host, { path, content }: { path: string; content: string }) => {
      host.warmBuildBox();
      const written = await host.writeSource(path, content);
      return { written: written.path, oid: written.oid };
    },
  },
  {
    ...define('edit_file', 'EditFileArgs'),
    line: (_, { edited }) => `edited ${edited}`,
    run: async (host, { path, anchor, replacement }: { path: string; anchor: string; replacement: string }) => {
      host.warmBuildBox();
      assertModelPath(path, { write: true }); // the rule for a write, ahead of the read
      if (anchor.length === 0) throw new Error(`edit_file: an empty anchor matches everywhere in ${path} — nothing written`);
      const content = await host.readSource(path).catch((e: unknown) => { throw noSuchFile(path, e); });
      const count = content.split(anchor).length - 1;
      if (count === 0) throw new Error(`edit_file: anchor not found in ${path} — nothing written; read the file and quote it exactly`);
      if (count > 1) throw new Error(`edit_file: anchor matches ${count} times in ${path} — nothing written; widen it so it matches once`);
      const edited = await host.writeSource(path, content.replace(anchor, () => replacement)); // a function, so `$&` is no pattern
      return { edited: edited.path, oid: edited.oid };
    },
  },
  {
    ...define('build', 'BuildArgs'), mayRepeat: true,
    line: 'building…',
    run: async (host, { preview }: { preview?: boolean }, at) => {
      try {
        return await host.buildForTurn({ preview }, at);
      } catch (e) {
        if (e instanceof Error && e.name === 'PermissionDeniedError') throw e;
        return buildNeverRan(e instanceof Error ? e.message : String(e)); // so the model reads it as a box that failed
      }
    },
    toFix: ({ result }, before) => {
      const report = result as BuildCallResult;
      const fix = report.install && installFeedback(report.install);
      return [
        ...(fix ? [fix] : []),
        ...(stepFailed(report.container) ? [buildUnavailableFeedback(report, before)]
          : buildIsClean(report) ? [] : [buildReportFeedback(report, before)]),
      ];
    },
    ends: (call, before) => (boxFailed(call) && before.some(boxFailed)
      ? { stop: 'build-unavailable', detail: 'the container step failed twice in one turn' } : undefined),
  },
  {
    ...define('invite', 'InviteArgs'),
    line: ({ email }) => `invited ${email}`,
    run: (host, { email, scopeAdmin }: { email: string; scopeAdmin?: boolean }) => host.invite(email, scopeAdmin),
  },
  {
    ...define('set_agent_profile', 'SetAgentProfileArgs'),
    line: () => 'changed the app\'s agent',
    run: (host, change: AgentProfileChange) => host.setAgentProfile(change),
  },
  {
    ...define('run_in_tab', 'RunInTabArgs'), mayRepeat: true,
    line: ({ tab }) => `asked the ${tab} tab to run code`,
    run: (host, { tab, code }: { tab: string; code: string }, at) => host.runInTab(tab, code, at),
  },
  {
    ...define('git', 'GitArgs'), mayRepeat: true,
    // The subcommand alone: an argument can be anything a person typed.
    line: ({ args }) => `git ${gitSubcommand(args)}`.trimEnd(),
    run: async (host, { args }: { args: string[] }) => {
      const result = await host.runGit(args);
      if (gitWroteWorkspace(args, result)) host.warmBuildBox();
      return result;
    },
  },
  {
    ...define('list_files', 'ListFilesArgs'), mayRepeat: true,
    line: ({ path }) => `listed ${path}`,
    run: (host, { path }: { path: string }) => host.listFiles(path),
  },
  {
    ...define('grep', 'GrepArgs'), mayRepeat: true,
    line: ({ path }) => `searched ${path}`,
    run: (host, { pattern, path, ...options }: { pattern: string; path: string } & GrepOptions) => host.grepFiles(pattern, path, options),
  },
  {
    ...define('remove_reference', 'RemoveReferenceArgs'),
    line: (_, { removed }) => `removed ${removed}`,
    run: (host, { name }: { name: string }) => host.removeReference(name),
  },
  {
    ...define('read_resource', 'ReadResourceArgs'), mayRepeat: true,
    line: () => 'read a resource',
    run: (host, { id, offset }: { id: string; offset?: number }) => host.readResource(id, offset),
  },
  {
    ...define('query_resources', 'QueryResourcesArgs'), mayRepeat: true,
    line: ({ typeName }) => `looked up ${typeName}`,
    run: (host, query: QueryResourcesArgs) => host.queryResources(query),
  },
  {
    ...define('write_resources', 'WriteResourcesArgs'),
    line: () => 'changed the app\'s settings',
    run: (host, { ops }: { ops: Record<string, WireOperationDescriptor> }) => host.writeResources(ops),
  },
  {
    ...define('mark_complete', 'MarkCompleteArgs'), namesNoPost: true,
    run: (_, { message }: { message: string }) => {
      if (message.trim() === '') throw new Error(EMPTY_MESSAGE);
      return { ok: true };
    },
    ends: ({ args }) => ({ stop: 'complete', detail: 'mark_complete', reply: args.message }),
  },
];

/** {@link TOOLS}, with the chat floor checked just before each call that names a post, so that a tool added
 *  there has the check too. */
export const STUDIO_TOOLS: ReadonlyArray<AgentTool<StudioHost>> = TOOLS.map((tool) => (tool.namesNoPost ? tool : {
  ...tool,
  run: (host, args, at) => {
    host.requireChatFloor();
    return tool.run(host, args, at);
  },
}));

/** What the model is told of a call whose arguments are not JSON. A file too long for one reply is the
 *  usual cause, and a model that isn't told sends the same file again. */
export const NOT_JSON_ADVICE = 'If they were cut off, your reply reached its length limit: write a smaller file, moving part of it into `src/components/*.vue`, and add the rest with edit_file.';

/** Each path that a turn's calls wrote, once, in the order they first wrote it. */
const pathsWritten = (calls: readonly RanCall[]): string[] => [...new Set(calls.flatMap(({ name, result, error }) => {
  if (error !== undefined) return [];
  const { written, edited, kept } = (name === 'write_file' || name === 'edit_file' || name === 'keep_attachment' ? result : {}) as { written?: string; edited?: string; kept?: string };
  return written ?? edited ?? kept ?? [];
}))];

const filesWritten = (calls: readonly RanCall[]): string => `Files written this turn: ${oneLine(pathsWritten(calls).join(', ')) || '(none)'}`;

/**
 * What the model is told after a build whose container step failed: the box did not run, so nothing the
 * model writes can change that in this turn. A second such build ends the turn.
 */
function buildUnavailableFeedback({ container }: BuildReport, before: readonly RanCall[]): string {
  return (
    `The build box did not run, so nothing was built:\n${fenced((container as { tail: string }).tail)}\n\n` +
    `${filesWritten(before)}\n\n` +
    `This is not something the code can fix. Do not call build again this turn: finish any edits ` +
    `you still need, then reply to the user with what you changed and that nothing was built this turn.`
  );
}

/** What the model is told after a build that failed or found something: what each step said, and to fix it.
 *  How to read a failed step is in its own text, and how to land the build anyway is on the tool. */
function buildReportFeedback(report: BuildReport, before: readonly RanCall[]): string {
  const parts: string[] = [];
  for (const [name, step] of [['ontology', report.ontology], ['bundle', report.bundle]] as const) {
    if (stepFailed(step)) parts.push(`${name} step failed:\n${fenced((step as { tail: string }).tail)}`);
  }
  parts.push(...formatProblems(problemsOf(report)));
  return (
    `The build reported problems.\n\n${parts.join('\n\n')}\n\n` +
    `${filesWritten(before)}\n\n` +
    `Fix and call build again.`
  );
}

/**
 * What the model is told after a build whose install `.dev` answered with something the app's source can
 * fix, or `undefined`. A hook that threw or outlasted its bound left `.dev` on its old version. A create the
 * host refused, such as one that met a slug another node holds under the same parent, made nothing while the
 * version installed. A version another build replaced, a refusal of the install itself and an answer that
 * never arrived are nothing the source can change, so the model reads them on the call and has nothing to fix.
 */
function installFeedback(install: InstallOutcome): string | undefined {
  if ('error' in install) {
    const { error } = install;
    if (!isOntologyHookError(error)) return undefined;
    return (
      `The build landed, but .dev did not install its ontology version: the onNewOntologyVersion hook ` +
      `in src/ontology/index.ts failed, so .dev still runs the version before it.\n${fenced(error.message)}\n\n` +
      `Fix the hook and call build again.`
    );
  }
  if (install.refused.length === 0) return undefined;
  return (
    `.dev installed ontology version ${install.version}, but the host refused some of its hook's calls, ` +
    `so they changed nothing:\n${fenced(modelText(install.refused))}\n\n` +
    `Fix them in src/ontology/index.ts and call build again.`
  );
}

// ─── What the model is sent ──────────────────────────────────────────────────

/** The line ahead of the app's own `AGENTS.md`, so the model knows which layer it is reading. */
export const GALAXY_LAYER_PREFACE = "The Workspace's AGENTS.md, on how this app is built — the layer below the platform's. It adds to the platform guidance and never subtracts from it; keep it current (see the platform guidance):";

/** The line ahead of the first post that a turn is to answer, and of what was written after it. */
const NEWEST_HEADER = 'The newest posts in the chat, oldest first:';

/**
 * The most a turn is sent of the posts ahead of the first one to answer, in bytes: about half of the
 * model's 1,048,576 tokens. A line of the chat came to between 2.1 bytes a token, for posts of 20
 * characters, and 4.2, for posts of 2,000 (measured 2026-12-28 on DeepSeek V4.1 Flash 1214). The rest of
 * the window is for the guidance, the app's source and what the tools answer.
 */
export const EARLIER_POSTS_BYTES = 1_500_000;
/** How much is left out at a time. Leaving out one more post at every turn would change the start of the
 *  chat each time, and the model's provider keeps what it has read only while the start stays the same. */
const LEFT_OUT_STEP_BYTES = 150_000;

/** How many of `lines`, from the oldest, a turn leaves out so that the others fit in {@link EARLIER_POSTS_BYTES}. */
export function leftOutOf(lines: readonly string[]): number {
  const encoder = new TextEncoder();
  const sizes = lines.map((line) => encoder.encode(line).length);
  const over = sizes.reduce((sum, size) => sum + size, 0) - EARLIER_POSTS_BYTES;
  if (over <= 0) return 0;
  let toLeave = Math.ceil(over / LEFT_OUT_STEP_BYTES) * LEFT_OUT_STEP_BYTES;
  return sizes.findIndex((size) => (toLeave -= size) <= 0) + 1;
}

/** What the model is told of the posts left out, with the call that reads them. No index holds when a post
 *  was written, so the call has to allow a scan. */
function leftOutNote(leftOut: readonly Post[]): string {
  const [from, to] = [leftOut[0]!.validFrom, leftOut.at(-1)!.validFrom];
  const query = { typeName: '_ChatMessage', nodeId: MESSAGES_NODE_ID, filter: { 'meta.validFrom': { $gte: from, $lte: to } }, allowScan: true } satisfies QueryResourcesArgs;
  return `The chat is long, so its oldest posts are left out: ${leftOut.length} of them, written from ${from} to ${to}. ` +
    `To look for something in them, call query_resources with ${JSON.stringify(query)}, or with a shorter span of time. It answers the oldest first.`;
}

/** A turn, with what its messages are made from. */
export interface StudioTurn extends TurnAt {
  plane: Resources;
  /** The posts to send, in the order they were written. */
  thread: Post[];
  /** Reads a file that a post holds. */
  readFile: ReadFile;
  names: ProfileNames;
}

/** What the app holds as a turn starts: the text of each file the model is sent, where there is one. */
export interface AppSource { agentsFile?: string; ontologyTypes?: string; rootComponent?: string }

/** Each person who wrote one of `posts`, by their `sub`, with the Profile they posted under. */
const postersOf = (posts: readonly Post[]): Map<string, string> =>
  new Map(posts.filter(({ meta }) => !writtenByAgent(meta)).map(({ meta: { recordedClaims: { sub, profileId } } }) => [sub, profileId]));

/** What each of those people goes by in what the model is sent, in the order they first posted. */
function speakers(posters: Map<string, string>, names: ProfileNames): (sub: string) => string {
  const labels = labelsOf([...posters].map(([sub, profileId]) => [sub, names.on(profileId)]));
  return (sub) => labels.get(sub)!;
}

/** What tags Studio's agent beside `@agent`: its name, a common misspelling, and its old name. */
const STUDIO_TAGS = ['lumenize', 'luminize', 'nebula'];
const STUDIO_AGENT_NAME = 'Lumenize';

/**
 * The ones of these posts that Studio's agent should answer: every one while one person is in the chat
 * ({@link peopleInStudio}), and otherwise one that tags the agent, and one that Clef 2 takes to be for it.
 * It is `postsForAgent` in `app-agent.ts`, for a chat whose people are found another way.
 */
export async function studioPostsForAgent({ plane, names, app, chat, posts }: { plane: Resources; names: ProfileNames; app: string; chat: string; posts: MessageSnapshot[] }, caller: ModelCaller): Promise<MessageSnapshot[]> {
  const thread = postsIn(plane, chat);
  const people = peopleInStudio((nodeId) => plane.doRead(nodeId)?.value as OrgNodeValue | undefined, thread.map(({ meta }) => meta.recordedClaims));
  if (people.length <= 1) return posts;
  const asked = posts.map(({ id }) => thread.findIndex((post) => post.id === id));
  const tagged = (at: number): boolean => tagsAgent(thread[at]!.value.content, STUDIO_TAGS);
  if (asked.every(tagged)) return posts;
  await actForPost(plane, NEBULA_SUB, posts[0], () => names.ask(names.old(people.flatMap(({ profileId }) => (profileId ? [profileId] : [])))));
  const agent = asJson(STUDIO_AGENT_NAME);
  // By Profile, since someone may have posted under two memberships.
  const labels = labelsOf(people.map(({ sub, profileId }) => [profileId ?? sub, names.on(profileId)]), STUDIO_AGENT_NAME);
  const forAgent = await Promise.all(asked.map((at) => tagged(at) || isForAgent({ ...caller, about: { ...caller.about, post: thread[at]!.id } }, {
    wording: inStudio({ app, agent }), agent, people: [...labels.values()],
    posts: thread.slice(0, at + 1).slice(-CLEF_POSTS).map(({ meta, value }) => ({
      from: writtenByAgent(meta) ? agent : labels.get(meta.recordedClaims.profileId) ?? NAMELESS, text: withFileNames(value),
    })),
  })));
  return posts.filter((_, i) => forAgent[i]);
}

/** What the brackets after a turn's reply say it came to. */
function cameTo({ stop, rounds, appliedPaths, sourceCommit, build }: TurnSummary): string {
  return ` [${[
    `stop=${stop}`,
    `rounds=${rounds}`,
    appliedPaths.length > 0 ? `applied=${appliedPaths.join(',')}` : '',
    sourceCommit ? `sourceCommit=${sourceCommit}` : '',
    formatProblemsInline(problemsOfRecord(build)),
  ].filter(Boolean).join(' ')}]`;
}

/**
 * One post as the model is sent it: when it was written, who wrote it, what it says, and a line for each
 * file it holds. A turn's reply also says what the turn came to, and never its tool calls or its reasoning.
 * Every line of a post after its first is set in. What a turn came to is one line, since it holds paths
 * and findings, and so is a file's line. So no post can be written to look like two. A post's id is a
 * v4 UUID, which a Client may create a post under and no other.
 */
export function lineOf({ id, validFrom, meta, value: { content, answers, attachments } }: Post, nameOf: (sub: string) => string, summary?: TurnSummary): string {
  const who = !writtenByAgent(meta) ? `${nameOf(meta.recordedClaims.sub)} (post ${id})` : answers?.length ? `agent (answers ${answers.join(', ')})` : 'agent';
  return [
    `- ${validFrom} ${who}: ${setIn(content)}${summary ? oneLine(cameTo(summary)) : ''}`,
    ...(attachments ?? []).map((file) => `  - attached ${attachmentLabel(file)}`),
  ].join('\n');
}

/** What each of the chat's posts is sent as, in the order that `thread` has them. */
function linesOf({ plane, thread }: StudioTurn, nameOf: (sub: string) => string): string[] {
  // Only a turn's reply has one, so a thread that holds none of the agent's posts needs no read.
  const summaries = new Map(thread.some(({ meta }) => writtenByAgent(meta))
    ? everyPage(plane, TURN_SUMMARIES).map(({ value }) => value as unknown as TurnSummary).map((summary) => [summary.message, summary]) : []);
  return thread.map((post) => lineOf(post, nameOf, writtenByAgent(post.meta) ? summaries.get(post.id) : undefined));
}

/** What goes after the posts in `thread`: the files of the ones to answer, what has been written since the
 *  agent's own, and last, which of them to answer. `others` says why the rest are not listed, where one of
 *  them was for someone else: the model reads what people say to each other, and would answer that too. A
 *  thread may hold none, such as a notice of the agent's. */
async function whatToAnswer(turn: StudioTurn, { nameOf, lead, others, shownBytes }: { nameOf: (sub: string) => string; lead: string; others: string; shownBytes: number }): Promise<{ parts: string[]; pictures: StoredImagePart[] }> {
  const { posts, thread, readFile } = turn;
  const asked = thread.filter(({ id }) => posts.some((post) => post.id === id));
  const { text, pictures, lines } = await promptAttachments(asked.flatMap(({ value }) => value.attachments ?? []), readFile, shownBytes);
  if (lines.length > 0) debug('nebula.Galaxy.turn').debug('attachments', { posts: asked.map(({ id }) => id), lines });
  const passedOver = waitingPosts(asMessages(thread)).some((id) => !posts.some((post) => post.id === id));
  return {
    parts: [...(text ? [text] : []), ...writtenSince(turn, nameOf), ...(passedOver ? [others] : []), ...(asked.length > 0 ? [`${lead} ${asked.map(({ id }) => id).join(', ')}`] : [])],
    pictures,
  };
}

/**
 * What the model is sent as a turn starts. The system message holds the guidance and then the chat up to
 * the first post to answer. It only grows from one turn to the next, until the guidance or someone's name
 * changes, or more of a long chat is left out ({@link leftOutOf}), so the model's provider can keep what it
 * has read of it. The user message holds what changes: the app's types and root component, the rest of the
 * chat, and on its last line, the posts to answer.
 */
export async function studioMessages(turn: StudioTurn, { agentsFile, ontologyTypes, rootComponent }: AppSource): Promise<ChatMessage[]> {
  const posters = postersOf(turn.thread);
  await actForPost(turn.plane, NEBULA_SUB, turn.posts[0], () => turn.names.ask([...posters.values()]));
  const nameOf = speakers(posters, turn.names);
  const lines = linesOf(turn, nameOf);
  const first = turn.thread.findIndex(({ id }) => id === turn.posts[0]!.id);
  const leftOut = turn.thread.slice(0, leftOutOf(lines.slice(0, first)));
  // An error, though the turn goes on: only an error-level line becomes a Workers Issue, and someone should see this one.
  if (leftOut.length > 0) debug('nebula.Galaxy.turn').error('the chat is too long to send whole', { leftOut: leftOut.length, posts: turn.thread.length });
  const { parts, pictures } = await whatToAnswer(turn, { nameOf, lead: 'Answer these posts:', others: 'Any other post that you have not answered was for someone else in the chat. Do not answer it.', shownBytes: 0 });
  return [
    {
      role: 'system',
      content: [
        TOOL_CONTRACT, PLATFORM_AGENTS_MD,
        ...(agentsFile !== undefined ? [`${GALAXY_LAYER_PREFACE}\n\n${agentsFile}`] : []),
        ...(first > 0 ? [[HISTORY_HEADER, ...(leftOut.length > 0 ? [leftOutNote(leftOut)] : []), ...lines.slice(leftOut.length, first)].join('\n')] : []),
      ].join('\n\n'),
    },
    {
      role: 'user',
      content: withPictures([
        ...(ontologyTypes ? [`The current ontology (src/ontology/types.d.ts) is:\n${fenced(ontologyTypes, 'ts')}`] : []),
        ...(rootComponent ? [`Current src/App.vue:\n${fenced(rootComponent, 'vue')}`] : []),
        `${NEWEST_HEADER}\n${lines.slice(first).join('\n')}`,
        ...parts,
      ].join('\n\n'), pictures),
    },
  ];
}

/** What the model is sent of the posts that came while a turn ran, ahead of its next call. */
export async function studioLaterMessages(turn: StudioTurn & { shownBytes: number }): Promise<ChatMessage[]> {
  const posters = postersOf(postsIn(turn.plane, turn.chat));
  await actForPost(turn.plane, NEBULA_SUB, turn.posts[0], () => turn.names.ask(turn.names.old([...posters.values()])));
  const nameOf = speakers(posters, turn.names);
  const { parts, pictures } = await whatToAnswer(turn, { nameOf, lead: 'Answer these posts too:', others: 'Any other new post was for someone else in the chat. Do not answer it.', shownBytes: turn.shownBytes });
  return [{ role: 'user', content: withPictures([`These posts came while you worked, oldest first:\n${linesOf(turn, nameOf).join('\n')}`, ...parts].join('\n\n'), pictures) }];
}

// ─── What a turn's reply says ────────────────────────────────────────────────

/** The `why` of a build held back for its type findings alone, which {@link heldBackLine} reads back, so
 *  the reply names findings only when findings are what held the build. */
export const HELD_FOR_FINDINGS = 'type findings — held back, so .dev still serves the last previewed build; build again with { "preview": true } to land it anyway';

/** What a reply says of a turn that our own code failed. */
const TURN_FAILED_LINE = 'Something went wrong on my side, so I stopped. What I saved is kept: ask again and I will carry on from it.';

/** What a reply says of a turn that could not finish, by its `stop`. {@link whyStopped} says the rest. */
const STOP_LINES: Partial<Record<StopReason, string>> = {
  interrupted: 'I was interrupted twice at the same step, so I stopped. What I saved is kept: ask again and I will carry on from it.',
  deadline: 'This ran past the time I am allowed, so I stopped. What I saved is kept: ask again and I will carry on from it.',
  'model-refused': 'The AI model refused what I sent it, so I stopped. What I saved is kept. Asking for the same thing may end the same way, so try asking for a smaller part of it.',
  'empty-reply': 'Something went wrong: the AI model sent an empty reply, so I stopped. What I saved is kept: post again and I will carry on from it.',
  'loop-detected': 'I was repeating myself, so I stopped. What I saved is kept: ask again and I will carry on from it.',
  'build-unavailable': 'Your changes are saved, but the build box could not run just now, so the preview is unchanged. Ask me to build again in a moment.',
};
const MODEL_SILENT_LINE = 'The AI model did not answer, so I stopped. What I saved is kept: ask again in a moment and I will carry on from it.';

/**
 * The line a turn's reply ends with when its last build did not land, or `undefined` when it landed
 * or the turn built nothing. It is the Galaxy's own sentence, appended whatever the model wrote, so
 * a turn never ends saying "done" while the preview silently shows the last build. Pure and
 * exported so every arm is unit-testable.
 */
export function heldBackLine(lastBuild: BuildReport | undefined): string | undefined {
  if (!lastBuild || lastBuild.preview.refreshed) return undefined;
  const reason = stepFailed(lastBuild.container)
    ? 'the build box could not run the last build'
    : problemsOf(lastBuild).refusals.length > 0
      ? 'the source check refused the last build'
    : !stepOk(lastBuild.bundle)
      ? 'the last build did not bundle'
      : lastBuild.preview.why === HELD_FOR_FINDINGS
        ? 'the last build was held back for its type findings'
        : `the last build did not land (${lastBuild.preview.why})`;
  return `The preview was not updated: ${reason}.`;
}

/**
 * What a turn says when it reached the step limit. It says where the work stands, since the person would
 * otherwise have to work that out, and that asking again continues it.
 */
export function stepLimitLine(calls: readonly RanCall[], lastBuild: BuildReport | undefined): string {
  const state = !calls.some(writesWorkspace) ? 'I changed no files.'
    : lastBuild === undefined ? 'My changes are saved and not yet built, so the preview is unchanged.'
    : unbuiltWrites(calls) ? 'My last changes are saved and not yet built, so the preview shows the build before them.'
    : lastBuild.preview.refreshed ? 'The preview shows my last build.'
    : 'My changes are saved.';
  return `I reached my step limit before I could sum up. ${state} Ask me to continue and I will pick up from here.`;
}

/** Whether a call changed the app's files: a file tool's write, or a git command there that succeeded
 *  and does more than read. */
function writesWorkspace(call: RanCall): boolean {
  return pathsWritten([call]).length > 0
    || (call.name === 'git' && call.error === undefined && gitWroteWorkspace(call.args.args, call.result as GitResult));
}

/** Whether the app's files changed after the turn's last build, so the preview lacks it. */
export function unbuiltWrites(calls: readonly RanCall[]): boolean {
  let lastWrite = -1;
  let lastBuild = -1;
  calls.forEach((call, i) => {
    if (writesWorkspace(call)) lastWrite = i;
    if (call.name === 'build' && call.error === undefined) lastBuild = i;
  });
  return lastWrite > lastBuild;
}

/** Why a turn that could not finish stopped, as its reply says it. */
function whyStopped({ stop, detail }: EndedTurn, calls: readonly RanCall[], lastBuild: BuildReport | undefined): string {
  if (stop === 'max-depth') return stepLimitLine(calls, lastBuild);
  if (stop === 'error' && detail === MODEL_CALL_FAILED) return MODEL_SILENT_LINE;
  return STOP_LINES[stop] ?? TURN_FAILED_LINE;
}

/** What a turn that ended came to, worked out from its rounds: the text of its reply, and its
 *  `TurnSummary` less what the Galaxy knows. */
export function studioReply(turn: EndedTurn): { content: string; summary: Omit<TurnSummary, 'message' | 'model' | 'sourceCommit'> } {
  const { stop, detail, reply, rounds } = turn;
  const lastWords = rounds.filter(({ text }) => text.trim()).at(-1)?.text ?? '';
  const calls = rounds.flatMap((round: StoredRound) => round.calls.filter(ran).map(asRan));
  const lastBuild = calls.filter(({ name, error }) => name === 'build' && error === undefined).at(-1)?.result as BuildReport | undefined;
  const { findings, refusals } = problemsOf(lastBuild);
  return {
    content: [
      (reply ?? lastWords).trim(),
      ...(reply === undefined ? [whyStopped(turn, calls, lastBuild)] : []),
      ...(stop === 'build-unavailable' ? [] : [heldBackLine(lastBuild)]),
    ].filter(Boolean).join('\n\n'),
    summary: {
      rounds: rounds.length, stop, detail,
      appliedPaths: pathsWritten(calls),
      ...(lastBuild ? { build: { checked: lastBuild.typeCheck.checked, findings, refusals } } : {}),
    },
  };
}
