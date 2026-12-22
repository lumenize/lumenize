/**
 * A branch of `lumenize/experiment-reference-fixture`, a public repo made for these scenarios, for
 * one run: made from `main`, committed to, and deleted. The run's own branch keeps two runs at once
 * from pulling each other's commits.
 *
 * GitHub's API makes each change with `GITHUB_FIXTURE_TOKEN`, a fine-grained token that may write
 * that repo's contents and nothing else. The model clones the repo's public address and never sees
 * the token.
 */
import { readDevVar } from './harness';

const REPO = 'lumenize/experiment-reference-fixture';

export interface FixtureBranch {
  /** The address a person would paste into the chat. */
  address: string;
  branch: string;
  /** Commit `content` at `path`, over whatever the branch holds there. */
  commit(path: string, content: string | Uint8Array): Promise<void>;
  /** Delete the branch. A failure is logged, so it never hides what failed the run. */
  remove(): Promise<void>;
}

export async function fixtureBranch(): Promise<FixtureBranch> {
  let token = '';
  try { token = readDevVar('GITHUB_FIXTURE_TOKEN'); } catch { /* absent, as empty is */ }
  if (!token) {
    throw new Error(`GITHUB_FIXTURE_TOKEN is missing from .dev.vars: a fine-grained GitHub token that may write the contents of ${REPO} (.dev.vars.example)`);
  }
  /** One call to GitHub's API. An error names the method, the path and the status, never the token. */
  const api = async <T>(method: string, path: string, body?: object, absentOk = false): Promise<T | undefined> => {
    const response = await fetch(`https://api.github.com/repos/${REPO}/${path}`, {
      method, signal: AbortSignal.timeout(30_000),
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'scenario-harness' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (absentOk && response.status === 404) return undefined;
    if (!response.ok) throw new Error(`GitHub answered ${response.status} to ${method} ${path}: ${(await response.text()).slice(0, 300)}`);
    return response.status === 204 ? undefined : await response.json() as T;
  };

  const branch = `run-${crypto.randomUUID().slice(0, 8)}`;
  const main = await api<{ object: { sha: string } }>('GET', 'git/ref/heads/main');
  await api('POST', 'git/refs', { ref: `refs/heads/${branch}`, sha: main!.object.sha });
  return {
    address: `https://github.com/${REPO}`,
    branch,
    commit: async (path, content) => {
      const held = await api<{ sha: string }>('GET', `contents/${path}?ref=${branch}`, undefined, true);
      await api('PUT', `contents/${path}`, {
        message: `${branch}: ${path}`, branch, content: Buffer.from(content).toString('base64'), ...(held ? { sha: held.sha } : {}),
      });
    },
    remove: async () => {
      await api('DELETE', `git/refs/heads/${branch}`).catch((e: Error) => console.error(`  the fixture's ${branch} was not deleted: ${e.message}`));
    },
  };
}
