/**
 * File tickets: the short-lived signed token a mesh node hands a page so the Worker may move one
 * file's bytes between the page and R2. A mesh node signs one after its orgTree check, and the
 * Worker checks one on `PUT` or `GET /files/{id}` and wakes no mesh node. A ticket names the scope
 * it is for, always its signer's own name, the file's id and the op, and for a store the size.
 *
 * It is signed with the deployment's key pair, as an access token is, and carries
 * `typ: 'file-ticket'`. `verifyDeploymentJwt` takes the `typ` its caller expects, so an access
 * token, which names none, and a ticket never pass for each other whatever claims either gains.
 */
import { deploymentOrigin, platformOrigin, signDeploymentJwt, verifyDeploymentJwt } from '@lumenize/mesh';
import { isV4Uuid } from './org-ops';

/** The `typ` claim every file ticket carries. */
export const FILE_TICKET_TYP = 'file-ticket';

/** The `Authorization` scheme a ticket is sent under, `Authorization: FileTicket <ticket>`, which no access token uses. */
export const FILE_TICKET_SCHEME = 'FileTicket';

/** The `Authorization` header value that sends `ticket`. */
export function fileTicketAuthorization(ticket: string): string {
  return `${FILE_TICKET_SCHEME} ${ticket}`;
}

/** How long a ticket lives, in seconds. */
export const FILE_TICKET_TTL_SECONDS = 300;

/** The largest file a mesh node signs a store for, in bytes: 25 MiB. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** What a ticket lets through: reading a file's bytes, or storing them once. */
export type FileTicketOp = 'read' | 'store';

/** A file ticket's claims. `exp` and `iat` are JWT NumericDates, in seconds. */
export interface FileTicketClaims {
  typ: typeof FILE_TICKET_TYP;
  iss: string;
  /** The scope the bytes live under, `files/{scope}/{id}`, which is the signer's own name. */
  scope: string;
  id: string;
  op: FileTicketOp;
  /** The exact byte length a store may write. Absent on a read. */
  size?: number;
  iat: number;
  exp: number;
}

/** Whether `id` has the shape a file's id must have. The mesh node and the Worker each refuse any other. */
export function isFileId(id: unknown): id is string {
  return typeof id === 'string' && isV4Uuid(id);
}

/** Sign a ticket for `scope`'s file `id`, valid for {@link FILE_TICKET_TTL_SECONDS} from now. */
export async function signFileTicket(
  env: object,
  ticket: { scope: string; id: string; op: FileTicketOp; size?: number },
): Promise<string> {
  const iat = Math.floor(Date.now() / 1000);
  const claims: FileTicketClaims = {
    typ: FILE_TICKET_TYP,
    iss: platformOrigin(deploymentOrigin(env)),
    scope: ticket.scope,
    id: ticket.id,
    op: ticket.op,
    ...(ticket.op === 'store' ? { size: ticket.size } : {}),
    iat,
    exp: iat + FILE_TICKET_TTL_SECONDS,
  };
  return signDeploymentJwt(env, claims as unknown as Parameters<typeof signDeploymentJwt>[1]);
}

/**
 * The claims of a ticket this deployment signed and that has not expired, or `null`. It checks
 * the signature, `typ`, `iss` and each claim's shape. Whether the ticket is for this host's scope,
 * this path's id and this method's op is the caller's to compare.
 */
export async function verifyFileTicket(token: string, env: object): Promise<FileTicketClaims | null> {
  const payload = await verifyDeploymentJwt(token, env, FILE_TICKET_TYP) as Partial<FileTicketClaims> | null;
  if (!payload) return null;
  if (typeof payload.exp !== 'number') return null;
  if (payload.iss !== platformOrigin(deploymentOrigin(env))) return null;
  if (typeof payload.scope !== 'string' || !payload.scope) return null;
  if (!isFileId(payload.id)) return null;
  if (payload.op !== 'read' && payload.op !== 'store') return null;
  if (payload.op === 'store' && !(Number.isInteger(payload.size) && payload.size! >= 0)) return null;
  return payload as FileTicketClaims;
}
