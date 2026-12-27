/**
 * The model's tools for whole folders, `list_files`, `grep` and `remove_reference`, and the read
 * of a file inside a reference. The first two serve the workspace, the references and the platform's
 * own files (`platform-files.ts`) alike. Each names a path as the model types it, in its answer and
 * in its errors, since the model passes one back.
 */
import type { Workspace } from '@cloudflare/computer';
import { ATTACHMENT_PICTURE_LIMIT } from './attachments';
import { isMissing, REFERENCES_MOUNT, resolveModelPath, resolveReference } from './model-paths';
import { inPlatform, platformEntries, platformMatches, platformPaths } from './platform-files';
import { sniffImage } from './profile-pictures';
import { clipOutput, firstBytes, GREP_LIMIT } from './tool-output';

type Fs = Workspace['fs'];

/** Every `.git/` below a folder. The file system visits nothing beneath a folder this names. */
const NO_GIT = ['**/.git/**'];

/** How much of a file git itself reads to tell text from anything else. */
const SNIFF_BYTES = 8000;

/** What is at `path`, or `undefined` when nothing is. A link is followed. */
const statIfAny = (fs: Fs, path: string) =>
  fs.stat(path).catch((e: unknown) => { if (isMissing(e)) return undefined; throw e; });

/** Whether a file is text, by git's own test: no NUL byte near its start. */
const isText = async (fs: Fs, path: string): Promise<boolean> =>
  !(await new Response(await fs.readFile(path, { byteLength: SNIFF_BYTES })).bytes()).includes(0);

/**
 * One folder's entries, a line each: a file with its size, a folder with the number of files
 * beneath it, and a symbolic link with its target, which is never followed. No `.git/` is listed
 * or counted. The mount answers no entry until a clone makes the first.
 */
export async function listFolder(fs: Fs, path: string): Promise<FileListing> {
  const { rel, abs } = resolveModelPath(path);
  const answer = (lines: string[]) => ({ path: rel || '.', entries: clipOutput(lines.join('\n'), 'List a folder inside this one.') });
  if (inPlatform(rel)) return answer(platformEntries(rel));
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

/** A file to search: its path as the model types it, and the lines in it that match, up to `limit`. */
interface Searched { path: string; matches: (limit: number) => Promise<Array<{ line: number; text: string }>> }

/** The files at `rel` or beneath it, or `undefined` when nothing is there. One that is not text matches nothing. */
async function filesToSearch(fs: Fs, rel: string, abs: string, pattern: string, options: Omit<GrepOptions, 'limit'>): Promise<Searched[] | undefined> {
  if (inPlatform(rel)) {
    const paths = platformPaths(rel);
    return paths.length === 0 ? undefined
      : paths.map((path) => ({ path, matches: async (limit) => platformMatches(path, pattern, { ...options, limit }) }));
  }
  const stat = await statIfAny(fs, abs);
  if (!stat) return undefined;
  const files = stat.isDirectory
    ? (await fs.find(abs, undefined, { exclude: NO_GIT })).filter((found) => found.type === 'file').map((found) => found.path)
    : [abs];
  return files.map((file) => ({
    path: `${rel}${file.slice(abs.length)}`.replace(/^\//, ''),
    matches: async (limit) => (await isText(fs, file) ? fs.grep(pattern, file, { ...options, limit }) : []),
  }));
}

/**
 * Each line under `path` that holds `pattern`, as `path:line:text`. Only text files are searched,
 * and no `.git/`. Each file is searched on its own, since the file system's `grep` would search a
 * picture as text and spend the limit there.
 */
export async function searchFiles(fs: Fs, pattern: string, path: string, options: GrepOptions = {}): Promise<GrepAnswer> {
  const { rel, abs } = resolveModelPath(path);
  const { limit = GREP_LIMIT, regex, ignoreCase } = options;
  if (!Number.isInteger(limit) || limit < 1) throw new Error(`limit is a number of matches, 1 or more: ${limit}`);
  const files = await filesToSearch(fs, rel, abs, pattern, { regex, ignoreCase });
  if (!files) throw new Error(`no such file or folder: ${path}`);
  const lines: string[] = [];
  for (const file of files) {
    // One past the limit, so the answer says when there are more.
    for (const match of await file.matches(limit + 1 - lines.length)) lines.push(`${file.path}:${match.line}:${match.text}`);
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

/** A picture as `read_file` answers one, its type taken from its bytes. */
export interface PictureRead { bytes: Uint8Array; mediaType: string }

/** The names a picture the model can be shown goes by. An `.svg` is text. */
const PICTURE_NAME = /\.(png|jpe?g|gif|webp)$/i;

/** How a Git LFS pointer begins: the small text file a clone holds in place of the file itself. */
const LFS_POINTER = 'version https://git-lfs.github.com/spec/v1';

/**
 * A file inside a reference: a picture, or its whole text. A picture's type comes from its first
 * bytes and never its name, since one sent under the wrong type can fail the whole request to the
 * model, as one past the size limit does. So a file named as a picture that is not one is an error.
 * A missing file throws the file system's own.
 */
export async function readReferenceFile(fs: Fs, path: string): Promise<string | PictureRead> {
  const { abs } = resolveModelPath(path);
  const stat = await fs.stat(abs);
  if (stat.isDirectory) throw new Error(`${path} is a folder; list_files lists it`);
  if (!PICTURE_NAME.test(path)) {
    if (!await isText(fs, abs)) throw new Error(`${path} is not a text file`);
    return fs.readFile(abs, 'utf8');
  }
  if (stat.size > ATTACHMENT_PICTURE_LIMIT) {
    throw new Error(`${path} is ${stat.size} bytes, too large to show you: a picture may have ${ATTACHMENT_PICTURE_LIMIT}. Ask for a smaller copy.`);
  }
  const bytes = await new Response(await fs.readFile(abs)).bytes();
  const kind = sniffImage(bytes);
  if (kind) return { bytes, mediaType: kind.mime };
  if (firstBytes(bytes, LFS_POINTER.length) === LFS_POINTER) {
    throw new Error(`${path} is a Git LFS pointer: the picture is kept in LFS, so the clone does not hold it. Ask for it as an ordinary file in the repo.`);
  }
  throw new Error(`${path} is named as a picture, and its bytes are not one you can be shown`);
}
