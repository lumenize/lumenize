/**
 * A page's wait for a host, as the page draws it. `HostWait.vue` and `SetupPage.vue` both draw from
 * this, so they agree on when an app is ready and on when its setup has gone wrong.
 */
import { onUnmounted, reactive, readonly } from 'vue';
import { waitUntilHostAnswers } from './host-wait';

/**
 * Where a wait stands:
 *  - `asking`: no probe has missed yet, so there is no wait to show.
 *  - `waiting`: a probe missed, and the seconds are counting.
 *  - `overdue`: it has lasted so long that the setup has gone wrong. The probes go on.
 *  - `ready`: the host answered in time, so a page may go there by itself.
 *  - `late`: the host answered after the page had said its setup went wrong, so going there takes a press.
 */
export type HostWaitPhase = 'asking' | 'waiting' | 'overdue' | 'ready' | 'late';

/** Must be called in a component's setup: the wait stops when the component is unmounted. */
export function useHostWait() {
  const wait = reactive<{ phase: HostWaitPhase; seconds: number }>({ phase: 'asking', seconds: 0 });
  const gone = new AbortController();
  let ticker: ReturnType<typeof setInterval> | undefined;
  const stop = () => { gone.abort(); clearInterval(ticker); };
  onUnmounted(stop);

  /** Ask `url`'s host until it is ready. `onMiss` takes the first miss in place of showing a wait, and the asking stops. */
  async function start(url: string, onMiss?: () => void): Promise<void> {
    await waitUntilHostAnswers(url, {
      signal: gone.signal,
      onWaiting: () => {
        if (onMiss) { stop(); onMiss(); return; }
        const since = Date.now();
        wait.phase = 'waiting';
        ticker = setInterval(() => { wait.seconds = Math.floor((Date.now() - since) / 1000); }, 1000);
      },
      onOverdue: () => { clearInterval(ticker); wait.phase = 'overdue'; },
    });
    if (gone.signal.aborted) return;
    clearInterval(ticker);
    wait.phase = wait.phase === 'overdue' ? 'late' : 'ready';
  }

  return { wait: readonly(wait), start };
}
