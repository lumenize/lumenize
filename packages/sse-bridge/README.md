# @lumenize/sse-bridge

De✨light✨ful server-sent events from a Durable Object that sleeps between them.

For complete documentation, visit **[https://lumenize.com/docs/sse-bridge](https://lumenize.com/docs/sse-bridge)**

## Features

- **The object sleeps while streams are open**: a Worker holds each client's stream and writes the heartbeats, and the Durable Object holds a hibernating WebSocket
- **Plain SSE for the client**: no WebSocket in the browser
- **A stream that opens itself again**: the client half backs off, spreads reconnects out, and notices a connection that died silently
- **Zero dependencies**
- **Protocol-agnostic**: it carries strings

## Installation

```bash
npm install @lumenize/sse-bridge
```
