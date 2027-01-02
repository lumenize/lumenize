/**
 * An agent's turns in the chats of one mesh node: which posts each answers, the calls to the model
 * and to its tools, the rounds that record them, and the reply.
 *
 * It is written for the agent of any mesh node. What one agent has of its own comes in
 * {@link TurnParts}: who it is, its tools, what its model is sent first.
 *
 * **Each chat runs one turn at a time.** A chat is an orgTree node, and its record in the host's
 * own storage says how far its posts have been taken up and which turn is in progress. Whatever
 * may begin a turn calls {@link AgentTurns.start}, which reads the record and writes the new turn
 * into it in one synchronous step, so whatever comes second finds the turn there.
 *
 * **A turn answers every post that waits for the agent, whoever wrote it.** Its host says which posts
 * are for it ({@link TurnParts.postsForAgent}). It starts with those there are, and its model is shown
 * each new one before its next call. Each call of a tool names the post it is for, and runs under the
 * claims on that one.
 *
 * **A turn may answer no post,** where the agent speaks first. It has nobody's claims, so it has only
 * the tools that need none, and it gives way to the next post.
 *
 * **A turn can stop between any two steps.** Its record and its rounds are in storage, so the
 * host's next start takes it up again ({@link AgentTurns.resume}). Before each step a turn asks
 * whether it still stands, since a wipe of the host takes the chat's node with it.
 *
 * **An admin may take the agent's own grant away, or the node it is on.** Without them it reads no
 * post and writes no reply, so the host's node is put right again before a turn starts or goes on.
 *
 * **A tool may ask another mesh node, and its answer comes later** ({@link Later}). The run
 * ends there, and the answer begins the next one from storage ({@link AgentTurns.answered}).
 *
 * **What ends a turn is read from its rounds** ({@link TurnEnd}), as what its model is sent is. So a
 * run after a restart comes to the end that the run before it had come to.
 */
import { debug } from '@lumenize/debug';
import { isPersonSub, toRecordedClaims } from '@lumenize/mesh';
import type { LmzApi } from '@lumenize/mesh';
import type { AuthClaims } from '@lumenize/mesh/auth';
import { byMoment, postsOf, storedFormOf, waitingPosts } from '@lumenize/resources';
import type { _File, QueryDescriptor, QueryPage, Resources, SnapshotMeta } from '@lumenize/resources';
import { PermissionDeniedError, StaleMidTransactionError } from '@lumenize/resources/errors';
import { pendingLine, stepLine, TURN_SIGNAL_MS, writingLine } from '@lumenize/resources/turn-liveness';
import type { ParserValidator } from '@lumenize/ts-runtime-parser-validator/runtime';
import { attachmentLabel, pictureBytesOf, pictureIn, requireRoom, SHOWN_AFTER, shownPictureMessage, withPictureBytes } from './attachments';
import type { MessageSnapshot } from './chat-constants';
import { CUT_OFF, parseModelTurn, parseToolCall, ran, roundOf, sentBack, toolResultMessage, type ChatMessage, type ModelParams, type StoredCall, type StoredImagePart, type StoredRound } from './model-reply';
import { callModel, type ModelCaller } from './model-call';
import { ModelRefusedError, type ModelPiece } from './model-stream';
import { roundsOf } from './participants';
import { toolArgsError } from './tool-args';

/** One post of a chat, as a read answers it. `answers` holds ids, since a reference is stored as one. */
export interface Post extends MessageSnapshot {
  meta: SnapshotMeta;
  value: { content: string; answers?: string[]; attachments?: _File[] };
}

/** The turn in progress in a chat, as its record keeps it. */
export interface TurnRecord {
  /**
   * The id the agent's post will have, chosen as the turn starts, so that a turn taken up again
   * writes the same post. Each round names it as the round is stored, and anyone in the chat may
   * create a post, so somebody can take the id first. The reply is then not stored (`#post`).
   */
  message: string;
  /**
   * The posts it is to answer, in the order they were written. A call may be for no other, and the
   * reply answers them all. A turn with none is one where the agent speaks first. Until `shown` is
   * there, they are all that waited as it started, and some of those may not be for the agent.
   */
  posts: MessageSnapshot[];
  /** What the model is sent besides the rounds, kept so that a turn taken up again sends the same.
   *  The first is the turn's prompt, and each other holds posts that came while it ran. */
  shown?: Shown[];
  /** The round that a restart cut off before the model answered, as its call ran or as new posts were
   *  made ready for it. It is tried once more and no more than that. */
  cutAt?: number;
  /** How many restarts cut it off before it had a prompt. */
  cutsBeforePrompt?: number;
  /** What {@link TurnParts.keepWithPrompt} answered as the prompt was made. */
  kept?: unknown;
  waiting?: Waiting;
}

/** What a turn waits for ({@link Later}). */
interface Waiting {
  /** The id that the answer brings back. */
  id: string;
  /** The place of the call that waits, in the turn's last round. */
  call: number;
  waitMs: number;
  unanswered: Outcome;
  /** Whose claims the call ran under. */
  acted: Attribution;
  /** The answer, from when it comes until it is on the call, where it is added to the first part of the
   *  result, if the call has one. A restart between the two loses nothing. */
  answer?: Outcome;
}

/** What the model is sent just ahead of one of a turn's rounds. */
interface Shown {
  /** That round's index. */
  before: number;
  /** The posts of people it is first shown there, the ones that are not for the agent among them. The
   *  round keeps them as its own `posts`. */
  posts: MessageSnapshot[];
  messages: ChatMessage[];
}

/** Whose claims a call ran under, as its round records them. */
type Attribution = Pick<StoredCall, 'messageSnapshot' | 'claims'>;

/** What a call came to, as the model reads it. */
export type Outcome = Pick<StoredCall, 'result' | 'error'>;

/** What a mesh node keeps for each chat, at `chat:` and the id of the chat's orgTree node. */
export interface ChatRecord {
  /** The newest post that a turn has taken in, whoever wrote it. What was posted after it is new. */
  takenThrough?: MessageSnapshot;
  turn?: TurnRecord;
}

/** The chat a turn is in, and every post there that it is to answer. */
export interface TurnAt { chat: string; posts: MessageSnapshot[] }

/** Where a tool runs: the chat, and an id for the call, which a later answer brings back. */
export interface CallAt { chat: string; call: string }

/** A call that ran, as the tool that ran it reads it again from the turn's rounds. */
export interface RanCall { name: string; args: any; result?: any; error?: string }

/** Why a turn stopped. */
export type StopReason =
  | 'complete'          // a call to a tool that ends a turn ({@link AgentTool.ends})
  | 'no-tool-calls'     // the model replied with text and called no tool
  | 'empty-reply'       // it did neither, twice in a row
  | 'loop-detected'     // it made the same call again, or wrote the same words
  | 'max-depth'         // the turn took all its rounds
  | 'deadline'          // one run of it took all its time
  | 'interrupted'       // a restart cut off the same step twice
  | 'build-unavailable' // a tool could not build, twice in one turn
  | 'model-refused'     // the model service refused the request, and would again
  | 'error';            // the model service did not answer, or our own code failed

/** How a turn ended. */
export interface TurnEnd {
  stop: StopReason;
  /** Why, in our own words. Everyone who can read the chat can read them, so they never quote an Error
   *  that our code caught. */
  detail: string;
  /** What the turn replies. A turn that ends without it could not finish. */
  reply?: string;
}

/** A turn that ended, as {@link TurnParts.replyFor} reads it. */
export interface EndedTurn extends TurnEnd {
  /** The id its reply will have. */
  message: string;
  kept?: unknown;
  rounds: readonly StoredRound[];
}

/** The text of a turn's reply, and what is created in the same transaction, by id. */
export interface TurnReply {
  content: string;
  creates?: Record<string, { typeName: string; nodeId: string; value: Record<string, unknown> }>;
}

/** One tool an agent has. `Host` is what its tools are handed to work with. */
export interface AgentTool<Host> {
  definition: { readonly type: 'function'; readonly function: { readonly name: string; readonly description: string; readonly parameters: { readonly properties: object; readonly required?: readonly string[] } } };
  /** The name of the TypeScript type its arguments are checked against. */
  argsType: string;
  /** What a page shows for a call. Words are shown as it starts. They name the kind of work and nothing
   *  the tool was given, which could tell one person in a chat what the agent read for another. A
   *  function's words are shown once the call has run, or has asked for its answer, and may name what it
   *  was given and what it came to. That is for a chat whose readers may all see this. */
  line?: string | ((args: any, result?: any) => string);
  /** Whether a turn that answers no post has it too. It then runs as the agent, under no person's claims. */
  withoutPost?: true;
  /** Whether its calls name no post, whatever the turn is to answer. Each runs as the agent, under no
   *  person's claims. */
  namesNoPost?: true;
  /** Whether the same call may be made again in a turn, where {@link TurnParts.stopsRepeats}. */
  mayRepeat?: true;
  /** What the model reads in place of a call's stored result, such as the content of a file that the
   *  result only names. A result that shows a picture is not asked about. */
  forModel?(host: Host, result: any): unknown;
  /** What the model is told beside the result of a call that ran but left something to fix. `before` is
   *  each call the turn had made. */
  toFix?(call: RanCall, before: readonly RanCall[]): string[];
  /** The end of the turn, where this call brings it. It is not asked about a call with an error. */
  ends?(call: RanCall, before: readonly RanCall[]): TurnEnd | undefined;
  /** Runs under the claims on the post its call is for, with this agent as their `act`. Answers its
   *  result, or a {@link Later}. {@link AgentTurns} adds the argument that names the post, and `args`
   *  is without it. */
  run(host: Host, args: any, at: CallAt): unknown;
}

/**
 * What a tool's `run` answers when its result comes from another mesh node later. The turn is then
 * stored and its run ends, and whoever handles the answer calls {@link AgentTurns.answered}. After
 * `waitMs` with none, the model reads `unanswered` in its place.
 *
 * A tool that sends its call itself does so last. One that hands in `ask` has it run once the turn is
 * stored as waiting, under the same claims, so that an answer finds the wait however soon it comes. With
 * `first`, that much of the result is stored at once, and the fields of the answer's result join it. When
 * `ask` throws, the call has its error, or its first part alone.
 */
export class Later {
  constructor(readonly waitMs: number, readonly unanswered: Outcome, readonly more: { first?: object; ask?: () => void } = {}) {}
}

/** What differs from one agent to the next. */
export interface TurnParts<Host> {
  ctx: DurableObjectState;
  lmz: () => LmzApi;
  plane: Resources;
  /** The namespace its lines are logged beneath, such as `nebula.Star`. */
  log: string;
  /** The agent principal that writes the rounds and the reply, such as `agent:acme.groceries`. */
  agent: () => string;
  /** The orgTree node the rounds are stored at. */
  roundsOn: string;
  tools: ReadonlyArray<AgentTool<Host>>;
  host: Host;
  /** The validator that has each tool's {@link AgentTool.argsType}. */
  toolArgs: () => ParserValidator;
  /** The ones of these posts that are for the agent to answer, in any order. A turn asks before it
   *  sends a page anything, so a post passed over leaves no trace in the chat. */
  postsForAgent: (asked: { chat: string; posts: MessageSnapshot[] }) => Promise<MessageSnapshot[]>;
  /** What the model is sent as a turn starts. `thread` is the chat so far, in order. */
  firstMessages: (turn: TurnAt & { thread: Post[] }) => Promise<ChatMessage[]>;
  /** What it is sent of `thread`, which was posted while the turn ran. `shownBytes` is the size of the
   *  pictures it has been shown. */
  laterMessages: (turn: TurnAt & { thread: Post[]; shownBytes: number }) => Promise<ChatMessage[]>;
  /** The bytes of a picture that a post or a tool's result holds, read again for each request. */
  pictureBytes: (picture: StoredImagePart) => Promise<Uint8Array>;
  /** Whether a chat's pages are sent the model's own words as it writes them. */
  sendsWords: (chat: string) => boolean;
  /** How this agent's model is called in one chat. `fixParams` are for the call right after a round with
   *  something to fix: a call that was refused or failed, or one whose tool says so ({@link AgentTool.toFix}). */
  model: (chat: string) => Pick<ModelCaller, 'env' | 'lanes' | 'silentMs'> & { params: ModelParams; fixParams?: ModelParams };
  /** The most rounds a turn may take. */
  maxRounds: number;
  /** How long one run of a turn may take. */
  deadlineMs: number;

  // ─── What only some agents need. A host that leaves one out goes without it. ───

  /** Something to keep with a turn's prompt, read just before it is made. {@link replyFor} is handed it. */
  keepWithPrompt?: () => Promise<unknown>;
  /**
   * Whether a turn ends once its model repeats itself: a call with the same tool and arguments, the post
   * among them, or the same words. Only what it did since it was last shown a post counts, since
   * a post may ask for the same again. A call that a restart cut off doesn't, and neither does one of a
   * tool that {@link AgentTool.mayRepeat}.
   */
  stopsRepeats?: true;
  /** What the model is told after what is wrong with a call's arguments, where they are not JSON. */
  notJsonAdvice?: string;
  /** What a turn replies. One that could not finish has no {@link TurnEnd.reply}, so the text has to say so.
   *  Without this field a turn posts its `reply`, or one of two fixed lines. */
  replyFor?: (turn: EndedTurn) => TurnReply;
  /** Called as each run of a turn starts. What it answers is called once that run is over, however it
   *  ended, and before the chat's next run starts. */
  eachRun?: (chat: string) => () => void | Promise<void>;
  /** How often a chat's pages are told that a run goes on, for tools that send nothing for a long time. */
  signalMs?: number;
  /** Whether a chat's pages are sent the model's reasoning as it comes, and which tool call it has begun to write. */
  sendsReasoning?: true;
}

/** How many restarts a turn may have before its prompt is built. Each is likely a deploy's. */
const MOST_CUTS_BEFORE_PROMPT = 4;
const FAILED_POST = 'Something went wrong, and I couldn\'t finish. Anything I had already changed stays changed. Post again to ask once more.';
const LATE_POST = 'This took too long, so I stopped. Anything I had already changed stays changed. Post again to ask once more, for a smaller part of it if you can.';

/** The argument by which a call names the post it is for. No tool may have one of its own by this name. */
const POST_ARGUMENT = 'post';
const POST_PARAMETER = {
  type: 'string',
  description: 'The id of the post that asks for this call. The call runs with the access of whoever wrote it. A yes asks only for what you had asked its writer before it. When a call is refused, name no other post to get past that.',
};

/** What a round holds for a call that ended its turn, since the turn had made it before. */
const REPEATED = 'The turn had made this call before, so it did not run, and the turn ended.';

/** The `detail` of a turn that a call to the model failed. */
export const MODEL_CALL_FAILED = 'the call to the model failed';

/** The ends that {@link LATE_POST} is for. */
const TOO_LONG: ReadonlySet<StopReason> = new Set(['deadline', 'max-depth']);
/** The reply of an agent with no {@link TurnParts.replyFor}. */
const plainReply = ({ stop, reply }: EndedTurn): TurnReply => ({ content: reply ?? (TOO_LONG.has(stop) ? LATE_POST : FAILED_POST) });

/** What a step throws once its turn is no longer the chat's, so that nothing after it runs. */
class TurnOverError extends Error {
  override name = 'TurnOverError';
}

/** A turn that can't finish, and why. Its message is the `detail` of the {@link TurnEnd}, and its `cause`
 *  is the Error behind it, if there is one. */
class TurnStoppedError extends Error {
  override name = 'TurnStoppedError';
  constructor(readonly stop: StopReason, detail: string, options?: ErrorOptions) { super(detail, options); }
}

const chatKey = (chat: string): string => `chat:${chat}`;

/** The rounds since the model was last shown a post, the one it was shown it for among them. */
const sincePost = (rounds: readonly StoredRound[]): readonly StoredRound[] =>
  rounds.slice(Math.max(0, rounds.map(({ posts }) => posts !== undefined).lastIndexOf(true)));

/** Whether the model wrote nothing in a round and called no tool. */
const isEmpty = ({ text, calls }: StoredRound): boolean => calls.length === 0 && text.trim() === '';

/**
 * What the model is sent of an empty round: that it was empty, and what it was thinking. Its thinking goes
 * in the message's own text, since DeepSeek answers as if it had thought nothing where `reasoning_content`
 * holds the thinking of a round with no call: asked three times each way on 2026-12-30, it went on from its
 * thinking only from the text. An empty round has held minutes of thinking, a whole app drafted in it.
 */
const afterEmpty = ({ reasoning }: StoredRound): string => [
  'Your last reply was empty: it held no text and no tool call, so nothing was done and nobody read anything.',
  ...(reasoning?.trim() ? [`Go on from what you had worked out, which was:\n\n${reasoning.trim()}`] : []),
  'Make your next tool call now. If the work is done, or you need something from the person, reply to them.',
].join('\n\n');

/** The first call of the last round that has not run, and that round. */
function nextCall(rounds: readonly RoundAt[]): { at: RoundAt; i: number } | undefined {
  const at = rounds.at(-1);
  const i = at?.round.calls.findIndex((call) => !ran(call)) ?? -1;
  return at && i >= 0 ? { at, i } : undefined;
}

const ranCalls = new WeakMap<StoredCall, RanCall>();
/** A stored call as its tool reads it, parsed once: a call may hold a whole file, and is asked about again
 *  before each later call to the model. */
export function asRan(call: StoredCall): RanCall {
  const { raw, result, error } = call;
  let made = ranCalls.get(call);
  if (!made) {
    const { name, args } = parseToolCall(raw, 0);
    ranCalls.set(call, made = { name, args, ...(error !== undefined ? { error } : { result }) });
  }
  return made;
}

/** `round` with its call at `i` replaced. */
const withCall = (round: StoredRound, i: number, call: StoredCall): StoredRound => ({ ...round, calls: round.calls.map((held, j) => (j === i ? call : held)) });

/** A tool's definition with the argument that names the post, for a turn that has any to answer. */
const takingPost = ({ type, function: { parameters, ...rest } }: AgentTool<never>['definition']): AgentTool<never>['definition'] => ({
  type, function: { ...rest, parameters: { ...parameters, required: [POST_ARGUMENT, ...(parameters.required ?? [])], properties: { [POST_ARGUMENT]: POST_PARAMETER, ...parameters.properties } } },
});

/**
 * Which of `posts`, the ones a turn is to answer, a call is for, and its arguments without the one
 * that says so. A turn that answers no post has none for a call to name, so there the argument stays
 * where it is, and the check on the tool's own arguments refuses it.
 *
 * A call names its post even where there is one to answer. Say Clef 2 passed over a post of Sam's, and
 * Sally's is the one left. A call for what Sam asked would otherwise run under her claims, though the
 * model never named her post.
 *
 * The refusal says when to make the call again. When it only listed the posts a call may name, the model
 * did what Sam's post asked by naming Sally's, and so under her claims.
 */
function postOf(posts: readonly MessageSnapshot[], args: unknown): { post?: MessageSnapshot; args: unknown } | { error: string; named: unknown } {
  if (posts.length === 0) return { args };
  const isObject = args !== null && typeof args === 'object' && !Array.isArray(args);
  const { [POST_ARGUMENT]: named, ...own } = (isObject ? args : {}) as Record<string, unknown>;
  const post = posts.find(({ id }) => id === named);
  if (post) return { post, args: own };
  const why = named === undefined ? 'is missing, and it has to be a post you are to answer' : `is ${JSON.stringify(named)}, which is no post you are to answer`;
  return { named, error: `${POST_ARGUMENT} ${why}, so make this call only if one of these asks for it, and name that one: ${posts.map(({ id }) => id).join(', ')}` };
}

/** A value's text with its object keys sorted, so that two values that say the same give the same text. */
function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'undefined';
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const keys = Object.keys(v).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify((v as Record<string, unknown>)[k])}`).join(',')}}`;
}

/** The posts a call to `tool` may name, which are none where it takes no such argument. */
const postsToName = (tool: { namesNoPost?: true } | undefined, { posts }: TurnRecord): MessageSnapshot[] => (tool?.namesNoPost ? [] : posts);

const snapshotOf = ({ id, validFrom }: MessageSnapshot): MessageSnapshot => ({ id, validFrom });

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Every post of a chat, or every one written after `last`, in the order they were written, for a
 *  caller that may read them. */
export function postsIn(plane: Resources, chat: string, last?: MessageSnapshot): Post[] {
  const query = postsOf(chat);
  const newer = last ? { ...query, filter: { ...query.filter, 'meta.validFrom': { $gte: last.validFrom } } } : query;
  return everyPage(plane, newer)
    .map(({ resourceId, meta, value }) => ({ id: resourceId, validFrom: meta.validFrom, meta, value: value as Post['value'] }))
    .filter((post) => !last || byMoment(post, last) > 0)
    .sort(byMoment);
}

/** A chat's posts as `waitingPosts` and `answeredPosts` read them. */
export const asMessages = (posts: Post[]) => posts.map(({ id, meta, value }) => ({ id, sub: meta.recordedClaims.sub, answers: value.answers }));

/**
 * Run `fn` for whoever wrote `post`: under the claims on it, with the agent as their `act`. A turn
 * that answers no post has nobody's, so `fn` runs as the agent, as the rest of the turn does.
 *
 * @throws where the post has gone, as it does with its chat in a wipe.
 */
export function actForPost<T>(plane: Resources, agent: string, post: MessageSnapshot | undefined, fn: () => T): T {
  return post ? plane.actUnderClaimsOf(post.id, post.validFrom, agent, fn) : fn();
}

/**
 * Every result of a query, read in one synchronous step, so nothing is written between its pages.
 *
 * @throws PermissionDeniedError where the caller may not read there. The query itself answers no
 *   result and the node it refused, which would read as a chat with no posts.
 */
export function everyPage(plane: Resources, query: QueryDescriptor): QueryPage['snapshots'] {
  const snapshots: QueryPage['snapshots'] = [];
  let cursor: string | undefined;
  do {
    const page = plane.doQueryCurrent(query, cursor);
    if (page.deniedNodes) throw new PermissionDeniedError('read', page.deniedNodes[0]!);
    snapshots.push(...page.snapshots);
    cursor = page.cursor;
  } while (cursor !== undefined);
  return snapshots;
}

/** How much text joins up before a page is sent it, so that it hears a few times a second and not once a token. */
const DELTA_BATCH_CHARS = 32;

/**
 * What a page is sent while a turn runs: a line for each step, and the model's own words where
 * {@link TurnParts.sendsWords} says so. Its reasoning is sent only where {@link TurnParts.sendsReasoning}.
 */
class TurnStream {
  #words = false;
  /** Whether this call's text has been announced, where its words are not sent. */
  #announced = false;
  #unsent = '';
  #sentAt = 0;
  #send: (text: string, read?: string[]) => void;
  readonly #reasoning: boolean;
  constructor(send: (text: string, read?: string[]) => void, reasoning = false) { this.#send = send; this.#reasoning = reasoning; }

  /** A call to the model begins. `words` says whether its text may be sent, and `read` is the ids of the
   *  posts it and the calls before it show the model. Every call sends them all, so a page that came late,
   *  or missed a chunk, hears of each. */
  ask(words: boolean, read: string[]): void { this.#words = words; this.#announced = false; this.#out('', read); }

  /** Say that the turn is alive, with the words that wait for more to join them, if any do. */
  signal(): void {
    const words = this.#unsent;
    this.#unsent = '';
    this.#out(words);
  }

  step(line: string): void { this.#out(stepLine(line)); }

  piece({ kind, text, begins }: ModelPiece): void {
    // A call's arguments come in silence, a whole file sometimes, so a page that is sent the reasoning is
    // also told which call has begun.
    if (begins !== undefined && this.#reasoning) {
      this.#unsent += pendingLine(begins);
      this.signal();
    } else if (kind === 'text' ? this.#words : kind === 'reasoning' && this.#reasoning) {
      this.#unsent += text;
      if (this.#unsent.length >= DELTA_BATCH_CHARS || text.includes('\n')) this.signal();
    } else if (kind === 'text' && !this.#announced && text.trim() !== '') {
      this.#announced = true;
      this.#out(writingLine());
    }
    if (Date.now() - this.#sentAt >= TURN_SIGNAL_MS) this.signal();
  }

  /** The call to the model is over, so nothing more joins the words that wait. A line break keeps the next
   *  call's reasoning apart from this one's. */
  flush(): void {
    if (this.#reasoning) this.#unsent += '\n';
    if (this.#unsent) this.signal();
  }

  /** Send nothing more, since the call to the model that ran past the deadline may still answer. */
  close(): void { this.#send = () => {}; }

  #out(text: string, read?: string[]): void { this.#sentAt = Date.now(); this.#send(text, read); }
}

/** One run of a turn, from its start, from a restart or from an answer it waited for. */
interface Run {
  chat: string;
  turn: TurnRecord;
  /** The turn's rounds so far, in order. */
  rounds: RoundAt[];
  stream: TurnStream;
  /** Who wrote the posts it is to answer, for the log. */
  subs: string[];
  /** Whether it has done its last step, so that the chat's next run waits for its end. */
  ending?: true;
  /** Whether it has given up, so no other step starts. A tool that was running then may still make its
   *  change, and {@link LATE_POST} says that a change stays made. */
  over?: true;
}

/** A round and the place it is stored. */
interface RoundAt {
  id: string;
  validFrom: string;
  round: StoredRound;
  /** What the model is sent of it, made once in a run. By then each of its calls has run, so it is final. */
  sent?: SentRound;
}
interface SentRound {
  messages: ChatMessage[];
  /** Whether it left something to fix. */
  toFix: boolean;
}

/** What begins a run, as its first line in the log says. */
type Begun = 'turn started' | 'turn taken up again' | 'turn went on';

export class AgentTurns<Host> {
  readonly #parts: TurnParts<Host>;
  /** What ends each chat's wait for an answer. In memory, so {@link resume} sets each one again. */
  readonly #limits = new Map<string, ReturnType<typeof setTimeout>>();
  /** The newest run of each chat that has one, until it is over. */
  readonly #runs = new Map<string, { run: Run; over: Promise<void> }>();
  constructor(parts: TurnParts<Host>) { this.#parts = parts; }

  /**
   * Begin a turn for the posts that wait in a chat, unless one that answers posts is in progress
   * there, which takes them in itself. Called after each commit of a post, and as each turn ends.
   *
   * With no post waiting and no turn in progress, the agent speaks first where `speaksFirst` says so.
   *
   * Answers the run of the turn it began, for a caller that has it begin one after another.
   */
  start(chat: string, speaksFirst?: () => boolean): Promise<void> | undefined {
    this.#parts.plane.restoreHostNode();
    return this.#asAgent(() => {
      if (!this.#nodeStands(chat)) { this.#kv.delete(chatKey(chat)); return undefined; }
      const { turn: inProgress, takenThrough } = this.#record(chat) ?? {};
      if (inProgress && inProgress.posts.length > 0) return undefined;
      const { thread, waiting } = this.#postedAfter(chat, takenThrough);
      if (waiting.length === 0 && (inProgress || !speaksFirst?.())) return undefined;
      const turn: TurnRecord = { message: crypto.randomUUID(), posts: waiting };
      this.#keep(chat, turn, waiting.length > 0 ? snapshotOf(thread.at(-1)!) : takenThrough);
      return this.#begin(chat, turn, 'turn started');
    });
  }

  /** Each chat with no turn in progress, and the last post a turn took in there. The caller goes on to
   *  read their posts, so the host's node is put right first. */
  idle(): Array<{ chat: string; last: MessageSnapshot }> {
    this.#parts.plane.restoreHostNode();
    return this.#records().flatMap(([chat, { turn, takenThrough: last }]) => (!turn && last ? [{ chat, last }] : []));
  }

  /**
   * Take up each turn that a restart cut off, and drop the record of each chat whose node has gone.
   * The host calls it as it starts, once its plane is built.
   */
  resume(): void {
    for (const [chat, { turn }] of this.#records()) {
      try {
        this.#parts.plane.restoreHostNode();
        this.#asAgent(() => {
          if (!this.#nodeStands(chat)) this.#kv.delete(chatKey(chat));
          else if (turn?.waiting && !turn.waiting.answer) this.#limitWait(chat, turn.waiting);
          else if (turn) this.#begin(chat, turn, 'turn taken up again');
        });
      } catch (error) {
        this.#log.error('a chat was not taken up again', { chat, error });
      }
    }
  }

  /**
   * The answer that a turn waits for has come ({@link Later}), so the turn goes on from storage,
   * whether or not the host has restarted since. `outcome` is what the model reads of it, or the rest of
   * what it reads. An answer that the turn has already had changes nothing.
   */
  answered(chat: string, id: string, outcome: Outcome): void {
    const turn = this.#waitingTurn(chat, id);
    if (!turn) {
      this.#log.warn('an answer came after its turn had gone on', { instanceName: this.#parts.lmz().instanceName, chat, ...outcome });
      return;
    }
    // Ahead of the record, since it can throw, and a turn that no longer waits is begun by nobody else.
    this.#parts.plane.restoreHostNode();
    clearTimeout(this.#limits.get(chat));
    turn.waiting.answer = outcome;
    this.#keep(chat, turn);
    this.#asAgent(() => this.#begin(chat, turn, 'turn went on'));
  }

  /** Whether a turn still waits for the answer with this id, and the post its call is for. A host asks
   *  before it sends the question on to someone else, and then calls {@link waitAgain}. */
  waitsFor(chat: string, id: string): { post?: MessageSnapshot } | undefined {
    const turn = this.#waitingTurn(chat, id);
    return turn && { post: turn.waiting.acted.messageSnapshot };
  }

  /** Count the time of a wait from its start again. */
  waitAgain(chat: string, id: string): void {
    const turn = this.#waitingTurn(chat, id);
    if (turn) this.#limitWait(chat, turn.waiting);
  }

  /** The turn that still waits for the answer with this id. */
  #waitingTurn(chat: string, id: string): (TurnRecord & { waiting: Waiting }) | undefined {
    const turn = this.#record(chat)?.turn;
    return turn?.waiting?.id === id && !turn.waiting.answer ? { ...turn, waiting: turn.waiting } : undefined;
  }

  /** End the wait once its time is up. It counts in memory, so a host that restarts counts again. */
  #limitWait(chat: string, { id, waitMs, unanswered }: Waiting): void {
    clearTimeout(this.#limits.get(chat));
    this.#limits.set(chat, setTimeout(() => {
      if (this.waitsFor(chat, id)) this.answered(chat, id, unanswered);
    }, waitMs));
  }

  // ─── The chat's record ─────────────────────────────────────────────

  get #kv(): DurableObjectStorage['kv'] { return this.#parts.ctx.storage.kv; }
  #record(chat: string): ChatRecord | undefined { return this.#kv.get<ChatRecord>(chatKey(chat)); }
  /** Every chat that has a record, with it. */
  #records(): Array<[chat: string, ChatRecord]> {
    return [...this.#kv.list<ChatRecord>({ prefix: chatKey('') })].map(([key, record]) => [key.slice(chatKey('').length), record]);
  }
  #asAgent<T>(fn: () => T): T { return this.#parts.lmz().asAgentPrincipal(this.#parts.agent(), fn); }
  get #log() { return debug(`${this.#parts.log}.turn`); }

  #keep(chat: string, turn: TurnRecord, takenThrough = this.#record(chat)?.takenThrough): void {
    this.#kv.put(chatKey(chat), { takenThrough, turn } satisfies ChatRecord);
  }

  #nodeStands(chat: string): boolean {
    const node = this.#parts.plane.doRead(chat);
    return node !== null && !node.meta.deleted;
  }

  /** What was posted in a chat after `last`, and the posts of people there that no reply of the
   *  agent's answers. */
  #postedAfter(chat: string, last?: MessageSnapshot): { thread: Post[]; waiting: MessageSnapshot[] } {
    const thread = postsIn(this.#parts.plane, chat, last);
    const waiting = new Set(waitingPosts(asMessages(thread)));
    return { thread, waiting: thread.filter(({ id, meta }) => waiting.has(id) && isPersonSub(meta.recordedClaims.sub)).map(snapshotOf) };
  }

  /** Whether a run's next step may go on. A record with no node behind it goes. */
  #stands(run: Run): boolean {
    const { chat, turn } = run;
    if (this.#record(chat)?.turn?.message !== turn.message) return false;
    if (this.#nodeStands(chat)) return true;
    this.#kv.delete(chatKey(chat));
    this.#log.info('turn dropped, since its chat is gone', this.#about(run));
    return false;
  }

  /** Asked before each step that reads, writes or runs something. */
  #requireStands(run: Run): void {
    if (!this.#goesOn(run)) throw new TurnOverError('this turn is no longer the one in progress in its chat');
  }

  #goesOn(run: Run): boolean { return !run.over && this.#stands(run); }

  /** The turn is over, and the posts that came too late for it get the next one. */
  #settle(run: Run): void {
    const { chat, turn } = run;
    run.ending = true;
    const record = this.#record(chat);
    if (record?.turn?.message !== turn.message) return;
    this.#kv.put(chatKey(chat), { takenThrough: record.takenThrough } satisfies ChatRecord);
    try {
      this.start(chat);
    } catch (error) {
      this.#log.error('the next turn was not begun', { instanceName: this.#parts.lmz().instanceName, chat, error });
    }
  }

  // ─── One run ───────────────────────────────────────────────────────

  /**
   * Begin a run of a turn. It starts at once, unless the chat's last run has done its last step and is not
   * over yet. It is on `#runs` before its first step, since that step can settle the turn and so begin the
   * next run, which has to find this one there. `ctx.waitUntil` keeps the host in memory while the run goes on, for up to 15 minutes.
   */
  #begin(chat: string, turn: TurnRecord, begun: Begun): Promise<void> {
    const { plane, ctx, sendsReasoning } = this.#parts;
    // A stream's id is made for the run. The reply's own would tell a page the id before the reply is stored.
    const streamId = crypto.randomUUID();
    const query = storedFormOf('current', postsOf(chat));
    const run: Run = {
      chat, turn, rounds: [], subs: [],
      // A page follows the whole turn by the first post it is to answer, which stays the first as others
      // join it. Nobody waits for a turn that answers none, so a page hears nothing of that until it posts.
      stream: new TurnStream((text, read) => {
        const [first] = turn.posts;
        if (!first) return;
        // A page that hears nothing still gets the reply, so a send that fails costs the turn nothing.
        try { plane.streamProgress(query, streamId, text, chat, first.id, read); } catch (error) { this.#log.warn('a page was not sent what a turn streamed', { ...this.#about(run), error }); }
      }, sendsReasoning),
    };
    const last = this.#runs.get(chat);
    const start = () => this.#run(run, begun);
    const over = (last?.run.ending ? last.over : Promise.resolve()).then(start, start).finally(() => {
      if (this.#runs.get(chat)?.run === run) this.#runs.delete(chat);
    });
    this.#runs.set(chat, { run, over });
    ctx.waitUntil(over);
    return over;
  }

  async #run(run: Run, begun: Begun): Promise<void> {
    const { deadlineMs, eachRun, signalMs } = this.#parts;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let signals: ReturnType<typeof setInterval> | undefined;
    let whenOver: ReturnType<NonNullable<typeof eachRun>> | undefined;
    try {
      whenOver = eachRun?.(run.chat);
      if (signalMs !== undefined) signals = setInterval(() => run.stream.signal(), signalMs);
      this.#noteWhose(run);
      this.#log.info(begun, this.#about(run));
      await Promise.race([
        this.#steps(run, begun),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new TurnStoppedError('deadline', `the turn ran past its ${deadlineMs} ms`)), deadlineMs);
        }),
      ]);
    } catch (error) {
      await this.#giveUp(run, error);
    } finally {
      clearTimeout(timer);
      clearInterval(signals);
      try {
        await whenOver?.();
      } catch (error) {
        this.#log.error('what follows a run of a turn failed', { ...this.#about(run), error });
      }
    }
  }

  #about({ chat, turn: { posts }, subs }: Run): Record<string, unknown> {
    return { instanceName: this.#parts.lmz().instanceName, chat, ...(posts.length > 0 ? { posts: posts.map(({ id }) => id), subs } : { speaksFirst: true }) };
  }

  /** Read who wrote the posts the turn is to answer, for {@link #about}, which is called where a read may fail. */
  #noteWhose(run: Run): void {
    run.subs = [...new Set(run.turn.posts.flatMap(({ id }) => this.#parts.plane.doRead(id)?.meta.recordedClaims.sub ?? []))];
  }

  async #steps(run: Run, begun: Begun): Promise<void> {
    const { turn, rounds } = run;
    const { plane, maxRounds } = this.#parts;
    if (begun !== 'turn started') {
      // The restart may have come between the reply and the record of it.
      if (plane.doRead(turn.message)) { this.#settle(run); return; }
      rounds.push(...this.#roundsOf(turn.message));
      await this.#noteWhatStopped(run);
    }
    if (turn.shown) {
      this.#requireStands(run);
      run.stream.signal();
    } else if (!(await this.#showFirst(run))) { this.#settle(run); return; }
    for (;;) {
      const end = this.#endOf(run);
      if (end) { await this.#reply(run, end); return; }
      const next = nextCall(rounds);
      if (next) {
        if (await this.#call(run, next.at, next.i)) continue;
        return;
      }
      if (rounds.length >= maxRounds) throw new TurnStoppedError('max-depth', `the turn took ${maxRounds} rounds and had not replied`);
      await this.#takeIn(run);
      const round = await this.#ask(run);
      this.#requireStands(run);
      const at: RoundAt = { id: crypto.randomUUID(), validFrom: '', round };
      await this.#write(run, at, round);
      rounds.push(at);
    }
  }

  /**
   * How the turn ended, if it has. Only its last round can say so, since nothing is asked of the model
   * after an end. An empty round ends it only right after another: the model is asked once more first. The calls that follow the one that ended it have not run, and never will.
   */
  #endOf({ rounds }: Run): TurnEnd | undefined {
    const all = rounds.map(({ round }) => round);
    const last = all.at(-1);
    if (!last) return undefined;
    const words = last.text.trim();
    if (this.#parts.stopsRepeats && words && sincePost(all).slice(0, -1).some(({ text }) => text.trim() === words)) {
      return { stop: 'loop-detected', detail: 'repeated model text' };
    }
    if (last.calls.length === 0) {
      if (words) return { stop: 'no-tool-calls', detail: 'the model replied with no tool call', reply: last.text };
      const before = all.at(-2);
      return before && isEmpty(before) ? { stop: 'empty-reply', detail: 'the model replied twice with no text and no tool call' } : undefined;
    }
    for (const [i, call] of last.calls.entries()) {
      if (!ran(call)) return undefined;
      const { name } = parseToolCall(call.raw, i);
      if (call.error === REPEATED) return { stop: 'loop-detected', detail: `repeated tool call ${name}` };
      const { ends } = this.#tool(name) ?? {};
      if (!ends || call.error !== undefined) continue;
      const before = [...all.slice(0, -1).flatMap(({ calls }) => calls), ...last.calls.slice(0, i)].map(asRan);
      const end = ends(asRan(call), before);
      if (end) return end;
    }
    return undefined;
  }

  /** Make the turn's prompt, and answer whether there is one: a turn whose posts are all for others in
   *  the chat ends without one. */
  async #showFirst(run: Run): Promise<boolean> {
    const { chat, turn } = run;
    const { plane, firstMessages, keepWithPrompt } = this.#parts;
    const speaksFirst = turn.posts.length === 0;
    const started = turn.posts;
    const posts = await this.#forAgent(run, started);
    if (posts.length === 0 && !speaksFirst) return false;
    this.#requireStands(run);
    turn.posts = posts;
    this.#noteWhose(run);
    run.stream.signal();
    const through = this.#record(chat)!.takenThrough;
    const thread = postsIn(plane, chat).filter((post) => speaksFirst || byMoment(post, through!) <= 0);
    const kept = await keepWithPrompt?.();
    const messages = await firstMessages({ chat, posts, thread });
    this.#requireStands(run);
    if (kept !== undefined) turn.kept = kept;
    turn.shown = [{ before: 1, posts: started, messages }];
    this.#keep(chat, turn);
    return true;
  }

  /**
   * Show the model whatever was posted since it was last shown any, ahead of its next call. What is
   * posted while that is made ready is shown too, so the call leaves nothing out.
   */
  async #takeIn(run: Run): Promise<void> {
    const { chat, turn, rounds } = run;
    for (;;) {
      this.#requireStands(run);
      // A person's post ends a turn that answers none, and gets one of its own.
      if (turn.posts.length === 0) return;
      const { thread, waiting } = this.#postedAfter(chat, this.#record(chat)!.takenThrough);
      if (thread.length === 0) return;
      const posts = [...turn.posts, ...await this.#forAgent(run, waiting)];
      const messages = await this.#parts.laterMessages({ chat, posts, thread, shownBytes: shownBytes(run) });
      this.#requireStands(run);
      turn.posts = posts;
      turn.shown!.push({ before: rounds.length + 1, posts: waiting, messages });
      this.#keep(chat, turn, snapshotOf(thread.at(-1)!));
      this.#noteWhose(run);
      this.#log.info('turn took in new posts', { ...this.#about(run), new: waiting.map(({ id }) => id) });
    }
  }

  /** The ones of these posts that the agent should answer. */
  async #forAgent(run: Run, posts: MessageSnapshot[]): Promise<MessageSnapshot[]> {
    if (posts.length === 0) return [];
    const forAgent = new Set((await this.#parts.postsForAgent({ chat: run.chat, posts })).map(({ id }) => id));
    for (const { id } of posts) {
      if (!forAgent.has(id)) this.#log.info('post passed over', { instanceName: this.#parts.lmz().instanceName, chat: run.chat, post: id });
    }
    return posts.filter(({ id }) => forAgent.has(id));
  }

  /**
   * Store what the call that the turn stopped at came to: the answer it waited for, or that a restart cut
   * it off. A tool call that a restart cut off may have taken effect, so it is never run again, and the
   * model is told. A model call changed nothing, so it is made once more. A second cut before the same
   * answer ends the turn, since the call itself may be what stops the host. A turn with no prompt yet had
   * not come to its first call, and begins again. After {@link MOST_CUTS_BEFORE_PROMPT} of those it ends
   * too, or a post that stops the host as its prompt is built would stop it at every start.
   */
  async #noteWhatStopped(run: Run): Promise<void> {
    const { chat, turn, rounds } = run;
    if (turn.waiting) {
      const { call, acted, answer } = turn.waiting;
      const at = rounds.at(-1)!;
      const held = at.round.calls[call]!;
      const outcome = held.result === undefined ? answer : { ...answer, result: { ...held.result as object, ...answer!.result as object | undefined } };
      await this.#write(run, at, withCall(at.round, call, { ...held, ...acted, ...outcome }));
      this.#requireStands(run);
      delete turn.waiting;
      this.#keep(chat, turn);
      return;
    }
    if (this.#endOf(run)) return;
    const next = nextCall(rounds);
    if (next) {
      const { at, i } = next;
      const { raw } = at.round.calls[i]!;
      const post = this.#postOfCall(turn, raw);
      const { plane, agent } = this.#parts;
      const acted = actForPost(plane, agent(), post, () => this.#actedFor(post));
      await this.#write(run, at, withCall(at.round, i, { raw, ...acted, error: CUT_OFF }));
      return;
    }
    if (!turn.shown) {
      turn.cutsBeforePrompt = (turn.cutsBeforePrompt ?? 0) + 1;
      if (turn.cutsBeforePrompt > MOST_CUTS_BEFORE_PROMPT) throw new TurnStoppedError('interrupted', `the turn was cut off ${turn.cutsBeforePrompt} times before it had a prompt`);
      this.#keep(chat, turn);
      return;
    }
    const at = rounds.length + 1;
    if (turn.cutAt === at) throw new TurnStoppedError('interrupted', `the model call of round ${at} was cut off twice`);
    turn.cutAt = at;
    this.#keep(chat, turn);
  }

  /** The post a stored call is for, if it names one that it may be for. */
  #postOfCall(turn: TurnRecord, raw: unknown): MessageSnapshot | undefined {
    const { name, args } = parseToolCall(raw, 0);
    const named = postOf(postsToName(this.#tool(name), turn), args);
    return 'error' in named ? undefined : named.post;
  }

  /** What a round records of a call that runs for `post`: the post, and the claims on it. The caller holds
   *  them by then ({@link actForPost}). */
  #actedFor(post: MessageSnapshot | undefined): Attribution {
    return post ? { messageSnapshot: post, claims: toRecordedClaims(this.#parts.lmz().callContext.originAuth!.claims as unknown as AuthClaims) } : {};
  }

  /** The tools a turn has. */
  #toolsOf({ posts }: TurnRecord): ReadonlyArray<AgentTool<Host>> {
    const { tools } = this.#parts;
    return posts.length > 0 ? tools : tools.filter(({ withoutPost }) => withoutPost);
  }

  #tool(name: string, tools = this.#parts.tools): AgentTool<Host> | undefined {
    return tools.find(({ definition }) => definition.function.name === name);
  }

  /**
   * What the model is sent in a turn: its prompt, each round so far with what its calls came to, and the
   * posts that came meanwhile, each ahead of the round that it was first shown them for. `toFix` says
   * whether the last round left something to fix.
   *
   * A round is sent as what the model thought and said, what each call came to, and then the pictures they
   * opened and what is to be fixed. DeepSeek asks for the thinking back in a request that offers tools
   * (https://api-docs.deepseek.com/guides/thinking_mode/). Without it, the model works out again after each
   * call whose yes it has, and sooner or later gets one wrong.
   */
  async #sent(run: Run): Promise<SentRound> {
    const { turn, rounds } = run;
    const messages: ChatMessage[] = [];
    for (const [k, at] of rounds.entries()) {
      at.sent ??= await this.#sentOf(at.round, rounds.slice(0, k));
      messages.push(...aheadOf(turn, at.round.index), ...at.sent.messages);
    }
    return { messages: [...messages, ...aheadOf(turn, rounds.length + 1)], toFix: rounds.at(-1)?.sent!.toFix ?? false };
  }

  /** What the model is sent of one round, whose calls have all run. `earlier` is each round before it. */
  async #sentOf(round: StoredRound, earlier: readonly RoundAt[]): Promise<SentRound> {
    if (isEmpty(round)) return { messages: [{ role: 'user', content: afterEmpty(round) }], toFix: true };
    const { text, reasoning, calls } = round;
    const parsed = calls.map(({ raw }, i) => parseToolCall(raw, i));
    const messages: ChatMessage[] = [
      { role: 'assistant', content: text, ...(reasoning !== undefined ? { reasoning_content: reasoning } : {}), tool_calls: calls.map(({ raw }, i) => sentBack(raw, parsed[i]!)) },
    ];
    const after: ChatMessage[] = [];
    const before = earlier.flatMap(({ round }) => round.calls).map(asRan);
    let toFix = false;
    for (const [i, call] of calls.entries()) {
      const { id, name } = parsed[i]!;
      const { result, error } = call;
      const tool = this.#tool(name);
      const shown = pictureIn(result);
      const reads = error !== undefined ? { error } : shown ? { file: shown.file, shown: SHOWN_AFTER }
        : tool?.forModel ? await tool.forModel(this.#parts.host, result) : result;
      messages.push(toolResultMessage(id, reads));
      if (shown) after.push(shownPictureMessage(attachmentLabel(shown.file), shown.picture));
      const made = asRan(call);
      const asked = error === undefined ? tool?.toFix?.(made, before) ?? [] : [];
      after.push(...asked.map((content) => ({ role: 'user' as const, content })));
      toFix ||= error !== undefined || asked.length > 0;
      before.push(made);
    }
    return { messages: [...messages, ...after], toFix };
  }

  /** One call to the model, as the round it makes. */
  async #ask(run: Run): Promise<StoredRound> {
    const { log, model, sendsWords, pictureBytes } = this.#parts;
    const index = run.rounds.length + 1;
    const { params, fixParams = params, ...caller } = model(run.chat);
    const { messages, toFix } = await this.#sent(run);
    const sent = await withPictureBytes(messages, pictureBytes);
    run.stream.ask(sendsWords(run.chat), run.turn.shown!.flatMap(({ posts }) => posts.map(({ id }) => id)));
    let raw: unknown;
    try {
      raw = await callModel({
        ...caller, log, about: { ...this.#about(run), round: index },
        onPiece: (piece) => run.stream.piece(piece),
        onTry: () => run.stream.signal(),
      }, {
        messages: sent, params: toFix ? fixParams : params,
        tools: this.#toolsOf(run.turn).map((tool) => (postsToName(tool, run.turn).length > 0 ? takingPost(tool.definition) : tool.definition)),
      });
    } catch (cause) {
      throw new TurnStoppedError(cause instanceof ModelRefusedError ? 'model-refused' : 'error', MODEL_CALL_FAILED, { cause });
    }
    run.stream.flush();
    const first = shownAhead(run.turn, index).flatMap((each) => each.posts);
    return { ...roundOf(index, parseModelTurn(raw)), ...(first.length > 0 ? { posts: first } : {}) };
  }

  /** Run one call of a round, and store what it came to. Answers whether the run goes on, which it doesn't
   *  where the call's answer comes later. */
  async #call(run: Run, at: RoundAt, i: number): Promise<boolean> {
    const { raw } = at.round.calls[i]!;
    const id = crypto.randomUUID();
    const { later, ...outcome } = await this.#outcomeOf(run, raw, id);
    this.#requireStands(run);
    if (!later || later.more.first) await this.#write(run, at, withCall(at.round, i, { raw, ...outcome }));
    if (!later) return true;
    this.#requireStands(run);
    const { waitMs, unanswered, more } = later;
    this.#wait(run, { id, call: i, waitMs, unanswered, acted: { messageSnapshot: outcome.messageSnapshot, claims: outcome.claims } }, more);
    return false;
  }

  /** What one tool call comes to, or the first part of that with the {@link Later} its tool answered. */
  async #outcomeOf(run: Run, raw: unknown, id: string): Promise<Outcome & Attribution & { later?: Later }> {
    const { plane, agent, host, toolArgs, notJsonAdvice, stopsRepeats } = this.#parts;
    const { chat, turn } = run;
    const { name, args: sent, argsParseError } = parseToolCall(raw, 0);
    const tool = this.#tool(name, this.#toolsOf(turn));
    if (!tool) return { error: `there is no tool '${name}'` };
    if (sent === undefined) return { error: `the arguments of ${name} are not JSON: ${argsParseError}${notJsonAdvice ? `. ${notJsonAdvice}` : ''}` };
    const named = postOf(postsToName(tool, turn), sent);
    if ('error' in named) {
      this.#log.info('a call named no post it may be for', { ...this.#about(run), tool: name, post: named.named });
      return { error: named.error };
    }
    const { post, args } = named;
    const misfit = await toolArgsError(toolArgs(), { name, argsType: tool.argsType, properties: tool.definition.function.parameters.properties }, args);
    if (misfit) return { error: misfit };
    if (stopsRepeats && !tool.mayRepeat && isRepeat(run, name, sent)) return { error: REPEATED };
    // The turn may have run out of time during that check, and its post then says that it stopped.
    this.#requireStands(run);
    if (typeof tool.line === 'string') run.stream.step(tool.line);
    let acted: Attribution = {};
    let result: unknown;
    try {
      result = await actForPost(plane, agent(), post, () => {
        acted = this.#actedFor(post);
        return tool.run(host, args, { chat, call: id });
      });
      const shown = pictureIn(result);
      if (shown) requireRoom(attachmentLabel(shown.file), shown.picture.bytes, shownBytes(run));
    } catch (error) {
      this.#log.debug('a tool was refused or failed', { ...this.#about(run), tool: name, error });
      return { ...acted, error: errorText(error) };
    }
    const later = result instanceof Later ? result : undefined;
    const known = later ? later.more.first : result ?? null;
    if (typeof tool.line === 'function') run.stream.step(tool.line(args, known));
    return { ...acted, result: known, ...(later ? { later } : {}) };
  }

  /** Store what the turn waits for, and then ask for it, since the answer may come as it is asked. */
  #wait(run: Run, waiting: Waiting, { first, ask }: Later['more']): void {
    const { plane, agent } = this.#parts;
    const { chat, turn } = run;
    run.ending = true;
    turn.waiting = waiting;
    this.#keep(chat, turn);
    this.#log.info('turn waits for an answer', { ...this.#about(run), round: run.rounds.length, call: waiting.call });
    this.#limitWait(chat, waiting);
    if (!ask) return;
    try {
      actForPost(plane, agent(), waiting.acted.messageSnapshot, ask);
    } catch (error) {
      this.#log.debug('a tool could not ask for its answer', { ...this.#about(run), error });
      this.answered(chat, waiting.id, first ? {} : { error: errorText(error) });
    }
  }

  /** The turn's rounds, in order. */
  #roundsOf(message: string): RoundAt[] {
    const { plane, roundsOn } = this.#parts;
    return everyPage(plane, roundsOf(message, roundsOn))
      .map(({ resourceId, meta, value }) => {
        const { message: _, ...round } = value as StoredRound & { message: string };
        return { id: resourceId, validFrom: meta.validFrom, round };
      })
      .sort((a, b) => a.round.index - b.round.index);
  }

  /** Store a round, a new one or one with another call's outcome. The agent writes it as itself. */
  async #write(run: Run, at: RoundAt, round: StoredRound): Promise<void> {
    const { plane, roundsOn } = this.#parts;
    const value = { message: run.turn.message, ...round };
    const result = await this.#stored(() => plane.doTransaction({
      [at.id]: at.validFrom ? { op: 'update', ifUnchangedSince: at.validFrom, value } : { op: 'create', typeName: '_ChatRound', nodeId: roundsOn, value },
    }, ''), () => this.#goesOn(run));
    if (!result.ok) throw new Error(`round ${round.index} was not stored: ${JSON.stringify(result.errors)}`);
    at.validFrom = result.validFrom;
    at.round = round;
  }

  /** End the turn with its reply. An end that has none goes by {@link #giveUp}, as an Error does. */
  async #reply(run: Run, end: TurnEnd): Promise<void> {
    if (end.reply === undefined) throw new TurnStoppedError(end.stop, end.detail);
    this.#requireStands(run);
    if (await this.#post(run, end, () => this.#goesOn(run))) this.#log.info('turn replied', this.#about(run));
    this.#settle(run);
  }

  /** Store the agent's post, unless a person's own post has ended the turn by the time it is written.
   *  Answers whether it is stored: anyone in the chat may create a post under its id first. */
  async #post({ chat, turn, rounds: at }: Run, end: TurnEnd, wanted: () => boolean): Promise<boolean> {
    const { plane, lmz, replyFor } = this.#parts;
    const { message, posts, kept } = turn;
    const { content, creates } = (replyFor ?? plainReply)({ ...end, message, kept, rounds: at.map(({ round }) => round) });
    const value = { content, ...(posts.length > 0 ? { answers: posts.map(({ id }) => id) } : {}) };
    const stored = await this.#stored(() => plane.ensureResources({ [message]: { typeName: '_ChatMessage', nodeId: chat, value }, ...creates }, { stillWanted: wanted }), wanted);
    // What the reply came with is stored nowhere now, so the log keeps it.
    if (!stored) this.#log.warn('the id of a reply was taken, so the reply was not stored', { instanceName: lmz().instanceName, chat, message, creates: Object.values(creates ?? {}).map((one) => one.value) });
    return stored;
  }

  /** Make a write, and make it again where a new version of the app's ontology landed as it was
   *  checked, as each build of the app in a `.dev` Star brings one. Such a write has stored nothing. */
  async #stored<T>(write: () => Promise<T>, wanted: () => boolean): Promise<T> {
    for (;;) {
      try {
        return await write();
      } catch (error) {
        if (!(error instanceof StaleMidTransactionError)) throw error;
        if (!wanted()) throw new TurnOverError('this turn ended while it was writing');
      }
    }
  }

  /** End a turn that can't finish, with a post that says so where somebody waits for its answer. */
  async #giveUp(run: Run, thrown: unknown): Promise<void> {
    // A wipe takes the chat from under a step, which then throws, and nobody is waiting.
    if (!this.#stands(run)) return;
    run.over = true;
    run.stream.close();
    const stopped = thrown instanceof TurnStoppedError ? thrown : new TurnStoppedError('error', 'our own code failed', { cause: thrown });
    const { stop, message: detail, cause: error = stopped } = stopped;
    // Each message is an issue of its own, so a host that has a line for each `stop` has an issue for each.
    this.#log.error(this.#parts.replyFor ? `turn failed: ${stop}` : 'turn failed', { ...this.#about(run), stop, detail, error });
    try {
      this.#parts.plane.restoreHostNode();
      if (run.turn.posts.length > 0) await this.#post(run, { stop, detail }, () => this.#stands(run));
    } catch (postError) {
      this.#log.error('the post that says so was not written', { ...this.#about(run), error: postError });
    }
    this.#settle(run);
  }
}

/** What the model is first shown ahead of a round. */
const shownAhead = ({ shown }: TurnRecord, index: number): Shown[] => shown!.filter(({ before }) => before === index);
const aheadOf = (turn: TurnRecord, index: number): ChatMessage[] => shownAhead(turn, index).flatMap(({ messages }) => messages);

/** The size of every picture a turn's model has been shown. */
const shownBytes = ({ turn, rounds }: Run): number =>
  pictureBytesOf(turn.shown?.flatMap(({ messages }) => messages) ?? [])
  + rounds.flatMap(({ round }) => round.calls).reduce((sum, { result }) => sum + (pictureIn(result)?.picture.bytes ?? 0), 0);

/** Whether a turn has made a call before, since its model was last shown a post. The arguments are the
 *  ones the model sent, so the post is among them. */
function isRepeat({ rounds }: Run, name: string, args: unknown): boolean {
  const same = stableStringify(args);
  return sincePost(rounds.map(({ round }) => round)).flatMap(({ calls }) => calls.filter((call) => ran(call) && call.error !== CUT_OFF).map(asRan))
    .some((made) => made.name === name && stableStringify(made.args) === same);
}
