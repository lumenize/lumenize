/**
 * A `WebSocket` stand-in a scenario hands a Client, for what no product path makes happen on
 * demand: a reconnect the network holds back or refuses, and a connection lost at a chosen frame.
 * It wraps a real socket, so every frame still reaches the real host.
 */
/** What a scenario-local socket recorded, and what it will do next. */
export interface SocketLog {
  /** Every `connection_status` the Client was told, in order. */
  statuses: boolean[];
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
}

/**
 * A `WebSocket` stand-in over a real one: it can open late, and it records each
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
          try {
            const frame = JSON.parse(String(e.data));
            if (frame.type === 'connection_status') log.statuses.push(frame.subscriptionRequired);
          } catch { /* a heartbeat pong is not JSON */ }
          this.onmessage?.(e);
        };
        ws.onclose = (e) => { this.readyState = 3; this.onclose?.(e); };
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
      ws.onclose = null;
      ws.onmessage = null;
      ws.close(4000, 'the network dropped');
      this.readyState = 3;
      this.onclose?.(new CloseEvent('close', { code: 1006, reason: '' }));
    }
    send(data: string): void {
      this.#ws?.send(data);
      log.onSend?.(data);
    }
    close(code?: number, reason?: string): void {
      if (this.#ws) this.#ws.close(code, reason); else this.readyState = 3;
    }
  } as unknown as typeof WebSocket;
}
