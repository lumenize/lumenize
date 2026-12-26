/**
 * Turn liveness — the client-side failure story for a triggered chat turn, as a pure
 * reducer (Studio's failed-turn banner and the tests both consume it).
 *
 * Transient stream chunks are a liveness HINT, not truth — best-effort, they drop on a
 * WS reconnect, a slept tab, or a quiet model gap — so the idle window is per-SIGNAL,
 * never total-elapsed: a slow turn that keeps streaming never fails, and a genuinely
 * silent one fails within one idle window instead of hanging as "thinking… forever".
 * The durable post on the subscription is truth: a reply landing (even late,
 * after `failed` already showed) settles the turn and clears the banner. Recovery from
 * `failed` is always a MANUAL re-prompt — a fresh user message, a new turn — never an
 * automatic retry, so a spurious `failed` can never double-generate on its own.
 *
 * One turn runs at a time, so a post sent while another person's turn runs is `waiting`: the
 * agent gets to it when that turn ends. The other turn's chunks keep it out of `failed`, since
 * they show the agent is alive and busy, and a post still waiting with no signal for a whole
 * idle window fails like any other.
 */

export type TurnPhase = 'awaiting' | 'waiting' | 'failed' | 'settled';

export interface TurnLiveness {
  phase: TurnPhase;
  /** Epoch ms of the last liveness signal — the post itself, then each transient chunk. */
  lastSignalAt: number;
}

/**
 * The idle window: ≫ the max inter-chunk gap (a cold model's first token can lag tens
 * of seconds), well under the server's generation deadline. A too-short window is
 * self-healing — the durable reply clears a spurious `failed` — while a too-long one
 * is the old "thinking… forever" hang, so err short.
 */
export const TURN_IDLE_MS = 90_000;

/**
 * How often the server beats through a running turn (`turn-heartbeat.ts`): four beats per idle
 * window, so a turn survives three consecutive dropped chunks — chunks are best-effort and a WS
 * reconnect or a slept tab loses them — before the window can elapse on a turn that is alive.
 * Derived, not chosen independently: it is a property of the window, and moving one without the
 * other is the mistake this line prevents.
 */
export const TURN_HEARTBEAT_MS = TURN_IDLE_MS / 4;

export function startTurn(now: number): TurnLiveness {
  return { phase: 'awaiting', lastSignalAt: now };
}

/** A transient chunk arrived — generation is alive. Re-arms a `failed` turn too (a late
 *  chunk after a spurious failure means the turn is still running); never unsettles. */
export function signalTurn(t: TurnLiveness, now: number): TurnLiveness {
  return t.phase === 'settled' ? t : { phase: 'awaiting', lastSignalAt: now };
}

/** A chunk of ANOTHER post's turn arrived: the agent is alive and working on someone else's
 *  post, so mine is waiting its turn. Never unsettles. */
export function signalOtherTurn(t: TurnLiveness, now: number): TurnLiveness {
  return t.phase === 'settled' ? t : { phase: 'waiting', lastSignalAt: now };
}

/** The durable reply landed on the subscription — truth. Clears `failed` (reconciliation). */
export function settleTurn(t: TurnLiveness): TurnLiveness {
  return { ...t, phase: 'settled' };
}

/** Periodic check: a turn awaited or waited for, with no signal inside `idleMs`, is `failed`. */
export function evaluateTurn(t: TurnLiveness, now: number, idleMs: number = TURN_IDLE_MS): TurnLiveness {
  return (t.phase === 'awaiting' || t.phase === 'waiting') && now - t.lastSignalAt > idleMs ? { ...t, phase: 'failed' } : t;
}

/** Which single status bubble the thread shows beneath the durable messages. */
export type TurnDisplay = 'streaming' | 'failed' | 'waiting' | 'thinking' | 'none';

/**
 * The rendered status, derived — so PRECEDENCE lives here rather than in a template's
 * `v-if`/`v-else-if` order, where it is invisible to a test.
 *
 * ⚠️ **`failed` outranks `streaming`, and that ordering is the whole point.** A transient
 * stream clears only when its own message lands durably, so a generation that emits
 * chunks and then dies uncommitted leaves a frozen partial reply with nothing to clear
 * it — and if that outranked `failed`, it would hide the banner forever. That is the
 * "thinking… forever" hang this module exists to kill, wearing a half-written answer
 * instead of a spinner. A late chunk re-arms the turn to `awaiting` ({@link signalTurn}),
 * so a turn that is merely slow goes back to showing its stream.
 */
export function deriveTurnDisplay(o: {
  /** A transient stream is in flight whose message has not yet landed durably. */
  streaming: boolean;
  /** The liveness phase of my in-flight turn, if I have one. */
  phase?: TurnPhase;
  /** My message is posted and no durable reply links back to it yet. */
  awaitingReply: boolean;
}): TurnDisplay {
  if (o.phase === 'failed') return 'failed';
  if (o.streaming) return 'streaming';
  // Between another turn's chunks nothing streams, and my post is waiting, not being thought about.
  if (o.phase === 'waiting' && o.awaitingReply) return 'waiting';
  return o.awaitingReply ? 'thinking' : 'none';
}

/**
 * Whether Studio locks the preview: while a turn is running, whoever posted it. The agent is
 * writing the app's `.dev` data then, often from the preview's own tabs, so a click there would
 * race it. A `failed` turn unlocks, so a lost turn never leaves the preview locked for good.
 */
export function previewLocked(display: TurnDisplay): boolean {
  return display === 'streaming' || display === 'thinking' || display === 'waiting';
}

// ── What a running turn's stream says it is doing ──
// The stream is text: the model's thinking as it arrives, and a line for each step the loop
// takes. Between them come long silences — the model writing a whole file as one tool call, a
// build — so a page shows a clock, and the newest thing the text says ({@link readTurnStream}).

/** Starts the line of a step the loop took: a file written, a build started. Counted. */
export const STEP_MARK = '▸ ';
/** Starts the line saying the model has begun writing a tool call. Not counted: its step line follows. */
export const PENDING_MARK = '◦ ';

/** Starts the line saying the model is writing text, sent where the words themselves are not. */
export const WRITING_MARK = '✎ ';

/** A step's line in the stream, on a line of its own whatever came before it. */
export function stepLine(step: string): string { return `\n${STEP_MARK}${step}\n`; }
/** The line saying the model has begun writing a call to `tool`, whose arguments stream in silence. */
export function pendingLine(tool: string): string { return `\n${PENDING_MARK}preparing ${tool}…\n`; }

/** The line saying the model has begun writing text that the page is not sent. */
export function writingLine(): string { return `\n${WRITING_MARK}writing…\n`; }

/** What the text of a running turn's stream says so far. */
export interface StreamedTurn {
  /** What came last: a step, or a call the model has begun to write; text the page is not sent; words it is sent. `thinking` while the text says nothing. */
  row: 'thinking' | 'step' | 'writing' | 'words';
  /** How many steps the turn has taken. A call the model has only begun to write is not one yet. */
  steps: number;
  /** What came last, as text: the line our own code put there, or all the words since that line. */
  latest: string;
  /** All the words the model wrote, less the lines our own code put among them. */
  words: string;
}

/** Read a stream's text. Every page reads it here, so a mark that one of them learns, all of them know. */
export function readTurnStream(text: string): StreamedTurn {
  let row: StreamedTurn['row'] = 'thinking';
  let steps = 0;
  let latest: string[] = [];
  const words: string[] = [];
  for (const line of text.split('\n')) {
    const mark = [STEP_MARK, PENDING_MARK, WRITING_MARK].find((one) => line.startsWith(one));
    if (mark) {
      if (mark === STEP_MARK) steps++;
      row = mark === WRITING_MARK ? 'writing' : 'step';
      latest = [line.slice(mark.length)];
      words.push(''); // what is written after our line starts a paragraph of its own
      continue;
    }
    words.push(line);
    if (row === 'words') latest.push(line);
    else if (line.trim() !== '') { row = 'words'; latest = [line]; }
  }
  return { row, steps, latest: latest.join('\n').trim(), words: words.join('\n').trim() };
}

/** The least time between two signals that say only that the model has sent something. */
export const TURN_SIGNAL_MS = 2_000;
/** How long after a signal the line of an app's page still pulses: one signal's time, and one tick of the page's clock. */
export const TURN_PULSE_MS = TURN_SIGNAL_MS + 1_000;
/** How long a page waits for the next signal before it says that the agent is slow. */
export const TURN_SLOW_MS = 10_000;

/**
 * What the page of an app says of a running turn. `row` is which of its lines to show:
 *
 * - `thinking`, from the moment the turn starts
 * - `step`, once the model has called a tool, with the tool's own line
 * - `writing`, while the model writes text the page is not sent
 * - `words`, while it writes text the page is sent
 * - `slow` and `failed`, once nothing has come for {@link TURN_SLOW_MS} and {@link TURN_IDLE_MS}
 *
 * `words` is all the text the page was sent so far, less the lines our own code put in it. It stays
 * under every row, since what the model has written stays on the page until the reply is stored.
 */
export interface TurnLine { row: 'thinking' | 'step' | 'writing' | 'words' | 'slow' | 'failed'; step?: string; words: string }

/**
 * Which line an app's page shows for a turn, from the text of its stream and how long ago the last
 * signal came. The silence outranks what the stream said last: a model that has stalled while it
 * writes shows as slow, and not as writing.
 */
export function deriveTurnLine({ text, quietMs }: { text: string; quietMs: number }): TurnLine {
  const { row, latest, words } = readTurnStream(text);
  if (quietMs >= TURN_IDLE_MS) return { row: 'failed', words };
  if (quietMs >= TURN_SLOW_MS) return { row: 'slow', words };
  return { row, ...(row === 'step' ? { step: latest } : {}), words };
}

/** Elapsed seconds as a clock: `0:07`, `2:14`, `12:05`. */
export function formatElapsed(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
