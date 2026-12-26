/**
 * A file's bytes, stored and served by the Worker for a file ticket. A page asks its mesh node for a
 * ticket over the mesh, and the node signs one only after its orgTree check (`Resources.requests.files`).
 * The Worker checks the ticket's signature and its claims against the request, and moves the bytes
 * between the page and R2. It wakes no mesh node.
 *
 * The key is `files/{scope}/{id}`, built here from the scope the host spells and the id in the path,
 * so a request names only an id. A host's scope is the one a page there acts at: a scope's own, or a
 * persona host's `.dev` Star. Bytes are written once: a second `PUT` for an id is refused, since an
 * earlier version of the resource holding the file names the same id, and a browser that cached the
 * bytes would go on showing them.
 *
 * Every answer to a `GET` is `application/octet-stream` with `nosniff` and a `sandbox` policy, so an
 * uploaded HTML or SVG file opened at its address runs no script on the host. The file's type lives
 * in the `_File` value, and the page's client sets it on the blob it makes.
 *
 * No log line carries the `Authorization` header, the ticket or the request's URL.
 */
import { debug } from '@lumenize/debug';
import { deploymentOrigin, parseHost } from '@lumenize/mesh/client';
import { FILE_TICKET_SCHEME, isFileId, verifyFileTicket, type FileTicketClaims, type FileTicketOp } from '@lumenize/resources';

/** The headers every served file carries. */
const SERVED_HEADERS = {
  'Content-Type': 'application/octet-stream',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': 'sandbox',
  'Cache-Control': 'private, max-age=31536000, immutable',
} as const;

function refuse(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

/** The scope a page on this host acts at, or `undefined` on a host that has none: the apex, the platform host. */
function hostScope(request: Request, env: Env): string | undefined {
  const target = parseHost(new URL(request.url).host, deploymentOrigin(env));
  return target?.kind === 'scope' || target?.kind === 'persona' ? target.scope : undefined;
}

/**
 * The ticket's claims when it was signed for this host's scope, this id and this op, or the refusal
 * to answer. The key is built from the host's scope, never the ticket's, so a ticket that names
 * another scope reads no other scope's key even before the comparison.
 */
async function checkTicket(
  request: Request, env: Env, id: string, op: FileTicketOp,
): Promise<{ claims: FileTicketClaims; key: string } | Response> {
  const scope = hostScope(request, env);
  if (!scope || !isFileId(id)) return new Response('Not Found', { status: 404 });
  const auth = request.headers.get('Authorization') ?? '';
  const prefix = `${FILE_TICKET_SCHEME} `;
  const claims = auth.startsWith(prefix) ? await verifyFileTicket(auth.slice(prefix.length), env) : null;
  if (!claims) return refuse(401, 'invalid_ticket');
  if (claims.scope !== scope || claims.id !== id || claims.op !== op) return refuse(403, 'wrong_ticket');
  return { claims, key: `${scopeFilesPrefix(scope)}${id}` };
}

/**
 * `PUT /files/{id}`: stores the body once, at the size its ticket names. Answers `201`, or `409`
 * with the stored size when the id already holds bytes, so a retry whose first `PUT` stored them
 * can tell its own bytes from someone else's.
 */
export async function storeFile(request: Request, env: Env, id: string): Promise<Response> {
  const log = debug('nebula.files.store');
  const checked = await checkTicket(request, env, id, 'store');
  if (checked instanceof Response) return checked;
  const { claims, key } = checked;
  // The runtime holds an incoming body to its `Content-Length`, so the header is the body's length.
  const length = request.headers.get('Content-Length');
  if (length === null) return refuse(411, 'length_required');
  if (Number(length) !== claims.size) return refuse(400, 'size_mismatch');
  const stored = await env.BLOBS.put(key, request.body, {
    onlyIf: new Headers({ 'If-None-Match': '*' }),
  });
  if (stored === null) {
    const existing = await env.BLOBS.head(key);
    log.warn('refused a second store', { scope: claims.scope, id });
    return Response.json({ error: 'already_stored', size: existing?.size }, { status: 409 });
  }
  log.info('stored', { scope: claims.scope, id, size: stored.size });
  return new Response(null, { status: 201 });
}

/** `GET /files/{id}`: the stored bytes, under the headers that keep them from running as a page. */
export async function serveFile(request: Request, env: Env, id: string): Promise<Response> {
  const checked = await checkTicket(request, env, id, 'read');
  if (checked instanceof Response) return checked;
  const object = await env.BLOBS.get(checked.key);
  if (!object) return new Response('Not Found', { status: 404 });
  return new Response(object.body, { headers: SERVED_HEADERS });
}

/**
 * The R2 prefix of every file stored under `scope`, `files/acme.crm.s1/`. It keeps its trailing
 * slash, since scope names extend one another: a listing of `files/acme.crm.s1/` leaves
 * `files/acme.crm.s10/` alone.
 */
function scopeFilesPrefix(scope: string): string {
  return `files/${scope}/`;
}

/**
 * The bytes of the file `id` stored under `scope`, for the mesh node of that scope alone, which
 * names itself: a Galaxy reads a file a post in its chat holds, to hand it to its model. Throws when
 * no such file is stored. `first` reads no more than that many of them.
 */
export async function readScopeFile(bucket: R2Bucket, scope: string, id: string, first?: number): Promise<Uint8Array> {
  const object = await bucket.get(`${scopeFilesPrefix(scope)}${id}`, first === undefined ? undefined : { range: { offset: 0, length: first } });
  if (!object) throw new Error(`no stored file ${id}`);
  return new Uint8Array(await object.arrayBuffer());
}

/**
 * Remove every file stored under `scope`, for its mesh node's teardown, by its
 * {@link scopeFilesPrefix}. The listing's cursor is followed to its end, as R2 lists 1000 keys at a time. A failure is
 * logged and swallowed, so it never stops the wipe: bytes it leaves are unheld bytes, which cost
 * cents and which no ticket reaches once the scope is gone.
 */
export async function removeScopeFiles(bucket: R2Bucket, scope: string): Promise<void> {
  const log = debug('nebula.files.teardown');
  const prefix = scopeFilesPrefix(scope);
  let removed = 0;
  try {
    let cursor: string | undefined;
    do {
      const listed = await bucket.list({ prefix, cursor });
      if (listed.objects.length > 0) await bucket.delete(listed.objects.map((o) => o.key));
      removed += listed.objects.length;
      cursor = listed.truncated ? listed.cursor : undefined;
    } while (cursor);
    log.info('removed a scope\'s files', { scope, removed });
  } catch (error) {
    log.error('removing a scope\'s files failed', { scope, removed, error });
  }
}
