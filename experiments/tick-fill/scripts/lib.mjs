/** Shared by the driver scripts: the deployed URL, the key, the objects, the ticks, and `call`. Deployed only. */
import { BASE_MS, RESOURCES } from '../src/fixture.js';

export const URL_ = process.env.FILL_URL ?? 'https://experiment-tick-fill.transformation.workers.dev';
const KEY = process.env.FILL_KEY;
if (!KEY) throw new Error('FILL_KEY is not set');

/** One object per history depth: about `depth` versions of each of the 4,000 resources. */
export const OBJECTS = { d10: 10, d100: 100 };
export const writesOf = (object) => RESOURCES * OBJECTS[object];

/** `n` ticks spread evenly from just after the last create to the last write, oldest first. */
export function ticksOf(object, n) {
  const start = BASE_MS + RESOURCES;
  const end = BASE_MS + writesOf(object);
  return Array.from({ length: n }, (_, k) => new Date(Math.floor(start + ((k + 1) * (end - start)) / n)).toISOString());
}

let seq = Date.now() * 1000;
export async function call(instance, op, tries = 5) {
  const s = ++seq;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${URL_}/run/${instance}`, {
        method: 'POST', headers: { 'x-key': KEY, 'content-type': 'application/json' }, body: JSON.stringify({ seq: s, op }),
      });
      const body = await res.text();
      if (!res.ok) throw new Error(`${res.status} ${body.slice(0, 300)}`);
      return { seq: s, attempts: attempt, ...JSON.parse(body) };
    } catch (e) {
      // workers.dev resets a connection from this machine a few times an hour.
      if (attempt >= tries || /^4\d\d /.test(e.message)) throw e;
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
}
