/** The turn that runs in the chat a page shows, kept from what the mesh node streams about it. */
import { computed, onScopeDispose, ref, watch, type ComputedRef } from 'vue';
import { deriveTurnLine, formatElapsed, TURN_PULSE_MS, type TurnLine } from '@lumenize/resources/turn-liveness';
import type { NebulaClient } from '@lumenize/resources/frontend';

/** What the page shows of the turn. */
export interface RunningTurn extends TurnLine {
  /** Whether a signal came just now. The mesh node sends one as the model sends something, so this ends when the model stalls. */
  pulsing: boolean;
  /** How long the turn has run, such as `0:07`, until the page has given it up. */
  clock?: string;
  /** The ids of the posts that the agent has read. */
  read: readonly string[];
}

/** What the chat on show holds: which chat it is, the ids of its posts, and of those an agent answered. */
export interface OpenChat { key: string; posts: ReadonlySet<string>; answered: ReadonlySet<string> }

/**
 * The turn to show in `chat`, or `undefined`. A stream names one post that its turn answers, the
 * first where there are several, so another chat's says nothing here. The turn is over once an
 * agent's post answers that one.
 *
 * `begin` starts the line at once for a post this page sent, ahead of the first signal. Call it only
 * where the agent answers every post. A turn that still runs for an earlier post keeps its line.
 */
export function useRunningTurn(client: NebulaClient, chat: () => OpenChat): { turn: ComputedRef<RunningTurn | undefined>; begin(replyTo: string): void } {
  /** The latest turn, by the post its stream names: what it has streamed, the posts it has read, and the epoch ms of its start and of its last signal. */
  const latest = ref<{ replyTo: string; text: string; read: readonly string[]; startedAt: number; signalAt: number }>();
  const running = computed(() => latest.value && !chat().answered.has(latest.value.replyTo) ? latest.value : undefined);

  // The clock ticks only while there is a turn to time.
  const now = ref(Date.now());
  watch(() => running.value !== undefined, (ticks, _before, onCleanup) => {
    if (!ticks) return;
    const ticking = setInterval(() => { now.value = Date.now(); }, 1_000);
    onCleanup(() => clearInterval(ticking));
  });

  const turn = computed((): RunningTurn | undefined => {
    if (!running.value) return undefined;
    const { text, read, startedAt, signalAt } = running.value;
    const quietMs = now.value - signalAt;
    const line = deriveTurnLine({ text, quietMs });
    return { ...line, read, pulsing: quietMs < TURN_PULSE_MS, ...(line.row === 'failed' ? {} : { clock: formatElapsed((now.value - startedAt) / 1_000) }) };
  });

  onScopeDispose(client.onStreamChunk((_streamId, text, replyTo, read) => {
    if (replyTo === undefined || !chat().posts.has(replyTo)) return;
    const signalAt = now.value = Date.now();
    const held = latest.value?.replyTo === replyTo ? latest.value : undefined;
    latest.value = { replyTo, text, read: read ?? held?.read ?? [], signalAt, startedAt: held?.startedAt ?? signalAt };
  }));
  watch(() => chat().key, () => { latest.value = undefined; });
  // The stream of a turn carries an id no stored post has, so the page says when it is over.
  watch(() => chat().answered, (after, before) => { for (const id of after) if (!before?.has(id)) client.dropStreams(id); });

  return {
    turn,
    begin(replyTo) {
      if (turn.value && turn.value.row !== 'failed') return;
      const startedAt = now.value = Date.now();
      latest.value = { replyTo, text: '', read: [], startedAt, signalAt: startedAt };
    },
  };
}
