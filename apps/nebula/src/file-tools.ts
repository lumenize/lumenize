/**
 * The model's tools for whole folders, `list_files`, `grep` and `remove_reference`, and the read
 * of a file inside a reference. The first two serve the workspace and the references alike. Each
 * names a path as the model types it, in its answer and in its errors, since the model passes one
 * back.
 */
import type { Workspace } from '@cloudflare/computer';
import { REFERENCES_MOUNT, resolveModelPath, resolveReference } from './model-paths';
import { clipOutput } from './tool-output';

type Fs = Workspace['fs'];

/** Every `.git/` below a folder. The file system visits nothing beneath a folder this names. */
const NO_GIT = ['**/.git/**'];

/** How much of a file git itself reads to tell text from anything else. */
const SNIFF_BYTES = 8000;

/** How many matches a `grep` answers when the model names no `limit`. */
export const GREP_LIMIT = 1000;

/** Whether a file system call failed because nothing is at its path. */
export const isMissing = (e: unknown): boolean => (e as { code?: string }).code === 'ENOENT';

/** What is at `path`, or `undefined` when nothing is. A link is followed. */
const statIfAny = (fs: Fs, path: string) =>
  fs.stat(path).catch((e: unknown) => { if (isMissing(e)) return undefined; throw e; });

/** Whether a file is text, by git's own test: no NUL byte near its start. */
async function isText(fs: Fs, path: string): Promise<boolean> {
  const head = await new Response(await fs.readFile(path, { byteLength: SNIFF_BYTES })).bytes();
  return !head.includes(0);
}

/**
 * One folder's entries, a line each: a file with its size, a folder with the number of files
 * beneath it, and a symbolic link with its target, which is never followed. No `.git/` is listed
 * or counted. The mount answers no entry until a clone makes the first.
 */
export async function listFolder(fs: Fs, path: string): Promise<FileListing> {
  const { rel, abs } = resolveModelPath(path);
  const answer = (lines: string[]) => ({ path: rel || '.', entries: clipOutput(lines.join('\n'), 'List a folder inside this one.') });
  const stat = await statIfAny(fs, abs);
  if (!stat && rel === REFERENCES_MOUNT) return answer([]);
  if (!stat) throw new Error(`no such folder: ${path}`);
  if (!stat.isDirectory) throw new Error(`${path} is a file, not a folder`);
  const beneath = new Map<string, number>();
  for (const found of await fs.find(abs, undefined, { exclude: NO_GIT })) {
    const [top, ...rest] = found.path.slice(abs.length + 1).split('/');
    if (found.type !== 'dir' && rest.length > 0) beneath.set(top!, (beneath.get(top!) ?? 0) + 1);
  }
  const entries = (await fs.readdir(abs)).filter((entry) => entry.name !== '.git');
  return answer(await Promise.all(entries.map(async (entry) =>
    entry.isSymbolicLink ? `${entry.name} -> ${await fs.readlink(`${abs}/${entry.name}`)}`
      : entry.isDirectory ? `${entry.name}/ (${beneath.get(entry.name) ?? 0} files)`
      : `${entry.name} (${entry.size} bytes)`)));
}

/** What `list_files` answers: the folder, and its entries a line each. */
export interface FileListing { path: string; entries: string }

/** What `grep` answers: where it searched, and each match as `path:line:text`. */
export interface GrepAnswer { path: string; matches: string }

/** What a `grep` looks for, beside its pattern. */
export interface GrepOptions { regex?: boolean; ignoreCase?: boolean; limit?: number }

/**
 * Each line under `path` that holds `pattern`, as `path:line:text`. Only text files are searched,
 * and no `.git/`. Each file is searched on its own, since the file system's `grep` would search a
 * picture as text and spend the limit there.
 */
export async function searchFiles(fs: Fs, pattern: string, path: string, options: GrepOptions = {}): Promise<GrepAnswer> {
  const { rel, abs } = resolveModelPath(path);
  const { limit = GREP_LIMIT, regex, ignoreCase } = options;
  const stat = await statIfAny(fs, abs);
  if (!stat) throw new Error(`no such file or folder: ${path}`);
  const files = stat.isDirectory
    ? (await fs.find(abs, undefined, { exclude: NO_GIT })).filter((found) => found.type === 'file').map((found) => found.path)
    : [abs];
  const lines: string[] = [];
  for (const file of files) {
    if (!await isText(fs, file)) continue;
    const shown = `${rel}${file.slice(abs.length)}`.replace(/^\//, '');
    // One past the limit, so the answer says when there are more.
    for (const match of await fs.grep(pattern, file, { regex, ignoreCase, limit: limit + 1 - lines.length })) {
      lines.push(`${shown}:${match.line}:${match.text}`);
    }
    if (lines.length > limit) break;
  }
  const more = lines.length > limit;
  const matches = clipOutput(lines.slice(0, limit).join('\n'), 'Search a narrower path or a longer pattern.');
  return { path: rel || '.', matches: more ? `${matches}\n[stopped at ${limit} matches; there are more]` : matches };
}

/** Delete a reference: the folder of that name under the mount, its `.git/` included. */
export async function deleteReference(fs: Fs, name: string): Promise<{ removed: string }> {
  const { rel, abs } = resolveReference(name);
  try { await fs.rm(abs, { recursive: true }); } catch (e) { throw isMissing(e) ? new Error(`no such reference: ${name}`) : e; }
  return { removed: rel };
}

/** A text file inside a reference, whole. A missing one throws the file system's own error. */
export async function readReferenceText(fs: Fs, path: string): Promise<string> {
  const { abs } = resolveModelPath(path);
  if ((await fs.stat(abs)).isDirectory) throw new Error(`${path} is a folder; list_files lists it`);
  if (!await isText(fs, abs)) throw new Error(`${path} is not a text file`);
  return fs.readFile(abs, 'utf8');
}
