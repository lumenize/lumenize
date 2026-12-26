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
 * **A turn answers every post that waits for the agent, whoever wrote it.** It starts with those there
 * are, and its model is shown each new one before its next call. Each call of a tool names the post it is for, and
 * runs under the claims on that one.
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
 */
import { debug } from '@lumenize/debug';
import { isPersonSub, toRecordedClaims } from '@lumenize/mesh';
import type { LmzApi } from '@lumenize/mesh';
import type { AuthClaims } from '@lumenize/mesh/auth';
import { byMoment, postsOf, storedFormOf, waitingPosts } from '@lumenize/resources';
import type { _File, QueryDescriptor, QueryPage, Resources, SnapshotMeta } from '@lumenize/resources';
import { PermissionDeniedError, StaleMidTransactionError } from '@lumenize/resources/errors';
import { stepLine, TURN_SIGNAL_MS, writingLine } from '@lumenize/resources/turn-liveness';
import type { ParserValidator } from '@lumenize/ts-runtime-parser-validator/runtime';
import { attachmentLabel, pictureBytesOf, pictureIn, requireRoom, SHOWN_AFTER, shownPictureMessage, withPictureBytes } from './attachments';
import type { MessageSnapshot } from './chat-constants';
import type { ChatMessage, StoredImagePart } from './codegen-loop';
import { parseModelTurn, parseToolCall, ran, roundOf, sentBack, toolResultMessage, type ModelParams, type StoredCall, type StoredRound } from './model-reply';
import { callModel, type ModelCaller } from './model-call';
import { DELTA_BATCH_CHARS, type ModelPiece } from './model-stream';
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
   * writes the same post. It is in no message to a page until that post is stored: anyone in the
   * chat may create a post, and one created under this id first would take the reply's place.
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
  /** What the turn waits for ({@link Later}), with the id that the answer brings back and whose
   *  claims the call ran under. The call is the first in the last round with no outcome. */
  waiting?: { id: string; waitMs: number; unanswered: Outcome; acted: Attribution };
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
type Outcome = Pick<StoredCall, 'result' | 'error'>;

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

/** One tool an agent has. `Host` is what its tools are handed to work with. */
export interface AgentTool<Host> {
  definition: { readonly type: 'function'; readonly function: { readonly name: string; readonly description: string; readonly parameters: { readonly properties: object; readonly required?: readonly string[] } } };
  /** The name of the TypeScript type its arguments are checked against. */
  argsType: string;
  /** What a page shows while it runs. It names the kind of work and nothing the tool was given,
   *  which could tell one person in a chat what the agent read for another. */
  line: string;
  /** Whether a turn that answers no post has it too. It then runs as the agent, under no person's claims. */
  withoutPost?: true;
  /** Runs under the claims on the post its call is for, with this agent as their `act`. Answers its
   *  result, or a {@link Later}. {@link AgentTurns} adds the argument that names the post, and `args`
   *  is without it. */
  run(host: Host, args: any, at: CallAt): unknown;
}

/**
 * What a tool's `run` answers when its result comes from another mesh node later. The turn is then
 * stored and its run ends, and whoever handles the answer calls {@link AgentTurns.answered}. After
 * `waitMs` with none, the model reads `unanswered` in its place. The tool sends its call last.
 */
export class Later {
  constructor(readonly waitMs: number, readonly unanswered: Outcome) {}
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
  /** How this agent's model is called in one chat. */
  model: (chat: string) => Pick<ModelCaller, 'env' | 'lanes' | 'silentMs'> & { params: ModelParams };
  /** The most rounds a turn may take. */
  maxRounds: number;
  /** How long one run of a turn may take. */
  deadlineMs: number;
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

/** What the model reads for a call that a restart cut off. */
const CUT_OFF: Outcome = { error: 'The app restarted while this ran, so it may have taken effect or not. Read what it would have changed before you send it again.' };

/** What a step throws once its turn is no longer the chat's, so that nothing after it runs. */
class TurnOverError extends Error {
  override name = 'TurnOverError';
}

/** A turn that ran out of time or of rounds. */
class TurnTooLongError extends Error {
  override name = 'TurnTooLongError';
}

const chatKey = (chat: string): string => `chat:${chat}`;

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

/**
 * What a page is sent while a turn runs: a line for each step, and the model's own words where
 * {@link TurnParts.sendsWords} says so. The model's reasoning is never sent.
 */
class TurnStream {
  #words = false;
  /** Whether this call's text has been announced, where its words are not sent. */
  #announced = false;
  #unsent = '';
  #sentAt = 0;
  #send: (text: string) => void;
  constructor(send: (text: string) => void) { this.#send = send; }

  /** A call to the model begins, and `words` says whether its text may be sent. */
  ask(words: boolean): void { this.#words = words; this.#announced = false; }

  /** Say that the turn is alive, with the words that wait for more to join them, if any do. */
  signal(): void {
    const words = this.#unsent;
    this.#unsent = '';
    this.#out(words);
  }

  step(line: string): void { this.#out(stepLine(line)); }

  piece({ kind, text }: ModelPiece): void {
    if (kind === 'text' && this.#words) {
      this.#unsent += text;
      if (this.#unsent.length >= DELTA_BATCH_CHARS || text.includes('\n')) { this.signal(); return; }
    } else if (kind === 'text' && !this.#announced && text.trim() !== '') {
      this.#announced = true;
      this.#out(writingLine());
      return;
    }
    if (Date.now() - this.#sentAt >= TURN_SIGNAL_MS) this.signal();
  }

  /** The call to the model is over, so nothing more joins the words that wait. */
  flush(): void { if (this.#unsent) this.signal(); }

  /** Send nothing more, since the call to the model that ran past the deadline may still answer. */
  close(): void { this.#send = () => {}; }

  #out(text: string): void { this.#sentAt = Date.now(); this.#send(text); }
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
  /** Whether it has given up, so no other step starts. A tool that was running then may still make its
   *  change, and {@link LATE_POST} says that a change stays made. */
  over?: true;
}

/** A round and the place it is stored. */
interface RoundAt { id: string; validFrom: string; round: StoredRound }

export class AgentTurns<Host> {
  readonly #parts: TurnParts<Host>;
  /** What ends each chat's wait for an answer. In memory, so {@link resume} sets each one again. */
  readonly #limits = new Map<string, ReturnType<typeof setTimeout>>();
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
      return this.#begin(chat, turn);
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
          else if (turn?.waiting) this.#limitWait(chat, turn.waiting);
          else if (turn) this.#begin(chat, turn, CUT_OFF);
        });
      } catch (error) {
        this.#log.error('a chat was not taken up again', { chat, error });
      }
    }
  }

  /**
   * The answer that a turn waits for has come ({@link Later}), so the turn goes on from storage,
   * whether or not the host has restarted since. `outcome` is what the model reads of it.
   */
  answered(chat: string, id: string, outcome: Outcome): void {
    const turn = this.#record(chat)?.turn;
    if (turn?.waiting?.id !== id) {
      this.#log.warn('an answer came after its turn had gone on', { instanceName: this.#parts.lmz().instanceName, chat, ...outcome });
      return;
    }
    // Ahead of the record, since it can throw, and a turn that no longer waits is begun by nobody else.
    this.#parts.plane.restoreHostNode();
    clearTimeout(this.#limits.get(chat));
    const { acted } = turn.waiting;
    delete turn.waiting;
    this.#keep(chat, turn);
    this.#asAgent(() => this.#begin(chat, turn, { ...acted, ...outcome }));
  }

  /** End the wait once its time is up. It counts in memory, so a host that restarts counts again. */
  #limitWait(chat: string, { id, waitMs, unanswered }: NonNullable<TurnRecord['waiting']>): void {
    this.#limits.set(chat, setTimeout(() => {
      if (this.#record(chat)?.turn?.waiting?.id === id) this.answered(chat, id, unanswered);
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
  #settle({ chat, turn }: Run): void {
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

  /** `stopped` is what the call that the turn stopped at came to, for a turn that storage holds a
   *  part of. `ctx.waitUntil` keeps the host in memory while the run goes on, for up to 15 minutes. */
  #begin(chat: string, turn: TurnRecord, stopped?: Outcome & Attribution): Promise<void> {
    const run = this.#run(chat, turn, stopped);
    this.#parts.ctx.waitUntil(run);
    return run;
  }

  async #run(chat: string, turn: TurnRecord, stopped?: Outcome & Attribution): Promise<void> {
    const { plane, deadlineMs } = this.#parts;
    // A stream's id is made for the run. The reply's own would tell a page the id before the reply is stored.
    const streamId = crypto.randomUUID();
    const run: Run = {
      chat, turn, rounds: [], subs: [],
      // A page follows the whole turn by the first post it is to answer, which stays the first as others
      // join it. Nobody waits for a turn that answers none, so a page hears nothing of that until it posts.
      stream: new TurnStream((text) => {
        const [first] = turn.posts;
        if (first) plane.streamProgress(storedFormOf('current', postsOf(chat)), streamId, text, chat, first.id);
      }),
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      this.#noteWhose(run);
      this.#log.info(!stopped ? 'turn started' : stopped === CUT_OFF ? 'turn taken up again' : 'turn went on', this.#about(run));
      await Promise.race([
        this.#steps(run, stopped),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new TurnTooLongError(`the turn ran past its ${deadlineMs} ms`)), deadlineMs);
        }),
      ]);
    } catch (error) {
      await this.#giveUp(run, error);
    } finally {
      clearTimeout(timer);
    }
  }

  #about({ chat, turn: { posts }, subs }: Run): Record<string, unknown> {
    return { instanceName: this.#parts.lmz().instanceName, chat, ...(posts.length > 0 ? { posts: posts.map(({ id }) => id), subs } : { speaksFirst: true }) };
  }

  /** Read who wrote the posts the turn is to answer, for {@link #about}, which is called where a read may fail. */
  #noteWhose(run: Run): void {
    run.subs = [...new Set(run.turn.posts.flatMap(({ id }) => this.#parts.plane.doRead(id)?.meta.recordedClaims.sub ?? []))];
  }

  async #steps(run: Run, stopped?: Outcome & Attribution): Promise<void> {
    const { turn, rounds } = run;
    const { plane, maxRounds } = this.#parts;
    if (stopped) {
      // The restart may have come between the reply and the record of it.
      if (plane.doRead(turn.message)) { this.#settle(run); return; }
      rounds.push(...this.#roundsOf(turn.message));
      await this.#noteWhatStopped(run, stopped);
    }
    if (turn.shown) {
      this.#requireStands(run);
      run.stream.signal();
    } else if (!(await this.#showFirst(run))) { this.#settle(run); return; }
    for (;;) {
      const last = rounds.at(-1);
      if (last) {
        for (let i = 0; i < last.round.calls.length; i++) {
          if (ran(last.round.calls[i]!)) continue;
          const call = await this.#call(run, last.round.calls[i]!);
          if (!call) return;
          this.#requireStands(run);
          await this.#write(run, last, withCall(last.round, i, call));
        }
        if (last.round.calls.length === 0) { await this.#reply(run, last.round.text); return; }
      }
      if (rounds.length >= maxRounds) throw new TurnTooLongError(`the turn took ${maxRounds} rounds and had not replied`);
      await this.#takeIn(run);
      const round = await this.#ask(run);
      this.#requireStands(run);
      const at: RoundAt = { id: crypto.randomUUID(), validFrom: '', round };
      await this.#write(run, at, round);
      rounds.push(at);
    }
  }

  /** Make the turn's prompt, and answer whether there is one: a turn whose posts are all for others in
   *  the chat ends without one. */
  async #showFirst(run: Run): Promise<boolean> {
    const { chat, turn } = run;
    const { plane, firstMessages } = this.#parts;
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
    const messages = await firstMessages({ chat, posts, thread });
    this.#requireStands(run);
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
      const messages = await this.#parts.laterMessages({ chat, posts, thread, shownBytes: pictureBytesOf(sentIn(run)) });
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
   * Store what the call that the turn stopped at came to. A tool call that a restart cut off may have
   * taken effect, so it is never run again, and the model is told. A model call changed nothing, so it
   * is made once more. A second cut before the same answer ends the turn, since the call itself may be
   * what stops the host. A turn with no prompt yet had not come to its first call, and begins again.
   * After {@link MOST_CUTS_BEFORE_PROMPT} of those it ends too, or a post that stops the host as its
   * prompt is built would stop it at every start.
   */
  async #noteWhatStopped(run: Run, stopped: Outcome & Attribution): Promise<void> {
    const { chat, turn, rounds } = run;
    const last = rounds.at(-1);
    const i = last?.round.calls.findIndex((call) => !ran(call)) ?? -1;
    if (last && i >= 0) {
      await this.#write(run, last, withCall(last.round, i, { ...last.round.calls[i]!, ...stopped }));
      return;
    }
    if (last && last.round.calls.length === 0) return;
    if (!turn.shown) {
      turn.cutsBeforePrompt = (turn.cutsBeforePrompt ?? 0) + 1;
      if (turn.cutsBeforePrompt > MOST_CUTS_BEFORE_PROMPT) throw new Error(`the turn was cut off ${turn.cutsBeforePrompt} times before it had a prompt`);
      this.#keep(chat, turn);
      return;
    }
    const at = rounds.length + 1;
    if (turn.cutAt === at) throw new Error(`the model call of round ${at} was cut off twice`);
    turn.cutAt = at;
    this.#keep(chat, turn);
  }

  /** The tools a turn has. */
  #toolsOf({ posts }: TurnRecord): ReadonlyArray<AgentTool<Host>> {
    const { tools } = this.#parts;
    return posts.length > 0 ? tools : tools.filter(({ withoutPost }) => withoutPost);
  }

  /** One call to the model, as the round it makes. */
  async #ask(run: Run): Promise<StoredRound> {
    const { log, model, sendsWords, pictureBytes } = this.#parts;
    const { posts } = run.turn;
    const index = run.rounds.length + 1;
    const { params, ...caller } = model(run.chat);
    run.stream.ask(sendsWords(run.chat));
    const raw = await callModel({
      ...caller, log, about: { ...this.#about(run), round: index },
      onPiece: (piece) => run.stream.piece(piece),
      onTry: () => run.stream.signal(),
    }, { messages: await withPictureBytes(sentIn(run), pictureBytes), tools: this.#toolsOf(run.turn).map(({ definition }) => (posts.length > 0 ? takingPost(definition) : definition)), params });
    run.stream.flush();
    const first = shownAhead(run.turn, index).flatMap((each) => each.posts);
    return { ...roundOf(index, parseModelTurn(raw)), ...(first.length > 0 ? { posts: first } : {}) };
  }

  /** Run one tool call, and answer it with what it came to, or with nothing where that comes later. */
  async #call(run: Run, { raw }: StoredCall): Promise<StoredCall | undefined> {
    const { plane, lmz, agent, host, toolArgs } = this.#parts;
    const { chat, turn } = run;
    const { name, args: sent, argsParseError } = parseToolCall(raw, 0);
    const tool = this.#toolsOf(turn).find(({ definition }) => definition.function.name === name);
    if (!tool) return { raw, error: `there is no tool '${name}'` };
    if (sent === undefined) return { raw, error: `the arguments of ${name} are not JSON: ${argsParseError}` };
    const named = postOf(turn.posts, sent);
    if ('error' in named) {
      this.#log.info('a call named no post it may be for', { ...this.#about(run), tool: name, post: named.named });
      return { raw, error: named.error };
    }
    const { post, args } = named;
    const misfit = await toolArgsError(toolArgs(), { name, argsType: tool.argsType, properties: tool.definition.function.parameters.properties }, args);
    if (misfit) return { raw, error: misfit };
    // The turn may have run out of time during that check, and its post then says that it stopped.
    this.#requireStands(run);
    run.stream.step(tool.line);
    const call = crypto.randomUUID();
    let acted: Attribution = {};
    let result: unknown;
    try {
      result = await actForPost(plane, agent(), post, () => {
        if (post) acted = { messageSnapshot: post, claims: toRecordedClaims(lmz().callContext.originAuth!.claims as unknown as AuthClaims) };
        return tool.run(host, args, { chat, call });
      });
      const shown = pictureIn(result);
      if (shown) requireRoom(attachmentLabel(shown.file), shown.picture.bytes, pictureBytesOf(sentIn(run)));
    } catch (error) {
      this.#log.debug('a tool was refused or failed', { ...this.#about(run), tool: name, error });
      return { raw, ...acted, error: errorText(error) };
    }
    if (!(result instanceof Later)) return { raw, ...acted, result: result ?? null };
    this.#requireStands(run);
    turn.waiting = { id: call, ...result, acted };
    this.#keep(chat, turn);
    this.#log.info('turn waits for an answer', { ...this.#about(run), tool: name });
    this.#limitWait(chat, turn.waiting);
    return undefined;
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

  async #reply(run: Run, content: string): Promise<void> {
    if (content.trim() === '') throw new Error('the model replied with no text and no tool call');
    this.#requireStands(run);
    await this.#post(run, content, () => this.#goesOn(run));
    this.#log.info('turn replied', this.#about(run));
    this.#settle(run);
  }

  /** Store the agent's post, unless a person's own post has ended the turn by the time it is written. */
  async #post({ chat, turn }: Run, content: string, wanted: () => boolean): Promise<void> {
    const value = { content, ...(turn.posts.length > 0 ? { answers: turn.posts.map(({ id }) => id) } : {}) };
    await this.#stored(() => this.#parts.plane.ensureResources({ [turn.message]: { typeName: '_ChatMessage', nodeId: chat, value } }, { stillWanted: wanted }), wanted);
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
  async #giveUp(run: Run, error: unknown): Promise<void> {
    // A wipe takes the chat from under a step, which then throws, and nobody is waiting.
    if (!this.#stands(run)) return;
    run.over = true;
    run.stream.close();
    this.#log.error('turn failed', { ...this.#about(run), error });
    try {
      this.#parts.plane.restoreHostNode();
      if (run.turn.posts.length > 0) await this.#post(run, error instanceof TurnTooLongError ? LATE_POST : FAILED_POST, () => this.#stands(run));
    } catch (postError) {
      this.#log.error('the post that says so was not written', { ...this.#about(run), error: postError });
    }
    this.#settle(run);
  }
}

/** What the model is first shown ahead of a round. */
const shownAhead = ({ shown }: TurnRecord, index: number): Shown[] => shown!.filter(({ before }) => before === index);

/** What the model is sent in a turn: its prompt, each round so far with what its calls came to, and the
 *  posts that came meanwhile, each ahead of the round that it was first shown them for. */
function sentIn({ turn, rounds }: Run): ChatMessage[] {
  const aheadOf = (index: number) => shownAhead(turn, index).flatMap(({ messages }) => messages);
  return [...rounds.flatMap(({ round }) => [...aheadOf(round.index), ...messagesOf(round)]), ...aheadOf(rounds.length + 1)];
}

/** A stored round as the model is sent it: what it thought and said, what each of its calls came to, and
 *  the pictures they opened. DeepSeek asks for the thinking back in a request that offers tools
 *  (https://api-docs.deepseek.com/guides/thinking_mode/). Without it, the model works out again after each
 *  call whose yes it has, and sooner or later gets one wrong. */
function messagesOf({ text, reasoning, calls }: StoredRound): ChatMessage[] {
  const parsed = calls.map(({ raw }, i) => parseToolCall(raw, i));
  const shown = calls.map(({ result }) => pictureIn(result));
  return [
    { role: 'assistant', content: text, ...(reasoning !== undefined ? { reasoning_content: reasoning } : {}), tool_calls: calls.map(({ raw }, i) => sentBack(raw, parsed[i]!)) },
    ...calls.map(({ result, error }, i) => toolResultMessage(parsed[i]!.id,
      error !== undefined ? { error } : shown[i] ? { file: shown[i].file, shown: SHOWN_AFTER } : result)),
    ...shown.flatMap((each) => (each ? [shownPictureMessage(attachmentLabel(each.file), each.picture)] : [])),
  ];
}
