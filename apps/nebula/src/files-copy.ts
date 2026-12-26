/**
 * files-copy — a copy of the files another mesh node holds, one resource to a file, kept in this
 * mesh node's own storage. It is told which mesh node to ask, which type its files have and where
 * to keep them, and it knows nothing of what they are for.
 *
 * ⚠️ **Design consideration: it could become a helper for copying a filesystem between any two mesh
 * nodes.** So nothing here depends on the other end being a Galaxy. Each file keeps its resource's id
 * and `validFrom`, so a later version could ask for only what has changed since.
 */
import { newContinuation } from '@lumenize/mesh';
import type { AnyContinuation, Continuation, LmzApi } from '@lumenize/mesh';
import { debug } from '@lumenize/debug';
import { PermissionDeniedError } from '@lumenize/resources/errors';
import type { QueryPage, ResourcesRequests } from '@lumenize/resources';

/** One file of a copy, and the snapshot of the resource it was read from. */
export interface CopiedFile { id: string; validFrom: string; path: string; text: string }

export interface FilesCopyParts {
  kv: DurableObjectStorage['kv'];
  /** What each file's key in `kv` starts with, ahead of its path. */
  prefix: string;
  lmz: () => LmzApi;
  /** The mesh node that holds the files, and the orgTree node they sit at. */
  from: { binding: string; instanceName: string; nodeId: string };
  /** The type of the resources, whose value is a `path` and a `text`. */
  typeName: string;
  log: string;
}

export class FilesCopy {
  readonly #parts: FilesCopyParts;
  constructor(parts: FilesCopyParts) { this.#parts = parts; }

  /** Ask for every file. `answered` is a result handler that hands the answer to {@link take}. */
  ask(answered: AnyContinuation): void {
    const { lmz, from, typeName } = this.#parts;
    const { binding, instanceName, nodeId } = from;
    const there = newContinuation() as Continuation<{ resources: ResourcesRequests }>;
    lmz().call(binding, instanceName, there.resources.queryCurrent(undefined, { typeName, nodeId }), answered);
  }

  /** Make the copy what the answer holds, and write only what differs. Where two files have one
   *  path, the one written last is taken. An answer that another page follows says nothing of the
   *  files it lacks, so those stay as they are. */
  take({ snapshots, cursor, deniedNodes }: QueryPage): void {
    const { kv, prefix, log, from } = this.#parts;
    if (deniedNodes) throw new PermissionDeniedError('read', from.nodeId);
    if (cursor !== undefined) debug(log).error('one answer does not hold every file, so the copy may be old', { ...from, files: snapshots.length });
    const files = new Map<string, CopiedFile>();
    for (const { resourceId: id, value, meta: { validFrom } } of snapshots) {
      const { path, text } = value as { path: string; text: string };
      const other = files.get(prefix + path);
      if (!other || other.validFrom < validFrom) files.set(prefix + path, { id, validFrom, path, text });
    }
    for (const [key, { id, validFrom }] of [...kv.list<CopiedFile>({ prefix })]) {
      const file = files.get(key);
      if (!file) { if (cursor === undefined) kv.delete(key); }
      else if (file.id === id && file.validFrom === validFrom) files.delete(key);
    }
    for (const [key, file] of files) kv.put(key, file);
  }

  /** Every file of the copy, in the order of their paths. */
  all(): CopiedFile[] {
    const { kv, prefix } = this.#parts;
    return [...kv.list<CopiedFile>({ prefix })].map(([, file]) => file);
  }

  open(path: string): CopiedFile | undefined { return this.#parts.kv.get<CopiedFile>(this.#parts.prefix + path); }
}
