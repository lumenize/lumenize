/**
 * The model's `git` tool: one git command, run by the client `@cloudflare/computer` carries, in the
 * workspace or in a reference. Git is not confined to reading, so what this file adds is what the
 * client leaves out: where a command may run or write, no address with a credential in it, and the
 * answers real git gives where the client fails without saying so.
 */
import type { Workspace } from '@cloudflare/computer';
import { createGitClient, type GitCliResult, type GitClient, type GitIdentity } from '@cloudflare/computer/git';
import { WS_ROOT } from './build-report';
import { isMissing, REFERENCES_DIR, resolveGitFolder } from './model-paths';
import { clipOutput } from './tool-output';

/** What a git command printed, and its exit code. */
export type GitResult = GitCliResult;

/** One git command as the client is to run it. */
interface GitPlan {
  /** Where it runs: the workspace's root, or the folder `-C` named. */
  cwd: string;
  /** The subcommand and its arguments, a `clone` or `init` folder already mapped. */
  argv: string[];
  /** The folder the command works on: a `clone`'s or an `init`'s own, else `cwd`. */
  target: string;
  /** A `clone`'s folder as the model named it. */
  cloneInto?: string;
}

/** The options of `clone` and `init`, as the client reads them: those that take the argument after
 *  them, and those that stand alone. */
const FOLDER_COMMANDS: Record<string, { value: ReadonlySet<string>; alone: ReadonlySet<string> }> = {
  clone: { value: new Set(['depth', 'branch', 'b']), alone: new Set(['single-branch', 'no-single-branch', 'no-tags', 'tags']) },
  init: { value: new Set(['initial-branch', 'b']), alone: new Set(['bare']) },
};

/**
 * Where in `args` the arguments that are no option sit, read as the client reads them. Given
 * `alone`, an option in neither list is refused: the client looks an option up on a plain object, so
 * it finds `--constructor` there and takes the next argument as its value, and the folder it then
 * uses is not the one read here.
 */
function positionalsOf(args: readonly string[], valueOptions: ReadonlySet<string> = new Set(), alone?: ReadonlySet<string>): number[] {
  const out: number[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === '--') {
      for (i++; i < args.length; i++) out.push(i);
    } else if (arg.startsWith('-') && arg.length > 1) {
      const name = arg.replace(/^--?/, '');
      if (valueOptions.has(name)) i++;
      else if (alone && !alone.has(name) && !valueOptions.has(name.split('=', 1)[0]!)) throw new Error(`unknown option '${arg}'`);
    } else {
      out.push(i);
    }
  }
  return out;
}

/** The folder a `clone` with none makes: the address's last segment without `.git`, as git names it. */
function folderFromAddress(address: string): string | undefined {
  const path = address.split(/[?#]/, 1)[0]!.replace(/\/+$/, '').replace(/^[^/]*:\/\//, '');
  const name = path.includes('/') ? path.slice(path.lastIndexOf('/') + 1).replace(/\.git$/, '') : '';
  return ['', '.', '..'].includes(name) ? undefined : name;
}

/** `args` without git's leading `-C <folder>`, and that folder. A `-C` with no folder is left for the
 *  client's own error. */
function splitFolder(args: readonly string[]): { at: string[]; rest: string[] } {
  const at = args[0] === '-C' && args[1] ? [args[1]] : [];
  return { at, rest: args.slice(at.length * 2) };
}

/** Where a command runs and what it is, its folders checked and mapped. */
function planGit(args: readonly string[]): GitPlan {
  const { at, rest } = splitFolder(args);
  const [command, ...rawArgs] = rest;
  // The client would run in this one, unchecked, since the first is already taken off.
  if (at.length > 0 && command === '-C') throw new Error('git takes one -C');
  const cwd = resolveGitFolder(...at);
  if (command !== 'clone' && command !== 'init') return { cwd, argv: rest, target: cwd };

  const { value, alone } = FOLDER_COMMANDS[command]!;
  const positionals = positionalsOf(rawArgs, value, alone);
  const address = command === 'clone' ? positionals.shift() : undefined;
  const place = positionals[0];
  const named = (place === undefined ? '' : rawArgs[place]!) || (address === undefined ? undefined : folderFromAddress(rawArgs[address]!));
  // No folder: an `init` makes the one it runs in, and a `clone` with no name to take is the client's error.
  if (named === undefined) return { cwd, argv: rest, target: cwd };
  const target = resolveGitFolder(...at, named);
  // A folder taken from the address goes right after it, where no option can take it as its value.
  if (place === undefined) rawArgs.splice(address! + 1, 0, target);
  else rawArgs[place] = target;
  return { cwd, argv: [command, ...rawArgs], target, ...(command === 'clone' ? { cloneInto: named } : {}) };
}

/** An address with a user in it. The client takes everything up to the last `@` before the first
 *  slash as the user, spaces included, when the argument is an address and nothing else. */
const CREDENTIAL_ADDRESS = /^\s*[^\s:/]+:\/\/[^/]*@|:\/\/[^/\s]*@/;

/** What the model is told of an address that carries a user or a token. It repeats none of it. */
export const CREDENTIAL_REFUSED =
  'git was not run: an argument is an address that carries a user or a token. Studio opens only public ' +
  'repos so far; a private one waits for a later release (RM377). A token never goes in the chat. Tell ' +
  'the person to revoke this one now, since the chat keeps it, and to make the repo public if they want it read here.';

/** The commands that leave every file as it was, so one in the workspace gives a build nothing new. */
const COMMANDS_THAT_LEAVE_FILES: ReadonlySet<string> = new Set([
  'branch', 'cat-file', 'config', 'diff', 'fetch', 'help', '--help', '-h', 'log', 'ls-files', 'ls-tree', 'remote',
  'rev-parse', 'show', 'status', 'symbolic-ref', 'tag', 'version', '--version',
]);

/** Whether a git command that answered `result` may have changed the workspace, as a file tool's
 *  write does. One that failed has not, and one in a reference never has. */
export function gitWroteWorkspace(args: readonly string[], result: GitResult): boolean {
  if (result.exitCode !== 0) return false;
  const { argv, target } = planGit(args);
  return argv[0] !== undefined && !COMMANDS_THAT_LEAVE_FILES.has(argv[0]) && (target === WS_ROOT || target.startsWith(`${WS_ROOT}/`));
}

/** The subcommand's name for a step line, never an argument, which may hold an address. */
export function gitSubcommand(args: readonly string[]): string {
  const name = splitFolder(args).rest[0];
  return name !== undefined && /^[a-z][a-z-]{0,20}$/.test(name) ? name : '';
}

const failed = (stderr: string): GitResult => ({ stdout: '', stderr: `${stderr}\n`, exitCode: 128 });

/**
 * TEMP → target=@cloudflare/computer fix (tasks/roadmap-backlog.md, row RM378): the commands that
 * answer exit code 0 and do nothing, given the answer real git gives.
 *
 *  - **`diff`** answers nothing for a name it cannot resolve, a short id included. Each commit is
 *    resolved first, and handed on as its full id.
 *  - **`reset`** with a commit and no `--hard` leaves the head where it was. With a path after `--`
 *    it unstages, as in any git.
 *  - **`rm`** takes a file out of the index and leaves it on disk, where a build still reads it. The
 *    file is deleted after the command ({@link deleteRemoved}). A path that is no tracked file, a
 *    folder included, is an error here.
 *
 * Returns the arguments to run, or the answer in place of running them.
 */
async function correctSilentFailures(git: GitClient, { argv, cwd }: GitPlan): Promise<string[] | GitResult> {
  const [command, ...args] = argv;
  if (command === 'rm') {
    // No repo here is the client's own error.
    const tracked = await git.lsFiles({ dir: cwd }).catch(() => undefined);
    const stray = tracked && positionalsOf(args).map((at) => args[at]!).find((path) => !tracked.includes(path));
    return stray === undefined ? argv : failed(`fatal: pathspec '${stray}' did not match any files\nName each file, not a folder. Nothing was removed.`);
  }
  if (command !== 'diff' && command !== 'reset') return argv;
  const separator = args.indexOf('--');
  const before = separator === -1 ? args : args.slice(0, separator);
  const names = positionalsOf(before);
  const resolve = (name: string): Promise<string | undefined> =>
    git.revParse({ dir: cwd, ref: name }).catch(() => undefined);
  if (command === 'diff') {
    const resolved = [...args];
    for (const at of names) {
      const oid = await resolve(before[at]!);
      if (oid === undefined) {
        return failed(`fatal: ambiguous argument '${before[at]}': unknown revision or path not in the working tree.\n` +
          'Give two commits as two arguments, and put -- before a path.');
      }
      resolved[at] = oid;
    }
    return [command, ...resolved];
  }
  const name = names.length === 1 ? before[names[0]!]! : undefined;
  if (name === undefined || name === 'HEAD' || args.length > before.length + 1 || args.includes('--hard')) return argv;
  if (await resolve(name) === undefined) return argv;
  return failed(`fatal: this git moves the head only with --hard: git reset --hard ${name}\nNothing was changed.`);
}

/** Delete the files a `git rm` took out of the index, each one a tracked path that
 *  {@link correctSilentFailures} checked. With `--cached` they stay, as in any git. */
async function deleteRemoved(fs: Workspace['fs'], { argv: [command, ...args], cwd }: GitPlan): Promise<void> {
  if (command !== 'rm' || args.includes('--cached')) return;
  for (const at of positionalsOf(args)) await fs.rm(`${cwd}/${args[at]}`, { force: true });
}

/** Whether anything is at `path`: a folder with an entry, a file or a link. */
async function holdsAnything(fs: Workspace['fs'], path: string): Promise<boolean> {
  try {
    return !(await fs.lstat(path)).isDirectory || (await fs.readdir(path, { limit: 1 })).length > 0;
  } catch (e) {
    if (isMissing(e)) return false;
    throw e;
  }
}

/**
 * Run `git` with `args`, its commits naming `who`. A refusal throws, and nothing has
 * run; anything git itself answers, a failure included, is the result.
 */
export async function runGitCommand(ws: Workspace, args: readonly string[], who: { author: GitIdentity; committer: GitIdentity }): Promise<GitResult> {
  if (args.some((arg) => CREDENTIAL_ADDRESS.test(arg))) throw new Error(CREDENTIAL_REFUSED);
  const plan = planGit(args);
  // The client has no such check, and a clone that fails deletes the `.git/` of the folder it was
  // given. TEMP → target=@cloudflare/computer fix (tasks/roadmap-backlog.md, row RM378).
  if (plan.cloneInto !== undefined && await holdsAnything(ws.fs, plan.target)) {
    return failed(`fatal: destination path '${plan.cloneInto}' already exists and is not an empty directory.`);
  }
  // A client keeps every pack it reads for as long as it lives, and a clone's history is one pack.
  // So a reference gets a client of its own, which ends with the command.
  const git = plan.target.startsWith(`${REFERENCES_DIR}/`) ? createGitClient()({ ws }) : ws.git;
  const argv = await correctSilentFailures(git, plan);
  if (!Array.isArray(argv)) return argv;
  const { stdout, stderr, exitCode } = await git.cli({
    argv, cwd: plan.cwd,
    env: {
      GIT_AUTHOR_NAME: who.author.name, GIT_AUTHOR_EMAIL: who.author.email,
      GIT_COMMITTER_NAME: who.committer.name, GIT_COMMITTER_EMAIL: who.committer.email,
    },
  });
  if (exitCode === 0) await deleteRemoved(ws.fs, plan);
  const advice = 'Ask for less, such as with -n or a narrower path.';
  return { stdout: clipOutput(stdout, advice), stderr: clipOutput(stderr, advice), exitCode };
}
