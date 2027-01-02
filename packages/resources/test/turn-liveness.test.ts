/**
 * Turn liveness (src/turn-liveness.ts) — pure reducer over (posted, chunk, durable
 * reply, clock), so this needs no running system (live.md's stated-reason carve-out):
 * time is a parameter, and the composite paths around it are covered elsewhere — the
 * durable-reply truth by the trigger e2e (`chat-trigger.test.ts`) and the reconnect
 * re-derive by its subscription-walk test, with the rendered wiring driven live by
 * `studio-chat-reload`.
 *
 * The three limbs are the failure story's own: a silent turn FAILS within one idle
 * window (never hangs), a slow-but-streaming turn NEVER fails (the window is
 * per-signal, not total-elapsed), and a committing reply settles — clearing even an
 * already-shown `failed` (reconciliation), with recovery otherwise manual-only.
 */
import { describe, it, expect } from 'vitest';
import { startTurn, settleTurn, evaluateTurn, deriveTurnDisplay, readTurnStream, stepLine, streamedText, watchTurn, TURN_IDLE_MS, type WatchedTurn } from '@lumenize/resources/turn-liveness';

describe('turn liveness', () => {
  it('a genuinely silent turn fails within one idle window — not a hang', () => {
    let t = startTurn(0);
    // Inside the window: still awaiting (no premature failure) …
    t = evaluateTurn(t, TURN_IDLE_MS - 1);
    expect(t.phase).toBe('awaiting');
    // … one tick past it with zero signals: failed. This is the loud conversion of the
    // old "thinking… forever" silence.
    t = evaluateTurn(t, TURN_IDLE_MS + 1);
    expect(t.phase).toBe('failed');
  });

  it('a slow-but-streaming turn never fails — the window is per-signal, not total-elapsed', () => {
    let t = startTurn(0);
    // 10× the idle window in total, but every inter-chunk gap stays inside it.
    const gap = TURN_IDLE_MS / 2;
    for (let now = gap; now <= TURN_IDLE_MS * 10; now += gap) {
      t = evaluateTurn(t, now);
      t = startTurn(now);
    }
    expect(t.phase).toBe('awaiting');
  });

  it('the durable reply settles the turn — clearing even an already-shown failed', () => {
    // The chunks-dropped-during-a-reconnect shape: no signals ever arrive, failed
    // shows, then the committed reply lands late on the re-derived subscription.
    let t = startTurn(0);
    t = evaluateTurn(t, TURN_IDLE_MS * 2);
    expect(t.phase).toBe('failed');
    t = settleTurn(t);
    expect(t.phase).toBe('settled');
    // Another sweep cannot resurrect a settled turn.
    expect(evaluateTurn(t, TURN_IDLE_MS * 9).phase).toBe('settled');
  });

  it('a late chunk re-arms a failed turn back to awaiting — generation is alive after all', () => {
    let t = startTurn(0);
    t = evaluateTurn(t, TURN_IDLE_MS * 2);
    expect(t.phase).toBe('failed');
    t = startTurn(TURN_IDLE_MS * 2 + 1);
    expect(t.phase).toBe('awaiting');
    // And the window restarts from that signal, not from the post.
    expect(evaluateTurn(t, TURN_IDLE_MS * 2 + 10).phase).toBe('awaiting');
  });
});

/**
 * Which status bubble renders. This lives in the reducer rather than in App.vue's
 * `v-if`/`v-else-if` order because template order is a decision no test can see — and
 * it decided wrongly once: the first cut put the transient stream first, so a
 * chunks-then-dies turn showed a frozen partial reply that `v-else`'d the failed banner
 * away forever (caught by the /build-task verifier panel, 2026-08-28). Every limb below
 * would have stayed green against that template, which is the argument for deriving it.
 */
describe('deriveTurnDisplay', () => {
  it('a failed turn OUTRANKS a frozen partial stream — the masking bug', () => {
    // The shape that bit: chunks arrived (so `streaming` is set and nothing will ever
    // clear it — its message never lands durably), then generation died.
    expect(deriveTurnDisplay({ streaming: true, phase: 'failed', awaitingReply: true }))
      .toBe('failed');
  });

  it('a live stream outranks thinking, and a settled turn shows neither', () => {
    expect(deriveTurnDisplay({ streaming: true, phase: 'awaiting', awaitingReply: true }))
      .toBe('streaming');
    // Settled: the durable reply landed, so `awaitingReply` is false and nothing shows.
    expect(deriveTurnDisplay({ streaming: false, phase: 'settled', awaitingReply: false }))
      .toBe('none');
  });

  it('thinking covers the pre-first-chunk window, and nothing shows with no turn', () => {
    expect(deriveTurnDisplay({ streaming: false, phase: 'awaiting', awaitingReply: true }))
      .toBe('thinking');
    expect(deriveTurnDisplay({ streaming: false, awaitingReply: false })).toBe('none');
  });
});

describe('the turn a page watches', () => {
  const chunks = (...all: Array<[post: string, stream: string, text: string, now: number]>) =>
    all.reduce<WatchedTurn | null>((held, [post, stream, text, now]) => watchTurn(held, { post, stream, text, now }), null)!;

  // MUTATION: follow the stream's own id → the second run starts the clock and the count again.
  it('keeps its clock and its steps where one run ends and the next begins', () => {
    const turn = chunks(['jennifer', 'run 1', stepLine('running code in the preview…'), 1_000], ['jennifer', 'run 2', '', 9_000], ['jennifer', 'run 2', stepLine('building…'), 12_000]);
    expect(turn.since).toBe(1_000);
    expect(readTurnStream(streamedText(turn))).toMatchObject({ steps: 2, latest: 'building…' });
  });

  // MUTATIONS: add each chunk's text to what is held → the step counts twice, since a chunk brings all
  // that its run has streamed. Keep what is held for another post → the next turn starts at the last one's clock.
  it('holds what each run has streamed once, and starts again with a turn that began with another post', () => {
    const one = chunks(['jennifer', 'run 1', stepLine('building…'), 1_000], ['jennifer', 'run 1', `${stepLine('building…')}Built.`, 2_000]);
    expect(readTurnStream(streamedText(one))).toMatchObject({ steps: 1, latest: 'Built.' });
    expect(watchTurn(one, { post: 'austen', stream: 'run 3', text: '', now: 5_000 })).toEqual({ post: 'austen', since: 5_000, runs: [{ stream: 'run 3', text: '' }], read: [] });
  });

  // MUTATIONS: take a chunk that names no posts for one that says none were read. Keep them for the next turn.
  it('keeps the posts the turn has read until a chunk names more, across its runs', () => {
    const say = (held: WatchedTurn | null, stream: string, read?: string[], post = 'jennifer') => watchTurn(held, { post, stream, text: '', now: 0, read });
    let turn = say(null, 'run 1');
    expect(turn.read).toEqual([]);
    turn = say(say(turn, 'run 1', ['jennifer']), 'run 1');
    expect(turn.read).toEqual(['jennifer']);
    turn = say(say(turn, 'run 2'), 'run 2', ['jennifer', 'austen']);
    expect(turn.read).toEqual(['jennifer', 'austen']);
    expect(say(turn, 'run 3', undefined, 'later').read).toEqual([]);
  });
});

describe('what a running turn\'s stream says it is doing', () => {
  // MUTATIONS: take one mark out of the list the reader knows, for each of the three. Count a call
  // the model has begun to write as a step.
  it('reads every mark that a page of ours knows, and counts only the steps', async () => {
    const { pendingLine, writingLine } = await import('../src/turn-liveness');
    const stream = ['I will write the view.', pendingLine('write_file'), stepLine('wrote src/App.vue'), 'Now the build.', stepLine('building…'), writingLine(), 'It is\nbuilt.'];
    const saysAfter = stream.map((_, i) => {
      const { row, steps, latest } = readTurnStream(stream.slice(0, i + 1).join(''));
      return [row, steps, latest];
    });
    expect(saysAfter).toEqual([
      ['words', 0, 'I will write the view.'],
      ['step', 0, 'preparing write_file…'],
      ['step', 1, 'wrote src/App.vue'],
      ['words', 1, 'Now the build.'],
      ['step', 2, 'building…'],
      ['writing', 2, 'writing…'],
      ['words', 2, 'It is\nbuilt.'],
    ]);
    expect(readTurnStream(stream.join('')).words, 'no line of ours is among the words').toBe('I will write the view.\n\n\n\nNow the build.\n\n\n\nIt is\nbuilt.');
  });

  it('takes a mark only at the start of a line, and a step\'s line starts one whatever came before', () => {
    expect(readTurnStream('')).toEqual({ row: 'thinking', steps: 0, latest: '', words: '' });
    expect(readTurnStream('use ▸ as a bullet')).toMatchObject({ row: 'words', steps: 0, latest: 'use ▸ as a bullet' });
    expect(readTurnStream('thinking with no newline' + stepLine('read src/App.vue')).steps).toBe(1);
    expect(readTurnStream(stepLine('read a') + stepLine('read b')).steps).toBe(2);
  });

  it('formats elapsed seconds as a clock', async () => {
    const { formatElapsed } = await import('../src/turn-liveness');
    expect([0, 7, 60, 134.9, 725].map(formatElapsed)).toEqual(['0:00', '0:07', '1:00', '2:14', '12:05']);
  });
});

describe('previewLocked', () => {
  it('locks while a turn runs, and never on a failed or settled one', async () => {
    const { previewLocked } = await import('../src/turn-liveness');
    expect((['streaming', 'thinking'] as const).map(previewLocked)).toEqual([true, true]);
    // A lost turn must not leave the preview locked: `failed` is what the idle window turns a hang into.
    expect((['failed', 'none'] as const).map(previewLocked)).toEqual([false, false]);
  });
});

describe('which line an app\'s page shows for a turn', () => {
  it('goes by the newest thing the stream says, and keeps every word that came', async () => {
    const { deriveTurnLine, stepLine, writingLine } = await import('../src/turn-liveness');
    const line = (text: string) => deriveTurnLine({ text, quietMs: 0 });
    expect(line('')).toEqual({ row: 'thinking', words: '' });
    expect(line(stepLine('Looking something up'))).toEqual({ row: 'step', step: 'Looking something up', words: '' });
    expect(line(stepLine('Looking something up') + writingLine())).toEqual({ row: 'writing', words: '' });
    expect(line('Let me look.')).toEqual({ row: 'words', words: 'Let me look.' });
    // A call after words shows its line, and the words stay. What comes after it is a paragraph of its own.
    const looked = 'Let me look.' + stepLine('Looking something up');
    expect(line(looked)).toEqual({ row: 'step', step: 'Looking something up', words: 'Let me look.' });
    expect(line(looked + 'You have eggs.')).toEqual({ row: 'words', words: 'Let me look.\n\nYou have eggs.' });
    expect(line('First\n\n- one\n- two').words, 'a line break the model wrote stays').toBe('First\n\n- one\n- two');
  });

  it('says that the agent is slow, and then that no reply came, whatever the stream said last', async () => {
    const { deriveTurnLine, stepLine, TURN_SLOW_MS } = await import('../src/turn-liveness');
    for (const text of ['', 'Let me look.', stepLine('Looking something up')]) {
      const rows = [TURN_SLOW_MS - 1, TURN_SLOW_MS, TURN_IDLE_MS - 1, TURN_IDLE_MS].map((quietMs) => deriveTurnLine({ text, quietMs }).row);
      expect(rows.slice(1), text).toEqual(['slow', 'slow', 'failed']);
      expect(rows[0], text).not.toBe('slow');
    }
    expect(deriveTurnLine({ text: 'Let me look.', quietMs: TURN_IDLE_MS }).words, 'the words stay').toBe('Let me look.');
  });
});
