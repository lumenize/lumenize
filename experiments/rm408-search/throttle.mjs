/**
 * A TCP proxy that counts the bytes that cross it and holds each direction to a rate, all
 * connections together. Forked, so its timers share no thread with what is being measured.
 *
 *   const proxy = await startProxy({ target: 8787, mbits: 20 });   // mbits 0: count, do not hold
 *
 * `noDeflate` renames the header a browser offers WebSocket compression in, so the server sends each
 * frame as it is, which is the most the wire could carry.
 */
import net from 'node:net';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

if (process.argv[2] === 'child') {
  const { target, mbits, noDeflate } = JSON.parse(process.argv[3]);
  const count = { down: 0, up: 0 };
  const lanes = { down: [], up: [] };
  const TICK_MS = 2;
  /** Send what a lane may send now. A lane idle for a while earns no more than one 10 ms burst. */
  const lane = (name) => {
    let allowed = 0, last = performance.now();
    return () => {
      const now = performance.now();
      allowed = Math.min(allowed + (now - last) * mbits * 125, Math.max(10, now - last) * mbits * 125);
      last = now;
      while (allowed > 0 && lanes[name].length) {
        const one = lanes[name].shift();
        if (one.to.destroyed) { one.from.resume(); continue; }
        const part = one.chunk.subarray(0, Math.ceil(allowed));
        one.to.write(part);
        count[name] += part.length;
        allowed -= part.length;
        if (part.length < one.chunk.length) lanes[name].unshift({ ...one, chunk: one.chunk.subarray(part.length) });
        else if (one.end) one.to.end(); else one.from.resume();
      }
    };
  };
  if (mbits) setInterval(() => { down(); up(); }, TICK_MS);
  const down = lane('down'), up = lane('up');
  const pipe = (from, to, name) => {
    from.on('data', (chunk) => {
      if (noDeflate && name === 'up' && chunk.subarray(0, 4).toString() === 'GET ') chunk = Buffer.from(chunk.toString('latin1').replace(/Sec-WebSocket-Extensions/i, 'X-No-WebSocket-Extension'), 'latin1');
      if (!mbits) { count[name] += chunk.length; if (!to.write(chunk)) { from.pause(); to.once('drain', () => from.resume()); } return; }
      from.pause();
      lanes[name].push({ from, to, chunk });
    });
    from.on('end', () => to.end());
    from.on('error', () => to.destroy());
    from.on('close', () => { if (!mbits) to.end(); });
  };
  const server = net.createServer({ noDelay: true }, (client) => {
    const upstream = net.connect({ port: target, host: '127.0.0.1', noDelay: true });
    pipe(client, upstream, 'up');
    pipe(upstream, client, 'down');
  });
  server.listen(0, '127.0.0.1', () => process.send({ port: server.address().port }));
  process.on('message', () => process.send({ count: { ...count } }));
  process.on('disconnect', () => process.exit(0));
}

export async function startProxy({ target, mbits, noDeflate = false }) {
  const child = fork(fileURLToPath(import.meta.url), ['child', JSON.stringify({ target, mbits, noDeflate })], { execArgv: [] });
  const next = (key) => new Promise((r) => { const on = (m) => { if (key in m) { child.off('message', on); r(m[key]); } }; child.on('message', on); });
  const port = await next('port');
  return { port, bytes: () => { const answer = next('count'); child.send('count'); return answer; }, stop: () => child.disconnect() };
}
