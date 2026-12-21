/**
 * What a page and the Worker agree on when a file's bytes move: the `_File` value, the header a
 * ticket rides, the largest file and the shape of a file's id. Nothing here reaches the Worker
 * runtime, so the Client imports it; `file-tickets.ts` signs and checks a ticket with it.
 */
import { isV4Uuid } from './org-ops';

/**
 * A file a resource holds, as the platform declares `_File`: its id, the name and mime type it was
 * given, and its size in bytes. A picture may name a smaller display copy, stored under an id of its
 * own. `resources.files.upload` resolves with one, and the page writes it into the resource.
 */
export type _File = {
  id: string;
  name: string;
  type: string;
  size: number;
  display?: { id: string; type: string; size: number };
};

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

/** Whether `id` has the shape a file's id must have. The mesh node and the Worker each refuse any other. */
export function isFileId(id: unknown): id is string {
  return typeof id === 'string' && isV4Uuid(id);
}
