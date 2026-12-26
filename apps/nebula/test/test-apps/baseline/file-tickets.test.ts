/**
 * File tickets: a Star signs one through `resources.files.tickets`, and no other kind of token
 * passes for one, nor one for an access token.
 *
 * Why this lane: the criteria are a refusal table over two pure functions and one request, and
 * several need a token no real path makes: an access token carrying a ticket's claims, a ticket
 * from another deployment, a ticket past its `exp` (ADR-009's rung 4, signed with the real key).
 * `file-roundtrip` drives the same request with real logins and a real upload.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { parseJwtUnsafe } from '@lumenize/crypto';
import { signDeploymentJwt } from '@lumenize/mesh';
import { verifyAccessToken } from '@lumenize/mesh/auth';
import type { Star } from '@lumenize/nebula';
import {
  ROOT_NODE_ID, MAX_FILE_BYTES, FILE_TICKET_TTL_SECONDS, signFileTicket, verifyFileTicket,
} from '@lumenize/resources';
import type { FileReadRequest, FileTicketAnswer, FileTicketClaims, FileTicketsAnswer, FileTicketsRequest } from '@lumenize/resources';
import { adminClientAt, createSubject, createInvitedClient } from '../../test-helpers';
import { NebulaClientTest } from './index';

const uuid = () => crypto.randomUUID();
const TYPES = `interface Entry {
  text: string;
  photos: _File[];
  tag?: { id: string; label: string };
  note?: string;
}`;
const fileOf = (id = uuid(), display?: string) => ({
  id, name: 'cobbler.jpg', type: 'image/jpeg', size: 4812207,
  ...(display ? { display: { id: display, type: 'image/jpeg', size: 412300 } } : {}),
});

afterEach(() => { vi.useRealTimers(); });

async function setup() {
  const star = `files-${uuid().slice(0, 8)}.app.tenant-a`;
  const { client: admin, accessToken } = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
  admin.callStarInstallOntology(star, { version: 'v1', types: TYPES });
  await vi.waitFor(() => { expect(admin.callCompleted).toBe(true); });
  const tickets = (client: NebulaClientTest, request: FileTicketsRequest, version = 'v1') =>
    client.lmz.callAsync('STAR', star, client.ctn<Star>().resources.files.tickets(version, request)) as Promise<FileTicketsAnswer>;
  const write = async (id: string, value: unknown, since?: string) => {
    const outcome = await admin.resources.transaction({
      [id]: since
        ? { op: 'update', typeName: 'Entry', ifUnchangedSince: since, value }
        : { op: 'create', typeName: 'Entry', nodeId: ROOT_NODE_ID, value },
    });
    expect(outcome.kind).toBe('committed');
    return (await admin.resources.read('Entry', id))!.meta.validFrom;
  };
  return { star, admin, accessToken, tickets, write };
}

const claimsOf = (answer: FileTicketAnswer, label = JSON.stringify(answer)) => {
  expect(answer, label).toHaveProperty('ticket');
  return parseJwtUnsafe((answer as { ticket: string }).ticket)!.payload as unknown as FileTicketClaims;
};
const errorOf = (answer: FileTicketAnswer, label?: string) => {
  expect(answer, label).not.toHaveProperty('ticket');
  return (answer as { error: Error }).error;
};

describe('a Star signs a read ticket', () => {
  // Mutation: drop the `read` check in `#filesAt` → the member without `read` gets a ticket.
  it('for a member with read at the resource\'s node, and refuses one without it with a typed Error', async () => {
    const { star, admin, accessToken, tickets, write } = await setup();
    const entry = uuid();
    const photo = fileOf();
    const validFrom = await write(entry, { text: 'pie', photos: [photo] });

    const answer = (await tickets(admin, { reads: [{ resourceId: entry, validFrom, fileId: photo.id }] })).reads[0]!;
    expect(claimsOf(answer)).toMatchObject({ typ: 'file-ticket', scope: star, id: photo.id, op: 'read' });
    expect(await verifyFileTicket((answer as { ticket: string }).ticket, env)).toMatchObject({ id: photo.id, scope: star });

    await createSubject(new Browser(), star, accessToken, 'reader@example.com');
    const { client: member, payload } = await createInvitedClient(NebulaClientTest, new Browser(), star, star, 'reader@example.com');
    const denied = errorOf((await tickets(member, { reads: [{ resourceId: entry, validFrom, fileId: photo.id }] })).reads[0]!);
    expect(denied.name).toBe('PermissionDeniedError');

    await admin.lmz.callAsync('STAR', star, admin.ctn<Star>().resources.orgTree('v1').setPermission(ROOT_NODE_ID, payload.sub, 'read'));
    claimsOf((await tickets(member, { reads: [{ resourceId: entry, validFrom, fileId: photo.id }] })).reads[0]!);
    member[Symbol.dispose](); admin[Symbol.dispose]();
  });

  // Mutation: answer every id as held → the unheld id gets one.
  // Mutation: read the latest version, not the one named → the past version's file gets none.
  // Mutation: read every version, not the one named → the latest gets the removed file.
  // Mutation: drop the check that `validFrom` is a string → the read naming none is not refused so.
  it('only for a file the named version holds, a past version included', async () => {
    const { admin, tickets, write } = await setup();
    const entry = uuid();
    const kept = fileOf();
    const removed = fileOf();
    const first = await write(entry, { text: 'two', photos: [kept, removed] });
    const second = await write(entry, { text: 'one', photos: [kept] }, first);

    const { reads } = await tickets(admin, { reads: [
      { resourceId: entry, validFrom: second, fileId: uuid() },
      { resourceId: entry, validFrom: first, fileId: removed.id },
      { resourceId: entry, validFrom: second, fileId: removed.id },
      { resourceId: entry, validFrom: '2020-01-01T00:00:00.000Z', fileId: kept.id },
      { resourceId: entry, fileId: kept.id } as unknown as FileReadRequest,
    ] });
    expect(errorOf(reads[0]!, 'the id no version holds').message, 'the id no version holds').toMatch(/holds no file/);
    expect(claimsOf(reads[1]!, 'the past version\'s file').id, 'the past version\'s file').toBe(removed.id);
    expect(errorOf(reads[2]!, 'the latest, which removed it').message, 'the latest, which removed it').toMatch(/holds no file/);
    expect(errorOf(reads[3]!, 'a moment that is no version').message, 'a moment that is no version').toMatch(/has no version at/);
    expect(errorOf(reads[4]!, 'a read naming no version').message, 'a read naming no version').toMatch(/the validFrom of the version shown/);
    admin[Symbol.dispose]();
  });

  // Mutation: look for the id alone in `#readableFile`, and not the display copy's → the display id gets none.
  // Mutation: count any field, not only those declared `_File` → the tag's id gets one. An id in a
  // string field is never found, since a scan reads an `id` only on an object.
  it('for a display copy\'s id, and never for an id another field holds', async () => {
    const { admin, tickets, write } = await setup();
    const entry = uuid();
    const display = uuid();
    const inTag = uuid();
    const inNote = uuid();
    const validFrom = await write(entry, { text: 'shown', photos: [fileOf(uuid(), display)], tag: { id: inTag, label: 'dessert' }, note: inNote });

    const { reads } = await tickets(admin, { reads: [
      { resourceId: entry, validFrom, fileId: display },
      { resourceId: entry, validFrom, fileId: inTag },
      { resourceId: entry, validFrom, fileId: inNote },
    ] });
    expect(claimsOf(reads[0]!).id).toBe(display);
    expect(errorOf(reads[1]!).name).toBe('InvalidArgumentError');
    expect(errorOf(reads[2]!).name).toBe('InvalidArgumentError');
    admin[Symbol.dispose]();
  });

  // Mutation: drop the `#gateClientOp` call in `#fileTickets` → a ticket comes back.
  it('to no page on a stale ontology version, which gets the stale-version answer', async () => {
    const { admin, tickets, write } = await setup();
    const entry = uuid();
    const photo = fileOf();
    const validFrom = await write(entry, { text: 'pie', photos: [photo] });
    await expect(tickets(admin, { reads: [{ resourceId: entry, validFrom, fileId: photo.id }] }, 'v-old'))
      .rejects.toMatchObject({ name: 'OntologyStaleError' });
    admin[Symbol.dispose]();
  });
});

describe('a Star signs a store ticket', () => {
  // Mutation: drop `isFileId` in `#mayStoreFile` → the bad id gets one. Drop the size limit → the
  // large file gets one. Drop the `write` check → the member gets one.
  it('for a new v4 id at a node the caller may write at, up to the size limit', async () => {
    const { star, admin, accessToken, tickets } = await setup();
    const id = uuid();
    const { stores } = await tickets(admin, { stores: [
      { nodeId: ROOT_NODE_ID, fileId: id, size: 1234 },
      { nodeId: ROOT_NODE_ID, fileId: 'not-a-uuid', size: 1234 },
      { nodeId: ROOT_NODE_ID, fileId: uuid(), size: MAX_FILE_BYTES + 1 },
    ] });
    expect(claimsOf(stores[0]!)).toMatchObject({ scope: star, id, op: 'store', size: 1234 });
    expect(errorOf(stores[1]!).name).toBe('InvalidArgumentError');
    expect(errorOf(stores[2]!).message).toMatch(/at most/);

    await createSubject(new Browser(), star, accessToken, 'looker@example.com');
    const { client: member, payload } = await createInvitedClient(NebulaClientTest, new Browser(), star, star, 'looker@example.com');
    await admin.lmz.callAsync('STAR', star, admin.ctn<Star>().resources.orgTree('v1').setPermission(ROOT_NODE_ID, payload.sub, 'read'));
    const refused = errorOf((await tickets(member, { stores: [{ nodeId: ROOT_NODE_ID, fileId: uuid(), size: 10 }] })).stores[0]!);
    expect(refused.name).toBe('PermissionDeniedError');
    member[Symbol.dispose](); admin[Symbol.dispose]();
  });
});

describe('a ticket and an access token never pass for each other', () => {
  const iss = 'http://platform.lumenize.localhost';
  const now = () => Math.floor(Date.now() / 1000);

  // Mutation: accept any `typ` when `verifyDeploymentJwt` is asked for none → the ticket verifies.
  it('verifyAccessToken refuses a ticket that also carries a valid aud, sub and authScope', async () => {
    const scope = 'acme.crm.tenant1';
    const ticket = await signDeploymentJwt(env, {
      typ: 'file-ticket', iss, scope, id: uuid(), op: 'read', iat: now(), exp: now() + 300,
      aud: scope, sub: uuid(), access: { authScope: scope },
    } as never);
    // The same claims with no `typ` are a valid access token, so the refusal is the `typ`'s.
    const { typ: _typ, ...accessClaims } = parseJwtUnsafe(ticket)!.payload as unknown as Record<string, unknown>;
    expect(await verifyAccessToken(await signDeploymentJwt(env, accessClaims as never), env)).not.toBeNull();
    expect(await verifyAccessToken(ticket, env)).toBeNull();
  });

  // Mutation: accept any `typ` when `verifyDeploymentJwt` is asked for one → the access token verifies.
  it('the ticket check refuses an access token that also carries a scope, id and op', async () => {
    const claims = { iss, scope: 'acme.crm.tenant1', id: uuid(), op: 'read', iat: now(), exp: now() + 300 };
    expect(await verifyFileTicket(await signDeploymentJwt(env, { typ: 'file-ticket', ...claims } as never), env)).not.toBeNull();
    expect(await verifyFileTicket(await signDeploymentJwt(env, { ...claims, sub: uuid(), aud: claims.scope, access: { authScope: claims.scope } } as never), env)).toBeNull();
  });

  // Mutation: drop the `iss` comparison from `verifyFileTicket` → the other deployment's verifies.
  it('the ticket check refuses another deployment\'s ticket', async () => {
    const claims = { typ: 'file-ticket', scope: 'acme.crm.tenant1', id: uuid(), op: 'read', iat: now(), exp: now() + 300 };
    expect(await verifyFileTicket(await signDeploymentJwt(env, { ...claims, iss } as never), env)).not.toBeNull();
    expect(await verifyFileTicket(await signDeploymentJwt(env, { ...claims, iss: 'https://platform.lumenize.dev' } as never), env)).toBeNull();
  });

  // Mutation (of the test): delete the `setSystemTime` → the ticket still verifies, and it reds.
  it('the ticket check refuses a ticket past its exp', async () => {
    const ticket = await signFileTicket(env, { scope: 'acme.crm.tenant1', id: uuid(), op: 'read' });
    expect(await verifyFileTicket(ticket, env)).not.toBeNull();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(Date.now() + (FILE_TICKET_TTL_SECONDS + 5) * 1000);
    expect(await verifyFileTicket(ticket, env)).toBeNull();
  });
});
