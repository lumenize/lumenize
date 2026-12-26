#!/usr/bin/env node
/** Builds each object's table and indexes, then its writes in order. A rerun resumes: FILL_KEY=<key> node scripts/seed.mjs */
import { call, OBJECTS, writesOf } from './lib.mjs';

for (const object of Object.keys(OBJECTS)) {
  await call(object, { kind: 'ddl' });
  let { seeded } = await call(object, { kind: 'info' });
  const total = writesOf(object);
  while (seeded < total) {
    const out = await call(object, { kind: 'seed', from: seeded, count: Math.min(5000, total - seeded) });
    seeded = out.seeded;
  }
  const info = await call(object, { kind: 'info' });
  console.log(`${object}: ${info.seeded} writes, ${info.rows} rows, ${(info.databaseSize / 1e6).toFixed(1)} MB`);
}
