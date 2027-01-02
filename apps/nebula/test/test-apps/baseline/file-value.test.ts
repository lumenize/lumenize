/**
 * A resource holds `_File` values whole. `_File` is a platform `type` alias,
 * and the extractor reads a field typed as an alias as a value, never as a reference by id, so an
 * `Entry` whose `photos` is `_File[]` stores each file's fields, `display` included.
 *
 * Why this lane and no `/live` scenario: the claim is about how the ontology compile classifies a
 * field, which no login or page state touches. `file-roundtrip` drives the same value through a
 * real store with real logins.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { ROOT_NODE_ID } from '@lumenize/resources';
import { adminClientAt } from '../../test-helpers';
import { NebulaClientTest } from './index';

const ONTOLOGY_VERSION = 'v1';
const TYPES = `interface Entry {
  text: string;
  photos: _File[];
}`;

const photo = {
  id: crypto.randomUUID(), name: 'cobbler.jpg', type: 'image/jpeg', size: 4812207,
  display: { id: crypto.randomUUID(), type: 'image/jpeg', size: 412300 },
};
const note = { id: crypto.randomUUID(), name: 'notes.md', type: 'text/markdown', size: 812 };

async function setup() {
  const star = `acme-${crypto.randomUUID().slice(0, 8)}.app.tenant-a`;
  const a = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
  a.client.callStarInstallOntology(star, { version: ONTOLOGY_VERSION, types: TYPES });
  await vi.waitFor(() => { expect(a.client.callCompleted).toBe(true); });
  return a.client;
}

describe('a resource holds _File values whole', () => {
  // Mutation: declare `_File` as an `interface` in platform-types.ts, and `photos` becomes a
  // reference by id, so the create is refused for embedding an object where an id belongs.
  it('commits two files in a _File[] field and reads both back whole, display included', async () => {
    const client = await setup();
    const id = crypto.randomUUID();
    const outcome = await client.resources.transaction({
      [id]: { op: 'create', typeName: 'Entry', nodeId: ROOT_NODE_ID, value: { text: 'pie day', photos: [photo, note] } },
    });
    expect(outcome.kind).toBe('committed');
    const snap = await client.resources.read('Entry', id);
    expect((snap!.value as { photos: unknown[] }).photos).toEqual([photo, note]);
    client[Symbol.dispose]();
  });

  // Mutation: make `id` optional in the `_File` declaration → the create commits.
  it('refuses a file with no id', async () => {
    const client = await setup();
    const { id: _dropped, ...noId } = note;
    await expect(client.resources.transaction({
      [crypto.randomUUID()]: { op: 'create', typeName: 'Entry', nodeId: ROOT_NODE_ID, value: { text: 'x', photos: [noId] } },
    })).rejects.toMatchObject({ name: 'TransactionRefusedError' });
    client[Symbol.dispose]();
  });
});
