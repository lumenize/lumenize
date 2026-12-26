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
import { startTurn, signalTurn, signalOtherTurn, settleTurn, evaluateTurn, deriveTurnDisplay, TURN_IDLE_MS } from '@lumenize/resources/turn-liveness';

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
      t = signalTurn(t, now);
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
    // Settled is terminal: a straggler chunk or another sweep cannot resurrect it.
    expect(signalTurn(t, TURN_IDLE_MS * 3).phase).toBe('settled');
    expect(evaluateTurn(t, TURN_IDLE_MS * 9).phase).toBe('settled');
  });

  it('a late chunk re-arms a failed turn back to awaiting — generation is alive after all', () => {
    let t = startTurn(0);
    t = evaluateTurn(t, TURN_IDLE_MS * 2);
    expect(t.phase).toBe('failed');
    t = signalTurn(t, TURN_IDLE_MS * 2 + 1);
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

describe('a post waiting behind another post\'s turn', () => {
  // Mutation: let another turn's chunk leave my turn as it was → nothing re-arms the window, and
  // my post reads `failed` while the agent is plainly alive.
  it('stays out of failed, however long the other turn streams, and shows as waiting', () => {
    let t = startTurn(0);
    const gap = TURN_IDLE_MS / 2;
    for (let now = gap; now <= TURN_IDLE_MS * 4; now += gap) {
      t = evaluateTurn(t, now);
      t = signalOtherTurn(t, now);
    }
    expect(t.phase).toBe('waiting');
    // Between that turn's chunks nothing streams: the bubble says waiting, not thinking.
    expect(deriveTurnDisplay({ streaming: false, phase: t.phase, awaitingReply: true })).toBe('waiting');
    // While it streams, the shared stream shows, as it does for everyone.
    expect(deriveTurnDisplay({ streaming: true, phase: t.phase, awaitingReply: true })).toBe('streaming');
  });

  // Mutation: exempt a waiting post from the idle check → it waits for ever in silence.
  it('fails like any other once a whole idle window passes with no signal at all', () => {
    let t = signalOtherTurn(startTurn(0), 1000);
    t = evaluateTurn(t, 1000 + TURN_IDLE_MS + 1);
    expect(t.phase).toBe('failed');
  });

  it('becomes my own turn when its chunks arrive, and settles when the answer lands', () => {
    let t = signalOtherTurn(startTurn(0), 1000);
    t = signalTurn(t, 2000);
    expect(t.phase).toBe('awaiting');
    t = settleTurn(t);
    expect(signalOtherTurn(t, 3000).phase).toBe('settled');
  });
});

describe('what a running turn\'s stream says it is doing', () => {
  // MUTATIONS: take one mark out of the list the reader knows, for each of the three. Count a call
  // the model has begun to write as a step.
  it('reads every mark that a page of ours knows, and counts only the steps', async () => {
    const { readTurnStream, stepLine, pendingLine, writingLine } = await import('../src/turn-liveness');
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

  it('takes a mark only at the start of a line, and a step\'s line starts one whatever came before', async () => {
    const { readTurnStream, stepLine } = await import('../src/turn-liveness');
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
  it('locks while a turn runs or waits its turn, and never on a failed or settled one', async () => {
    const { previewLocked } = await import('../src/turn-liveness');
    expect((['streaming', 'thinking', 'waiting'] as const).map(previewLocked)).toEqual([true, true, true]);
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
