// The documented example: a chat room whose listeners cost nothing while the room is quiet.
// The Worker holds each listener's event stream, and the Room holds one hibernating WebSocket
// per listener. website/docs/sse-bridge/index.md shows this file with @check-example.
import { DurableObject } from 'cloudflare:workers';
import { sseFromSocket } from '@lumenize/sse-bridge';

export class Room extends DurableObject<Env> {
  // The Worker asks for a socket, and the object accepts it with the hibernation API.
  override fetch(): Response {
    const { 0: toWorker, 1: mine } = new WebSocketPair();
    this.ctx.acceptWebSocket(mine);
    return new Response(null, { status: 101, webSocket: toWorker });
  }

  // Wakes the object, writes to every listener, and lets it sleep again.
  say(text: string): number {
    const listeners = this.ctx.getWebSockets();
    for (const listener of listeners) listener.send(text);
    return listeners.length;
  }

  // Ends every listener's stream. Each gets the Worker's closing data first.
  close(): void {
    for (const listener of this.ctx.getWebSockets()) listener.close(1000, 'room closed');
  }

  // A listener went away: the Worker closed its socket.
  override webSocketClose(socket: WebSocket): void {
    socket.close();
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // One Room for each path: /lobby, /kitchen.
    const room = env.ROOM.get(env.ROOM.idFromName(new URL(request.url).pathname));
    if (request.method === 'POST') return Response.json({ listeners: await room.say(await request.text()) });
    if (request.method === 'DELETE') {
      await room.close();
      return new Response(null, { status: 204 });
    }

    const answer = await room.fetch(new Request(request.url, { headers: { Upgrade: 'websocket' } }));
    if (!answer.webSocket) return answer;
    return sseFromSocket(answer.webSocket, {
      opening: ['{"type":"hello"}'],
      heartbeat: { ms: 30_000, data: '{"type":"heartbeat"}' },
      closing: '{"type":"bye"}',
    });
  },
} satisfies ExportedHandler<Env>;
