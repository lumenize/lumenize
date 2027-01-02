/**
 * What a path the model or a client gives may name, and where it leads in the Galaxy's file system.
 * A leaf, so the Galaxy and the git tool (`git-tool.ts`) share one rule.
 */
import { ONTOLOGY_PATH, ONTOLOGY_TYPES_FILE, WS_ROOT, wsPath } from './build-report';
import { PLATFORM_TYPES_PATH } from './platform-types';

/** The app's types, in its ontology folder: compiled to the runtime validator. */
export const ONTOLOGY_TYPES_PATH = `${ONTOLOGY_PATH}/${ONTOLOGY_TYPES_FILE}`;

/** The first segment of a model's path to a reference, a clone of a repo from outside Lumenize. */
export const REFERENCES_MOUNT = '.references';

/** The first segment of a model's path to the platform's own docs and skills, which `platform-files.ts` reads. */
export const PLATFORM_MOUNT = '.platform';

/** Where every reference is kept. It sits outside `/workspace`, so no build reads one and the
 *  workspace's git never tracks one; the exec's sync still carries it into each build box. */
export const REFERENCES_DIR = '/references';

/**
 * The path rule for a model- or client-chosen Workspace path, enforced IN THE ENTRIES
 * (`readSource` / `writeSource`) so a direct call and a turn's tool agree. Normalises a
 * leading `./`, then refuses an absolute path and any `..` segment; for a WRITE, also
 * refuses every path whose first segment starts with `.` other than `.agents` —
 * `.platform/`, `.universe/` and `.references/` are mounts, `.nebula/` is machine-owned (the build
 * writes its compiled row there), `.git/` is git's, `.env` is where a secret would go. Reads of a dot path stay allowed (the build box reads `.git/index`
 * and the compiled row). A WRITE to `src/ontology/_platform.d.ts` is refused too, however the path
 * spells it: the Galaxy writes that file from the platform's own types before each build, so an edit
 * there would be overwritten. That refusal is a courtesy to the model; what holds the line is the
 * rewrite before each hash and the landing's own hash of the row's files. Returns the normalised
 * relative path. Pure; throws on reject.
 */
export function assertModelPath(path: string, opts: { write: boolean }): string {
  if (typeof path !== 'string' || path.length === 0) {
    throw new Error(`Invalid source path: ${String(path)}`);
  }
  const rel = path.replace(/^(\.\/)+/, '');
  if (rel.startsWith('/') || rel.startsWith('\\')) {
    throw new Error(`Absolute source path rejected: ${path}`);
  }
  const segments = rel.split(/[/\\]/);
  if (segments.includes('..')) {
    throw new Error(`'..' segment rejected in source path: ${path}`);
  }
  if (opts.write && segments.filter((segment) => segment !== '.' && segment !== '').join('/') === PLATFORM_TYPES_PATH) {
    throw new Error(
      `Reserved path rejected for write: ${path} — ${PLATFORM_TYPES_PATH} holds the platform's own types, which Lumenize writes before each build; declare the app's types in ${ONTOLOGY_TYPES_PATH}`,
    );
  }
  if (opts.write && segments[0]!.startsWith('.') && segments[0] !== '.agents') {
    throw new Error(
      `Reserved path rejected for write: ${path} — a path whose first segment starts with a dot (a file like .env, or a directory like .git/, .nebula/ or .references/) is not writable, except under .agents/`,
    );
  }
  return rel;
}

/**
 * Where a path a tool was given leads: a relative path is the workspace's, and
 * `.references/<name>/…` is the clone's. {@link assertModelPath} refuses an absolute path and a `..`
 * first, and a `.` or an empty segment is dropped, so `.references/.` is the mount itself. `rel` is
 * the path as the model should read it back, `''` for the workspace's root. The path is checked as
 * written: a symbolic link inside a clone is followed wherever it leads.
 */
export function resolveModelPath(path: string): { rel: string; abs: string; inReferences: boolean } {
  assertModelPath(path, { write: false });
  const segments = path.split('/').filter((segment) => segment !== '' && segment !== '.');
  const rel = segments.join('/');
  if (segments[0] !== REFERENCES_MOUNT) return { rel, abs: rel === '' ? WS_ROOT : wsPath(rel), inReferences: false };
  return { rel, abs: [REFERENCES_DIR, ...segments.slice(1)].join('/'), inReferences: true };
}

/**
 * Where a folder a git command runs in or makes is. `parts` are the `-C` the command was given, when
 * it was, and the folder a `clone` or an `init` names, joined as git joins them. The answer is the
 * workspace's root, a folder `write_file` may write, or one inside `.references/`; anything else
 * throws. Each part is checked alone first, since a join would hide an absolute one, and then the
 * whole, so `.references/a` and `.references/b` make
 * `.references/a/.references/b`.
 */
export function resolveGitFolder(...parts: string[]): string {
  const joined = parts.map((part) => resolveModelPath(part).rel).filter((rel) => rel !== '').join('/');
  const { rel, abs, inReferences } = resolveModelPath(joined === '' ? '.' : joined);
  if (rel === REFERENCES_MOUNT) {
    throw new Error(`${REFERENCES_MOUNT} holds the references and is not one: name a folder inside it, such as ${REFERENCES_MOUNT}/<name>`);
  }
  if (!inReferences && rel !== '') assertModelPath(rel, { write: true });
  return abs;
}

/** A reference by its name, which is one folder under the mount: `gigikaizen`, never a path. */
export function resolveReference(name: string): { rel: string; abs: string } {
  const { rel, abs } = resolveModelPath(`${REFERENCES_MOUNT}/${name}`);
  if (rel !== `${REFERENCES_MOUNT}/${name}` || name.includes('/')) {
    throw new Error(`a reference is named by its folder under ${REFERENCES_MOUNT}/, such as "gigikaizen": ${JSON.stringify(name)}`);
  }
  return { rel, abs };
}

/** Whether a file system call failed because nothing is at its path. */
export const isMissing = (e: unknown): boolean => (e as { code?: string }).code === 'ENOENT';
