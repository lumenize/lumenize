// SPIKE: an MCP server on the official SDK whose state is a Durable Object that sleeps while
// clients listen. The SDK serves `subscriptions/listen` in the Worker. Its change events come
// from the object over one hibernating WebSocket for each listening client.
import { DurableObject } from 'cloudflare:workers';
import { createMcpHandler, McpServer, type ServerEvent, type ServerEventBus } from '@modelcontextprotocol/server';

const COUNTER_URI = 'counter://value';

export class Counter extends DurableObject<Env> {
  // A Worker that serves a listening client asks for a socket.
  override fetch(): Response {
    const { 0: toWorker, 1: mine } = new WebSocketPair();
    this.ctx.acceptWebSocket(mine);
    return new Response(null, { status: 101, webSocket: toWorker });
  }

  value(): number {
    return this.ctx.storage.kv.get<number>('value') ?? 0;
  }

  increment(): number {
    const value = this.value() + 1;
    this.ctx.storage.kv.put('value', value);
    const event: ServerEvent = { kind: 'resource_updated', uri: COUNTER_URI };
    for (const listener of this.ctx.getWebSockets()) listener.send(JSON.stringify(event));
    return value;
  }

  listeners(): number {
    return this.ctx.getWebSockets().length;
  }

  override webSocketClose(socket: WebSocket): void {
    socket.close();
  }
}

// The SDK's seam for change events from elsewhere. Each message on the socket is one event, and
// the socket closes when the SDK's stream stops listening, which is how the object hears of it.
function busFromSocket(socket: WebSocket): ServerEventBus {
  socket.accept();
  const listeners = new Set<(event: ServerEvent) => void>();
  socket.addEventListener('message', ({ data }) => {
    for (const listener of listeners) listener(JSON.parse(data as string) as ServerEvent);
  });
  return {
    publish: () => undefined,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        socket.close(1000, 'client went away');
      };
    },
  };
}

function server(counter: DurableObjectStub<Counter>): McpServer {
  const mcp = new McpServer({ name: 'counter', version: '1.0.0' }, { capabilities: { resources: { subscribe: true } } });
  mcp.registerResource('counter', COUNTER_URI, { mimeType: 'text/plain' }, async (uri) => ({
    contents: [{ uri: uri.href, mimeType: 'text/plain', text: String(await counter.value()) }],
  }));
  mcp.registerTool('increment', { description: 'Adds one to the counter' }, async () => ({
    content: [{ type: 'text', text: String(await counter.increment()) }],
  }));
  return mcp;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const counter = env.COUNTER.get(env.COUNTER.idFromName('main'));
    if (new URL(request.url).pathname === '/listeners') return Response.json(await counter.listeners());

    let bus: ServerEventBus | undefined;
    if (request.headers.get('Mcp-Method') === 'subscriptions/listen') {
      const answer = await counter.fetch(new Request(request.url, { headers: { Upgrade: 'websocket' } }));
      if (!answer.webSocket) return answer;
      bus = busFromSocket(answer.webSocket);
    }
    return createMcpHandler(() => server(counter), { bus }).fetch(request);
  },
} satisfies ExportedHandler<Env>;
