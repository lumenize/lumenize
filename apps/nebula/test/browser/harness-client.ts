/**
 * HarnessNebulaClient — Promise-wrapped NebulaClient for bench measurement.
 *
 * The bench needs sub-ms timing precision; vi.waitFor's 50ms polling interval
 * dominates that noise floor. A single shared `#pending` slot routes all
 * mesh-callback result paths through one Promise so each bench iteration is
 * a clean `await client.callXxx(...)`.
 *
 * Single-slot is fine for the latency bench because vi.bench (and beforeAll)
 * are sequential. The throughput task uses a Map keyed on resourceId for
 * concurrent in-flight calls.
 *
 * Also captures `bench_marker` frames emitted by
 * the instrumented host nodes (`worker/instrumented-hosts.ts`) for the gateway-hop benchmark
 * (`tasks/gateway-hop-benchmark.md`). Markers are correlated by the
 * callId carried in each frame and timestamped on arrival via
 * `performance.now()`. The decomposed-call helpers (`callStarDelayDecomposed`,
 * `callStarTransactionDecomposed`) thread the callId via the
 * `CallOptions.onSent` callback, then look the marker up by callId.
 */

import { mesh } from '@lumenize/mesh/client';
import { NebulaClient } from '@lumenize/resources/client';
import type { OperationDescriptor, TransactionResult } from '@lumenize/resources/client';

/** Per-call decomposed timing: arrival timestamps from the Node clock. */
export interface DecomposedTimings {
  /** `performance.now()` at the moment `onSent` fires (right before the WS send). */
  sendTs: number;
  /** `performance.now()` when the `bench_marker` frame for this callId arrived. */
  markerArrival: number;
  /** `performance.now()` when the call's response settled the Promise. */
  responseArrival: number;
}

export interface DecomposedCallResult<T> extends DecomposedTimings {
  result: T;
}

export class HarnessNebulaClient extends NebulaClient {
  #pending?: { resolve: (v: any) => void; reject: (e: Error) => void };
  /** Map<callId, markerArrival ms>. Entries are deleted by the helper that consumed them. */
  #markersByCallId = new Map<string, number>();
  /**
   * Map<version, t_arrived ms> — populated by every `applyResourceUpdate` carrying
   * a non-error Snapshot. Used by the fanout bench (`tasks/fanout-scaling-benchmark.md`)
   * to capture per-subscriber push delivery time, correlated by the version the
   * server minted for the commit, which the originator reads off its outcome.
   */
  #fanoutArrivalsByVersion = new Map<string, number>();
  /** Resolvers registered by `waitForFanoutArrival` for versions not yet seen. */
  #pendingFanoutWaits = new Map<string, (t: number) => void>();

  #settle(v: any): void {
    if (v instanceof Error) this.#pending?.reject(v);
    else this.#pending?.resolve(v);
    this.#pending = undefined;
  }

  override onUnknownMessage(message: any): void {
    if (message?.type === 'bench_marker' && typeof message.callId === 'string') {
      this.#markersByCallId.set(message.callId, performance.now());
      return;
    }
    super.onUnknownMessage(message);
  }

  @mesh()
  handlePingResult(r: number | Error): void {
    this.#settle(r);
  }

  /**
   * Override `applyResourceUpdate` to record the Node-side arrival time for
   * every snapshot a batch's step applies, keyed by `snapshot.meta.validFrom`.
   * A subscribe's first snapshot and each later change both flow through here —
   * the fanout bench filters by the originator-generated version so
   * initial-snapshot deliveries don't pollute the measurement. A change arrives
   * as a message carrying its moment, and the batch that message starts brings
   * the snapshot, so the measurement covers both.
   *
   * Calls super to preserve normal subscribe-Promise settlement and bound-state
   * write-through.
   */
  override applyResourceUpdate(
    resourceType: string,
    resourceId: string,
    result: Parameters<NebulaClient['applyResourceUpdate']>[2],
    from?: Parameters<NebulaClient['applyResourceUpdate']>[3],
  ): void {
    if (result && 'meta' in result) {
      const version = result.meta.validFrom;
      const t = performance.now();
      this.#fanoutArrivalsByVersion.set(version, t);
      const waiter = this.#pendingFanoutWaits.get(version);
      if (waiter) {
        this.#pendingFanoutWaits.delete(version);
        waiter(t);
      }
    }
    super.applyResourceUpdate(resourceType, resourceId, result, from);
  }

  /**
   * Resolve with the `performance.now()` timestamp captured when this client's
   * `applyResourceUpdate` fired for `version`. If already received, resolves
   * immediately; otherwise waits until the matching delivery arrives.
   *
   * The version is the moment the commit's outcome carries; a push that arrived
   * before the outcome resolves at once from the kept arrivals.
   */
  waitForFanoutArrival(version: string, timeoutMs = 30_000): Promise<number> {
    const cached = this.#fanoutArrivalsByVersion.get(version);
    if (cached !== undefined) {
      return Promise.resolve(cached);
    }
    return new Promise<number>((resolve, reject) => {
      const timer = globalThis.setTimeout(() => {
        this.#pendingFanoutWaits.delete(version);
        reject(new Error(`waitForFanoutArrival: timeout after ${timeoutMs}ms for version ${version}`));
      }, timeoutMs);
      this.#pendingFanoutWaits.set(version, (t) => {
        globalThis.clearTimeout(timer);
        resolve(t);
      });
    });
  }

  /** Drop any captured arrivals — useful between bench iterations to bound memory. */
  resetFanoutArrivals(): void {
    this.#fanoutArrivalsByVersion.clear();
  }

  // Plain handler for callers that explicitly forward via
  // `(this.ctn() as any).handleResult(remote)` — Galaxy ontology
  // registration uses this pattern.
  handleResult(r: any): void {
    this.#settle(r);
  }

  callStarTransaction(
    starName: string,
    ontologyVersion: string,
    ops: Record<string, OperationDescriptor>,
  ): Promise<DecomposedCallResult<TransactionResult>> {
    return this.#callWithMarker((onSent) => {
      // Transactions now return via `callAsync` (D5 pattern (a)); route the resolved value / rejection
      // into the single-slot `#settle` that `#callWithMarker` awaits.
      this.lmz.callAsync(
        'STAR',
        starName,
        (this.ctn() as any).resources.transaction(ontologyVersion, ops),
        { onSent },
      ).then((r: any) => this.#settle(r), (e: any) => this.#settle(e));
    });
  }

  callStarPing(starName: string): Promise<DecomposedCallResult<number>> {
    return this.#callWithMarker((onSent) => {
      this.lmz.call(
        'STAR',
        starName,
        (this.ctn() as any).ping(),
        // A refused ping settles the slot with its Error; the answer itself arrives as a push.
        (this.ctn() as any).handlePingResult(),
        { onSent, onErrorOnly: true },
      );
    });
  }

  /**
   * Marker helper: dispatches a call whose result is routed to the single `#settle` slot — a
   * `callAsync` `.then`/`.catch` for transactions, or the `handlePingResult`/`handleResult` mesh
   * callbacks for ping/delay — and combines that with the per-callId `bench_marker` arrival into a
   * `DecomposedCallResult`.
   *
   * The dispatch closure receives the `onSent` callback and is responsible for calling
   * `lmz.call(...)` / `lmz.callAsync(...)` with `{ onSent }` in CallOptions.
   */
  #callWithMarker<T>(dispatch: (onSent: (id: string) => void) => void): Promise<DecomposedCallResult<T>> {
    return new Promise<DecomposedCallResult<T>>((resolve, reject) => {
      let callId: string | undefined;
      let sendTs = NaN;
      this.#pending = {
        resolve: (result: T) => {
          const responseArrival = performance.now();
          if (!callId) return reject(new Error('callWithMarker: onSent never fired'));
          const markerArrival = this.#markersByCallId.get(callId);
          if (markerArrival === undefined) {
            return reject(new Error(`callWithMarker: no bench_marker received for callId ${callId}`));
          }
          this.#markersByCallId.delete(callId);
          resolve({ result, sendTs, markerArrival, responseArrival });
        },
        reject,
      };
      dispatch((id: string) => {
        callId = id;
        sendTs = performance.now();
      });
    });
  }

  /**
   * Spike helper: invokes `Star.delay(delayMs)`, which awaits server-side before
   * returning its argument. Uses the 4-arg `call()` fire-back (continuation-only
   * model — no awaited callRaw, which is removed): `delay`'s result is delivered to
   * `handleResult`, combined with the per-callId marker arrival into a
   * `DecomposedCallResult`.
   */
  callStarDelay(starName: string, delayMs: number): Promise<DecomposedCallResult<number>> {
    return this.#callWithMarker<number>((onSent) => {
      const remote = (this.ctn() as any).delay(delayMs);
      this.lmz.call('STAR', starName, remote, (this.ctn() as any).handleResult(remote), { onSent });
    });
  }

  /**
   * Cold-start anatomy (2026-07-22): the pure mesh round-trip. Fires `StarTest.echo(value)`
   * (returns its arg, zero data-plane work) via the 4-arg fire-back into `handleResult`,
   * combined with the per-callId `bench_marker` into a DecomposedCallResult. A COLD echo
   * on a fresh Star measures fresh-Star cold-wake with no ontology/transaction path.
   */
  callStarEcho(starName: string, value: unknown): Promise<DecomposedCallResult<unknown>> {
    return this.#callWithMarker<unknown>((onSent) => {
      const remote = (this.ctn() as any).echo(value);
      this.lmz.call('STAR', starName, remote, (this.ctn() as any).handleResult(remote), { onSent });
    });
  }

  /** Install an ontology version directly on `starName` — `StarTest.applyOntologyForTest`
   *  compiles server-side in the test app (the Galaxy test-install path is deleted;
   *  the deployed Worker carries no compiler). Admin-gated on the star. */
  callStarInstallOntology(
    starName: string,
    cfg: { version: string; types: string },
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      this.#pending = { resolve, reject };
      const remote = (this.ctn() as any).applyOntologyForTest(cfg);
      this.lmz.call('STAR', starName, remote, (this.ctn() as any).handleResult(remote));
    });
  }

}
