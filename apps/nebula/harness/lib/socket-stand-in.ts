/**
 * A `WebSocket` stand-in a scenario hands a Client, for what no product path makes happen on
 * demand: a reconnect the network holds back or refuses, a connection lost at a chosen frame, and
 * a socket slow in one direction. It wraps a real socket, so every frame still reaches the real
 * host. {@link recordingSocket} is a plain real socket that keeps every frame its page is sent.
 */
/** How long the Gateway keeps a Client's answers after its socket drops, in the harness's stack. */
export const GRACE_PERIOD_MS = 5_000;

/** What a scenario-local socket recorded, and what it will do next. */
export interface SocketLog {
  /** When each `connection_status` reached the Client, by `Date.now()`, in order. */
  connectedAt: number[];
  /** Hold the next socket's opening by this long, as a network slow to come back would. */
  holdMs: number;
  /**
   * Fail the next socket before it opens, as a browser reports an upgrade it could not make: an
   * error, then an abnormal close. No real socket is opened for it.
   */
  refuseNext?: boolean;
  /** The newest stand-in, which can drop as a network does. */
  current?: { drop(): void };
  /** Hears every frame the Client sends, just after it went out on the real socket. */
  onSend?: (data: string) => void;
  /** Hears every frame the Client receives, just before the Client handles it. */
  onReceive?: (data: string) => void;
  /** The stall {@link stallSocket} set, while it holds or waits to start. */
  stall?: ArmedStall;
}

/** What a stall did, filled in as frames pass. A limb asserts on it, since a test that matches
 *  nothing would leave the timing to chance. */
export interface SocketStall {
  /** How many frames it held back. */
  held: number;
  /** When it began holding, by `Date.now()`; absent until it starts. */
  startedAt?: number;
  /** What let the frames go: a frame passing the other way, or the timer. */
  releasedBy?: 'frame' | 'timeout';
  /** How long it held, from its start to its release. */
  heldMs?: number;
  /** The start of each frame it held, and of the frame that released it, to read when a limb fails. */
  seen: string[];
}

/**
 * A stall on one direction of the socket. It holds every frame in that direction, never some of
 * them, and lets them go in the order they came, so it changes when frames arrive and never their
 * order: one host sends on one socket in order, and production never delivers a later frame
 * before an earlier one.
 */
export interface StallSpec {
  /** `in` holds what the Client receives; `out` holds what it sends. */
  direction: 'in' | 'out';
  /** Start at the first frame in the held direction that passes this test, which is held too.
   *  Absent, the stall starts at once. */
  startOn?: (frame: string) => boolean;
  /** Let the frames go once a frame passing this test has passed the other way. */
  releaseOn?: (frame: string) => boolean;
  /** Let the frames go this long after the stall started. */
  releaseAfterMs?: number;
}

interface ArmedStall {
  spec: StallSpec;
  record: SocketStall;
  holding: boolean;
  held: Array<() => void>;
  timer?: ReturnType<typeof setTimeout>;
}

/**
 * Stall the Client's socket in one direction, from now or from a frame the spec names, until a
 * frame passes the other way or a timer runs out. One stall at a time: setting another replaces
 * the one before it, started or not. A replaced stall that holds frames keeps them until its own
 * timer, and a frame the new one lets pass meanwhile arrives ahead of them. A limb that sets a
 * stall while another holds accepts that order: `catch-up-keeps-failing` does, since each answer
 * it holds is for a batch the Client has already timed out. The stall follows whichever
 * stand-in is current, so it survives no reconnect: a socket that closes drops what it held, as a
 * network does.
 */
export function stallSocket(log: SocketLog, spec: StallSpec): SocketStall {
  const record: SocketStall = { held: 0, seen: [] };
  const armed: ArmedStall = { spec, record, holding: false, held: [] };
  log.stall = armed;
  if (!spec.startOn) startStall(armed);
  return record;
}

function startStall(armed: ArmedStall): void {
  armed.holding = true;
  armed.record.startedAt = Date.now();
  if (armed.spec.releaseAfterMs !== undefined) {
    armed.timer = setTimeout(() => releaseStall(armed, 'timeout'), armed.spec.releaseAfterMs);
  }
}

function releaseStall(armed: ArmedStall, by: 'frame' | 'timeout'): void {
  if (!armed.holding) return;
  armed.holding = false;
  if (armed.timer) clearTimeout(armed.timer);
  armed.record.releasedBy = by;
  armed.record.heldMs = Date.now() - armed.record.startedAt!;
  for (const deliver of armed.held.splice(0)) deliver();
}

/**
 * Pass one frame in `direction` through the log's stall: hold it while the stall holds this
 * direction, or deliver it and see whether it releases a stall on the other.
 */
function throughStall(log: SocketLog, direction: 'in' | 'out', frame: string, deliver: () => void): void {
  const armed = log.stall;
  if (armed && armed.spec.direction === direction) {
    if (!armed.holding && armed.record.releasedBy === undefined && armed.spec.startOn?.(frame)) startStall(armed);
    if (armed.holding) {
      armed.held.push(deliver);
      armed.record.held++;
      armed.record.seen.push(`held: ${frame.slice(0, 160)}`);
      return;
    }
  }
  deliver();
  if (armed && armed.holding && armed.spec.direction !== direction && armed.spec.releaseOn?.(frame)) {
    armed.record.seen.push(`released by: ${frame.slice(0, 160)}`);
    releaseStall(armed, 'frame');
  }
}

/**
 * A `WebSocket` stand-in over a real one: it can open late, it can stall, and it records each
 * `connection_status`. It implements what `MeshClient` uses of a socket and nothing more.
 */
export function socketFor(log: SocketLog): typeof WebSocket {
  return class ScenarioSocket {
    readyState = 0;
    onopen: ((e: Event) => void) | null = null;
    onmessage: ((e: MessageEvent) => void) | null = null;
    onclose: ((e: CloseEvent) => void) | null = null;
    onerror: ((e: Event) => void) | null = null;
    #ws?: WebSocket;
    constructor(url: string, protocols?: string | string[]) {
      log.current = this;
      if (log.refuseNext) {
        log.refuseNext = false;
        setTimeout(() => {
          this.readyState = 3;
          this.onerror?.(new Event('error'));
          this.onclose?.(new CloseEvent('close', { code: 1006, reason: '' }));
        }, 0);
        return;
      }
      const open = () => {
        const ws = new WebSocket(url, protocols);
        this.#ws = ws;
        ws.onopen = (e) => { this.readyState = 1; this.onopen?.(e); };
        ws.onmessage = (e) => {
          const data = String(e.data);
          throughStall(log, 'in', data, () => {
            // A socket closed while its frames were held drops them, as a network does.
            if (this.#ws !== ws) return;
            try {
              const frame = JSON.parse(data);
              if (frame.type === 'connection_status') log.connectedAt.push(Date.now());
            } catch { /* a heartbeat pong is not JSON */ }
            log.onReceive?.(data);
            this.onmessage?.(e);
          });
        };
        ws.onclose = (e) => { this.readyState = 3; this.#ws = undefined; this.onclose?.(e); };
        ws.onerror = (e) => this.onerror?.(e);
      };
      const hold = log.holdMs;
      log.holdMs = 0;
      if (hold > 0) setTimeout(open, hold); else open();
    }
    /**
     * Lose the connection as a network does: the Client hears an abnormal close at once, and the
     * real socket is closed so the host node sees it go. Its own close event, if one ever comes, is
     * not passed on a second time.
     */
    drop(): void {
      const ws = this.#ws;
      if (!ws) return;
      this.#ws = undefined;
      ws.onclose = null;
      ws.onmessage = null;
      ws.close(4000, 'the network dropped');
      this.readyState = 3;
      this.onclose?.(new CloseEvent('close', { code: 1006, reason: '' }));
    }
    send(data: string): void {
      const ws = this.#ws;
      throughStall(log, 'out', data, () => {
        ws?.send(data);
        log.onSend?.(data);
      });
    }
    close(code?: number, reason?: string): void {
      if (this.#ws) this.#ws.close(code, reason); else this.readyState = 3;
    }
  } as unknown as typeof WebSocket;
}

/**
 * A real `WebSocket` that keeps the text of every frame its page is sent, in order, for a limb
 * that asserts what reached the tab and what did not.
 */
export function recordingSocket(frames: string[]): typeof WebSocket {
  return class extends WebSocket {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      this.addEventListener('message', (e) => { frames.push(String(e.data)); });
    }
  };
}

/** The end moment of the batch page an answer frame carries: the object holding `queries` beside it. */
export function pageMomentOf(text: string): string | undefined {
  const find = (value: unknown): string | undefined => {
    if (typeof value === 'string') {
      if (!value.startsWith('{') && !value.startsWith('[')) return undefined;
      try { return find(JSON.parse(value)); } catch { return undefined; }
    }
    if (Array.isArray(value)) {
      for (const item of value) { const found = find(item); if (found) return found; }
      return undefined;
    }
    if (value && typeof value === 'object') {
      const o = value as Record<string, unknown>;
      if (typeof o.endMoment === 'string' && 'queries' in o) return o.endMoment;
      for (const item of Object.values(o)) { const found = find(item); if (found) return found; }
    }
    return undefined;
  };
  return find(text);
}

/** The moments a frame names, in order: a batch's first page names the tab's moment alone. */
export const momentsIn = (text: string): string[] => text.match(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g) ?? [];
