/**
 * The page's half of a file: `client.resources.files`, at the Client's own mesh node only. A page
 * asks its mesh node over the mesh for file tickets, and moves the bytes with a plain `fetch` of
 * `/files/{id}` on its own host, the ticket in the `Authorization` header. The Worker checks the
 * ticket and streams between the page and R2; the mesh node is not woken for the bytes.
 *
 * A ticket's scope is the signer's own name, and the Worker requires it to be the scope its host
 * spells, so only the page's own mesh node signs a ticket this page can use. That is why no
 * surface `client.at(...)` hands back carries `files`.
 */
import { InvalidArgumentError, createAbortError, createNetworkError, createQuotaExceededError } from '@lumenize/mesh/client';
import type { _File } from './file-wire';
import { MAX_FILE_BYTES, fileTicketAuthorization } from './file-wire';
import type { FileReadRequest, FileStoreRequest, FileTicketAnswer, FileTicketsAnswer, FileTicketsRequest } from './resources';

/** The longer side of a picture's display copy, in pixels. A picture no larger gets none. */
export const DISPLAY_COPY_MAX_PIXELS = 1600;

/** The picture types `upload` draws a display copy of. A GIF keeps its frames only as itself, and an SVG scales already. */
const COPIED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * The types `url` gives a blob, which the page shows only through an `<img>`. Any other file's blob
 * is `application/octet-stream`, so a link to it saves it and never opens it as a page.
 */
const PICTURE_TYPES = new Set([...COPIED_TYPES, 'image/gif', 'image/svg+xml']);

/** Whether `url` gives a file of this type a blob an `<img>` shows, so a page shows it with `FileImage` and links any other. */
export function isPictureType(type: string): boolean {
  return PICTURE_TYPES.has(type);
}

/** What `url` takes beside the file. */
export interface FileUrlOptions {
  /** The original's address, where the value names a display copy too. */
  original?: boolean;
  /** Aborting it rejects the call with `AbortError`, and cancels a `GET` under way. */
  signal?: AbortSignal;
}

/** What `ClientFiles` needs from the mesh node and the page. */
export interface ClientFilesHost {
  /** The mesh node's answer to `resources.files.tickets`, decided against the page's version. */
  tickets(request: FileTicketsRequest): Promise<FileTicketsAnswer>;
  /** While this page has a write to `resourceId` that has not settled, a promise of the version the
   *  resource is at once it has. `undefined` when there is none. */
  whenWritesSettle(resourceId: string): Promise<string> | undefined;
  /** The page's own origin, such as `https://dev.crm.acme.lumenize.dev`, where `/files/{id}` lives. */
  origin(): string;
  fetch: typeof fetch;
}

/** The file `upload` takes: a `File` from an `<input type="file">`, or any `Blob`, which then has no name. */
export type UploadableFile = Blob & { name?: string };

/**
 * A copy of `picture` drawn at most `max` pixels on its longer side, encoded as `type`, or
 * `undefined` when the picture already fits or this browser cannot draw it. `force` draws a copy
 * that fits anyway, re-encoding the picture as `type`. It needs `createImageBitmap` and a canvas,
 * which a browser has and Node.js does not.
 */
export async function drawSmallerPicture(
  picture: Blob,
  options: { max: number; type: string; quality?: number; force?: boolean },
): Promise<Blob | undefined> {
  if (typeof createImageBitmap !== 'function') return undefined;
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(picture); } catch { return undefined; }
  try {
    const scale = Math.min(1, options.max / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && !options.force) return undefined;
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    if (typeof OffscreenCanvas === 'function') {
      const canvas = new OffscreenCanvas(width, height);
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0, width, height);
      return await canvas.convertToBlob({ type: options.type, quality: options.quality });
    }
    if (typeof document === 'undefined') return undefined;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, width, height);
    return await new Promise<Blob | undefined>((resolve) => canvas.toBlob((b) => resolve(b ?? undefined), options.type, options.quality));
  } catch {
    return undefined;
  } finally {
    bitmap.close();
  }
}

/** One `url` call waiting for its ticket, in the batch the current task's calls share. */
interface PendingRead {
  request: FileReadRequest;
  /** `undefined` when the mesh node's answer has no entry for this read. */
  resolve: (answer: FileTicketAnswer | undefined) => void;
  reject: (error: unknown) => void;
}

/**
 * `resources.files`: store a file's bytes and get them back. Each method resolves only when it did
 * what its name says, and rejects with a named Error otherwise (ADR-026): the mesh node's own refusal
 * as it sent it, a `NetworkError` carrying `retryable` when a `fetch` got no answer, and an Error
 * carrying the answer's `status` when the Worker refused the bytes.
 */
export class ClientFiles {
  readonly #host: ClientFilesHost;
  /** The `url` calls of the current task, sent as one `tickets` call once it ends. */
  #pendingReads: PendingRead[] = [];

  constructor(host: ClientFilesHost) {
    this.#host = host;
  }

  /**
   * Store `file`'s bytes for a resource at the orgTree node `nodeId`, and resolve with the `_File`
   * value the page then writes into that resource, in a transaction or through the store. `nodeId`
   * decides only whether the caller may store the bytes. A JPEG, PNG or WebP picture wider or taller
   * than {@link DISPLAY_COPY_MAX_PIXELS} also gets a display copy at that size, drawn in the browser
   * and stored under an id of its own, which the value's `display` names. A retry of a store whose
   * first `PUT` stored the bytes but lost its answer resolves too.
   */
  async upload(file: UploadableFile, options: { nodeId: string }): Promise<_File> {
    if (typeof Blob === 'undefined' || !(file instanceof Blob)) throw new InvalidArgumentError('files.upload takes a File or a Blob');
    if (typeof options?.nodeId !== 'string' || options.nodeId === '') throw new InvalidArgumentError('files.upload needs { nodeId }, the orgTree node of the resource that will hold the file');
    if (file.size > MAX_FILE_BYTES) {
      throw createQuotaExceededError(`files.upload: ${file.size} bytes is more than the largest file, ${MAX_FILE_BYTES} bytes`, false);
    }
    const type = file.type || 'application/octet-stream';
    const copy = COPIED_TYPES.has(type)
      ? await drawSmallerPicture(file, { max: DISPLAY_COPY_MAX_PIXELS, type, quality: 0.85 })
      : undefined;
    const parts: Array<{ id: string; bytes: Blob }> = [{ id: crypto.randomUUID(), bytes: file }];
    if (copy) parts.push({ id: crypto.randomUUID(), bytes: copy });
    const stores: FileStoreRequest[] = parts.map((p) => ({ nodeId: options.nodeId, fileId: p.id, size: p.bytes.size }));
    const answer = await this.#host.tickets({ stores });
    await Promise.all(parts.map((p, i) => this.#put(p.id, p.bytes, ticketOf(answer.stores[i]))));
    const value: _File = { id: parts[0]!.id, name: file.name ?? '', type, size: file.size };
    if (copy) value.display = { id: parts[1]!.id, type: copy.type || type, size: copy.size };
    return value;
  }

  /**
   * A `blob:` address for `file`, which the version of a resource the page shows holds:
   * `url({ id: entryId, validFrom: entry.meta.validFrom }, photo)`. It is the display copy where
   * the value names one, or the original when `original` is set. A picture's blob carries the picture's type,
   * so an `<img>` shows it; any other file's is `application/octet-stream`, which a link saves.
   * The `url` calls a task makes share one request for tickets. The caller releases the address
   * with `URL.revokeObjectURL` once nothing shows it.
   *
   * A page's own write shows before it commits, beside the `validFrom` of the version it changes, so
   * a page asks for a file it just added under a version that does not hold it. A refusal of a read
   * asked while such a write is on its way therefore waits for the write, and the file is asked for
   * once more under the version the write made. Where the write made none, the refusal stands.
   */
  async url(version: { id: string; validFrom: string }, file: _File, options?: FileUrlOptions): Promise<string> {
    if (typeof version?.id !== 'string' || version.id === '' || typeof version.validFrom !== 'string' || version.validFrom === '') {
      throw new InvalidArgumentError('files.url needs { id, validFrom }: the resource that holds the file, and the meta.validFrom of the version shown');
    }
    if (typeof file?.id !== 'string') throw new InvalidArgumentError('files.url takes the `_File` value the resource holds');
    const signal = options?.signal;
    const shown = !options?.original && file.display ? file.display : file;
    const request = { resourceId: version.id, validFrom: version.validFrom, fileId: shown.id };
    // The ticket is asked for just before the bytes, so it cannot lapse while the call waits.
    const settled = this.#host.whenWritesSettle(version.id);
    let answer = await untilAborted(this.#readTicket(request), signal);
    if (settled && answer && 'error' in answer) {
      const validFrom = await untilAborted(settled, signal);
      if (validFrom !== version.validFrom) answer = await untilAborted(this.#readTicket({ ...request, validFrom }), signal);
    }
    const ticket = ticketOf(answer);
    const res = await this.#fetchFile('GET', shown.id, ticket, undefined, signal);
    if (!res.ok) throw await refusalOf(res, 'read');
    const bytes = await res.blob();
    const type = isPictureType(shown.type) ? shown.type : 'application/octet-stream';
    return URL.createObjectURL(new Blob([bytes], { type }));
  }

  /** The ticket answer for one read, from the batch the current task's calls share. */
  #readTicket(request: FileReadRequest): Promise<FileTicketAnswer | undefined> {
    return new Promise((resolve, reject) => {
      if (this.#pendingReads.push({ request, resolve, reject }) === 1) queueMicrotask(() => this.#sendReads());
    });
  }

  async #sendReads(): Promise<void> {
    const batch = this.#pendingReads;
    this.#pendingReads = [];
    try {
      const answer = await this.#host.tickets({ reads: batch.map((p) => p.request) });
      batch.forEach((p, i) => p.resolve(answer.reads[i]));
    } catch (error) {
      for (const p of batch) p.reject(error);
    }
  }

  /**
   * `PUT` one part's bytes, resolving when the Worker stored them, or already holds them at this
   * size. A `PUT` that got no answer is sent once more under the same ticket, since its bytes may
   * have been stored: the Worker then answers `409` with the stored size.
   */
  async #put(id: string, bytes: Blob, ticket: string): Promise<void> {
    const send = () => this.#fetchFile('PUT', id, ticket, bytes);
    let res: Response;
    try {
      res = await send();
    } catch (error) {
      if ((error as { name?: unknown } | null)?.name !== 'NetworkError') throw error;
      res = await send();
    }
    if (res.status === 201) return;
    if (res.status === 409) {
      // The bytes under a random id are this upload's when their size is the one its ticket named.
      const stored = await res.clone().json().catch(() => ({})) as { size?: unknown };
      if (stored.size === bytes.size) return;
    }
    throw await refusalOf(res, 'store');
  }

  /** `GET` or `PUT` `/files/{id}` with `ticket`. A `fetch` that got no answer rejects as a `NetworkError` a page can retry. */
  async #fetchFile(method: 'GET' | 'PUT', id: string, ticket: string, body?: Blob, signal?: AbortSignal): Promise<Response> {
    try {
      return await this.#host.fetch(`${this.#host.origin()}/files/${id}`, {
        method, body, signal, headers: { Authorization: fileTicketAuthorization(ticket) },
      });
    } catch (error) {
      // The Client's own `AbortError`, so an abort rejects alike whichever wait it ended.
      if ((error as { name?: unknown } | null)?.name === 'AbortError') throw urlAborted();
      throw createNetworkError(`${method} /files/${id} got no response`, error);
    }
  }
}

const urlAborted = () => createAbortError('files.url was aborted');

/** `promise`, or a rejection with `AbortError` once `signal` aborts, whichever comes first. */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    // Nobody waits on `promise` now, and its own rejection must not go unhandled.
    promise.catch(() => {});
    return Promise.reject(urlAborted());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(urlAborted());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

/** The ticket in `answer`, or the mesh node's refusal thrown as it arrived. */
function ticketOf(answer: FileTicketAnswer | undefined): string {
  if (!answer) throw new Error('the mesh node answered no ticket for this file');
  if ('error' in answer) throw answer.error;
  return answer.ticket;
}

/**
 * The Error a refused `PUT` or `GET` rejects with. A refusal of what the page sent is an
 * `InvalidArgumentError` carrying the Worker's code. An expired ticket, a limit and a server error
 * carry `retryable`, since the same call fetches a fresh ticket. Each carries the answer's `status`.
 */
async function refusalOf(res: Response, op: 'read' | 'store'): Promise<Error> {
  const body = await res.json().catch(() => ({})) as { error?: string };
  const code = body.error ?? (res.status === 404 ? 'not_found' : undefined);
  const message = `files.${op === 'read' ? 'url' : 'upload'}: the Worker refused the bytes (${res.status}${code ? ` ${code}` : ''})`;
  const retryable = res.status === 401 || res.status === 429 || res.status >= 500;
  const error = retryable ? new Error(message) : new InvalidArgumentError(message, code === undefined ? undefined : { code });
  return Object.assign(error, { status: res.status }, retryable ? { retryable: true as const } : {});
}
