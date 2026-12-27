/**
 * The platform's own docs and skills, as the model's `read_file`, `list_files` and `grep` answer them.
 * They are compiled into the Worker (`platform-embed.ts`) and are in no file system, so what the model
 * reads is always what the running deploy shipped with.
 */
import { PLATFORM_MOUNT } from './model-paths';
import { PLATFORM_FILES } from './platform-embed';

/** Whether `rel`, a path as `resolveModelPath` answers it, is the mount or leads into it. */
export const inPlatform = (rel: string): boolean => rel === PLATFORM_MOUNT || rel.startsWith(`${PLATFORM_MOUNT}/`);

/** The path of each file at `rel` or beneath it, none when nothing is there. */
export const platformPaths = (rel: string): string[] =>
  Object.keys(PLATFORM_FILES).filter((path) => path === rel || path.startsWith(`${rel}/`));

/** One file, whole. */
export function readPlatformFile(rel: string): string {
  const content = PLATFORM_FILES[rel];
  if (content !== undefined) return content;
  throw new Error(platformPaths(rel).length > 0 ? `${rel} is a folder; list_files lists it` : `no such platform file: ${rel}`);
}

/** One folder's entries, as `list_files` writes them: a file with its size, a folder with the number of files beneath it. */
export function platformEntries(rel: string): string[] {
  if (PLATFORM_FILES[rel] !== undefined) throw new Error(`${rel} is a file, not a folder`);
  const beneath = new Map<string, number>();
  const entries = new Map<string, string>();
  for (const path of platformPaths(rel)) {
    const [name, ...rest] = path.slice(rel.length + 1).split('/') as [string, ...string[]];
    beneath.set(name, (beneath.get(name) ?? 0) + 1);
    entries.set(name, rest.length === 0 ? `${name} (${new TextEncoder().encode(PLATFORM_FILES[path]).length} bytes)` : `${name}/ (${beneath.get(name)} files)`);
  }
  if (entries.size === 0) throw new Error(`no such folder: ${rel}`);
  return [...entries.values()];
}

/** The lines of one file that hold `pattern`, up to `limit`, matched as the workspace's own `grep` matches them. */
export function platformMatches(
  path: string, pattern: string, { regex, ignoreCase, limit }: { regex?: boolean; ignoreCase?: boolean; limit: number },
): Array<{ line: number; text: string }> {
  const holds = new RegExp(regex ? pattern : pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), ignoreCase ? 'i' : '');
  return PLATFORM_FILES[path]!.split('\n').map((text, at) => ({ line: at + 1, text })).filter(({ text }) => holds.test(text)).slice(0, limit);
}
