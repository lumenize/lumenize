/**
 * Does a 20 Mbit/s limit act on a WebSocket? Chromium's own network emulation, and the proxy in
 * `throttle.mjs`, are each asked for a payload of known size over a WebSocket and over `fetch`.
 * 5,000,000 bytes at 20 Mbit/s take 2.00 s.
 *
 *   node experiments/rm408-search/prove-throttle.mjs
 */
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright';
import { WebSocketServer } from 'ws';
import { startProxy } from './throttle.mjs';
import { CHROMIUM } from './chromium.mjs';

const SIZE = 5_000_000;
const noise = randomBytes(SIZE);
// Text that deflates about 3 times, so the wire's bytes and the message's differ.
const text = Array.from({ length: SIZE / 10 }, () => 'the peach pie and jam of it all '.split(' ')[Math.floor(Math.random() * 8)].padEnd(9).slice(0, 9) + String.fromCharCode(97 + Math.random() * 26)).join('');
const http = createServer((req, res) => {
  if (req.url === '/noise') { res.setHeader('cache-control', 'no-store'); return res.end(noise); }
  res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>throttle</title>');
});
const wss = new WebSocketServer({ server: http, perMessageDeflate: { threshold: 1024 } });
wss.on('connection', (ws) => ws.on('message', (m) => (String(m) === 'noise' ? ws.send(noise, { compress: false }) : ws.send(text, { compress: true }))));
await new Promise((r) => http.listen(0, '127.0.0.1', r));
const target = http.address().port;

const cases = [['no limit', { mbits: 0 }], ["Chromium's emulation at 20 Mbit/s", { mbits: 0, cdp: true }], ['the proxy at 20 Mbit/s', { mbits: 20 }]];
const rows = await Promise.all(cases.map(async ([name, { mbits, cdp }]) => {
  const proxy = await startProxy({ target, mbits });
  const browser = await chromium.launch({ executablePath: CHROMIUM });
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${proxy.port}/`);
  if (cdp) {
    const session = await page.context().newCDPSession(page);
    await session.send('Network.enable');
    await session.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: 20e6 / 8, uploadThroughput: 20e6 / 8 });
  }
  const measured = {};
  for (const what of ['fetch', 'noise', 'text']) {
    const before = await proxy.bytes();
    const { ms, size } = await page.evaluate(async (what) => {
      if (what === 'fetch') { const t = performance.now(); const b = await (await fetch('/noise')).arrayBuffer(); return { ms: performance.now() - t, size: b.byteLength }; }
      const ws = new WebSocket(`ws://${location.host}/`); ws.binaryType = 'arraybuffer';
      await new Promise((r) => { ws.onopen = r; });
      const t = performance.now(); ws.send(what);
      const { data } = await new Promise((r) => { ws.onmessage = r; });
      return { ms: performance.now() - t, size: data.byteLength ?? data.length };
    }, what);
    const wire = (await proxy.bytes()).down - before.down;
    measured[what === 'fetch' ? 'fetch, random bytes' : what === 'noise' ? 'WebSocket, random bytes' : 'WebSocket, deflated text'] = { seconds: +(ms / 1000).toFixed(2), size, wire, wireMbits: +(wire * 8 / 1e3 / ms).toFixed(1) };
  }
  await browser.close(); proxy.stop();
  return [name, measured];
}));
console.log(JSON.stringify(Object.fromEntries(rows), null, 1));
http.close(); process.exit(0);
