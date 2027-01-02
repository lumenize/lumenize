/**
 * The Worker stores and serves a file's bytes for a ticket (`src/files.ts`), through the real
 * route table, with tickets a real Star and a real Galaxy signed.
 *
 * Why this lane: the criteria are a refusal table over one route, and several of its rows need a
 * request no page sends, such as a ticket for the other op or a body of the wrong length. The
 * `/live` scenario `file-roundtrip` stores and reads a real picture through a real upload.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import { hostOrigin } from '@lumenize/mesh/client';
import type { Galaxy, Star } from '@lumenize/nebula';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula';
import { fileTicketAuthorization, ROOT_NODE_ID } from '@lumenize/resources';
import type { FileTicketAnswer, FileTicketsAnswer, FileTicketsRequest } from '@lumenize/resources';
import { DEPLOYMENT, ORIGIN, pageOf, uniqueGalaxyScope, universeAdminClient } from '../../test-helpers';
import { NebulaClientTest } from './index';

const uuid = () => crypto.randomUUID();
const TYPES = 'interface Entry { text: string; photos: _File[]; }';
const ticketOf = (answer: FileTicketAnswer) => {
  expect(answer, JSON.stringify(answer)).toHaveProperty('ticket');
  return (answer as { ticket: string }).ticket;
};
const auth = (ticket: string) => ({ Authorization: fileTicketAuthorization(ticket) });

/** A Galaxy, its `.dev` Star with an ontology holding a `_File[]` field, and an admin of each. */
async function setup() {
  const { galaxy, dev } = uniqueGalaxyScope();
  const { client: devAdmin } = await universeAdminClient(NebulaClientTest, new Browser(), galaxy, dev, 'files-admin@example.com');
  devAdmin.callStarInstallOntology(dev, { version: 'v1', types: TYPES });
  await vi.waitFor(() => { expect(devAdmin.callCompleted).toBe(true); });
  const { client: galaxyAdmin } = await universeAdminClient(
    NebulaClientTest, new Browser(), galaxy, galaxy, 'files-admin@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION,
  );
  const starTickets = (request: FileTicketsRequest) =>
    devAdmin.lmz.callAsync('STAR', dev, devAdmin.ctn<Star>().resources.files.tickets('v1', request)) as Promise<FileTicketsAnswer>;
  const galaxyTickets = (request: FileTicketsRequest) =>
    galaxyAdmin.lmz.callAsync('GALAXY', galaxy, galaxyAdmin.ctn<Galaxy>().resources.files.tickets(CHAT_MESSAGE_ONTOLOGY_VERSION, request)) as Promise<FileTicketsAnswer>;
  const storeTicket = async (id: string, size: number) =>
    ticketOf((await starTickets({ stores: [{ nodeId: ROOT_NODE_ID, fileId: id, size }] })).stores[0]!);
  /** Writes an `Entry` holding the file `id`, and answers a read ticket for it. */
  const holdOnly = async (id: string, size: number) => {
    const entry = uuid();
    const outcome = await devAdmin.resources.transaction({ [entry]: { op: 'create', typeName: 'Entry', nodeId: ROOT_NODE_ID, value: {
      text: 'held', photos: [{ id, name: 'page.html', type: 'text/html', size }],
    } } });
    expect(outcome.kind).toBe('committed');
    const validFrom = (await devAdmin.resources.read('Entry', entry))!.meta.validFrom;
    return { id, read: ticketOf((await starTickets({ reads: [{ resourceId: entry, validFrom, fileId: id }] })).reads[0]!) };
  };
  /** Stores `bytes` on the `.dev` Star's host as a file an `Entry` holds, and answers a read ticket for it. */
  const storeHeld = async (bytes: Uint8Array) => {
    const id = uuid();
    expect((await put(pageOf(dev), id, await storeTicket(id, bytes.byteLength), bytes)).status).toBe(201);
    return holdOnly(id, bytes.byteLength);
  };
  const dispose = () => { devAdmin[Symbol.dispose](); galaxyAdmin[Symbol.dispose](); };
  return { galaxy, dev, starTickets, galaxyTickets, storeTicket, holdOnly, storeHeld, dispose };
}

const put = (host: string, id: string, ticket: string | undefined, body: Uint8Array, contentType = 'text/html') =>
  new Browser().fetch(`${host}/files/${id}`, {
    method: 'PUT', body: body as BodyInit, headers: { 'Content-Type': contentType, ...(ticket ? auth(ticket) : {}) },
  });
const get = (host: string, id: string, ticket?: string) =>
  new Browser().fetch(`${host}/files/${id}`, { headers: ticket ? auth(ticket) : {} });
const bytesOf = (text: string) => new TextEncoder().encode(text);
/** A persona's page in the `.dev` Star `dev`, whose scope is that Star's. */
const personaPageOf = (dev: string) => hostOrigin({ kind: 'persona', persona: 'manny', scope: dev }, DEPLOYMENT);

describe('the Worker stores a file once and serves it as inert bytes', () => {
  // Mutation: drop a header from SERVED_HEADERS → its assertion reds, each by name.
  it('a PUT then a GET answer the same bytes, as octet-stream whatever type the PUT sent', async () => {
    const { dev, storeHeld, dispose } = await setup();
    const bytes = bytesOf('<script>alert(1)</script>');
    const { id, read } = await storeHeld(bytes);
    const res = await get(pageOf(dev), id, read);
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
    expect(res.headers.get('Content-Type')).toBe('application/octet-stream');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Content-Security-Policy')).toBe('sandbox');
    expect(res.headers.get('Cache-Control')).toBe('private, max-age=31536000, immutable');
    dispose();
  });

  // The 404 comes from R2's answer, so the lane's bucket is bound: an unbound `env.BLOBS` throws.
  it('a GET for an id never stored answers 404 through the real route', async () => {
    const { dev, holdOnly, dispose } = await setup();
    const { id, read } = await holdOnly(uuid(), 12);
    expect((await get(pageOf(dev), id, read)).status).toBe(404);
    dispose();
  });

  // Mutation: drop the `If-None-Match` condition → the second PUT overwrites and answers 201.
  it('a second PUT to the same id is refused with 409 and the stored size, and the first bytes stay', async () => {
    const { dev, storeTicket, storeHeld, dispose } = await setup();
    const first = bytesOf('first bytes');
    const { id, read } = await storeHeld(first);
    const second = bytesOf('other');
    const res = await put(pageOf(dev), id, await storeTicket(id, second.byteLength), second);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'already_stored', size: first.byteLength });
    expect(new Uint8Array(await (await get(pageOf(dev), id, read)).arrayBuffer())).toEqual(first);
    dispose();
  });
});

describe('the Worker refuses a ticket for anything but this host, this id and this op', () => {
  // Mutation: drop the id comparison → the PUT to the other id answers 201. Drop the op comparison
  // → the read ticket's PUT and the store ticket's GET pass.
  it('a ticket for another id or the other op is refused, and so is a request with no ticket', async () => {
    const { dev, storeTicket, storeHeld, dispose } = await setup();
    const bytes = bytesOf('twelve bytes');
    const { id, read } = await storeHeld(bytes);
    const other = uuid();
    expect((await put(pageOf(dev), other, await storeTicket(id, bytes.byteLength), bytes)).status).toBe(403);
    expect((await put(pageOf(dev), other, read, bytes)).status).toBe(403);
    expect((await get(pageOf(dev), id, await storeTicket(id, bytes.byteLength))).status).toBe(403);
    expect((await get(pageOf(dev), id)).status).toBe(401);
    expect((await put(pageOf(dev), uuid(), undefined, bytes)).status).toBe(401);
    dispose();
  });

  // Mutation: drop the scope comparison → the Galaxy's ticket stores under the `.dev` Star's prefix
  // and both refusals answer 201.
  it('a Galaxy\'s ticket is refused on its `.dev` Star\'s host and on a persona host of that Star', async () => {
    const { galaxy, dev, galaxyTickets, dispose } = await setup();
    const bytes = bytesOf('galaxy bytes');
    const signed = async () => {
      const id = uuid();
      return { id, ticket: ticketOf((await galaxyTickets({ stores: [{ nodeId: ROOT_NODE_ID, fileId: id, size: bytes.byteLength }] })).stores[0]!) };
    };
    const onDev = await signed();
    expect((await put(pageOf(dev), onDev.id, onDev.ticket, bytes)).status).toBe(403);
    const onPersona = await signed();
    expect((await put(personaPageOf(dev), onPersona.id, onPersona.ticket, bytes)).status).toBe(403);
    // Positive control: on its own host the same kind of ticket stores.
    const onGalaxy = await signed();
    expect((await put(pageOf(galaxy), onGalaxy.id, onGalaxy.ticket, bytes)).status).toBe(201);
    dispose();
  });

  // Mutation: answer the persona host with its own label as the scope → its PUT is refused.
  it('a persona host stores and serves under its `.dev` Star\'s prefix, and the platform host answers 404', async () => {
    const { dev, storeTicket, holdOnly, dispose } = await setup();
    const bytes = bytesOf('from a persona');
    const id = uuid();
    const ticket = await storeTicket(id, bytes.byteLength);
    expect((await put(ORIGIN, id, ticket, bytes)).status).toBe(404);
    expect((await put(personaPageOf(dev), id, ticket, bytes)).status).toBe(201);
    const { read } = await holdOnly(id, bytes.byteLength);
    expect(new Uint8Array(await (await get(pageOf(dev), id, read)).arrayBuffer())).toEqual(bytes);
    expect(new Uint8Array(await (await get(personaPageOf(dev), id, read)).arrayBuffer())).toEqual(bytes);
    expect((await get(ORIGIN, id, read)).status).toBe(404);
    dispose();
  });

  // Mutation: drop the length comparison → the short body stores, and the right one then answers 409.
  it('a body shorter or longer than the ticket\'s size is refused, and nothing is stored', async () => {
    const { dev, storeTicket, dispose } = await setup();
    const id = uuid();
    const ticket = await storeTicket(id, 10);
    expect((await put(pageOf(dev), id, ticket, bytesOf('nine byte'))).status).toBe(400);
    expect((await put(pageOf(dev), id, ticket, bytesOf('eleven byte'))).status).toBe(400);
    expect((await put(pageOf(dev), id, ticket, bytesOf('ten bytes!'))).status).toBe(201);
    dispose();
  });
});
