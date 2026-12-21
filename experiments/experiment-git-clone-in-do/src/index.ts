// Spike for roadmap row RM373. One Durable Object per run clones a public repo into its own
// SQLite storage with the git client a Galaxy already uses, then reports what arrived.
import { DurableObject } from 'cloudflare:workers';
import { Workspace } from '@cloudflare/computer';
import { createGitClient } from '@cloudflare/computer/git';

type Env = { CLONER: DurableObjectNamespace<ClonerDO> };

const DIR = '/spec';
const PICTURE = /\.(png|jpe?g|gif|webp|svg)$/i;

export class ClonerDO extends DurableObject<Env> {
  #ws = new Workspace({
    storage: this.ctx.storage,
    git: createGitClient(),
    defaultGitIdentity: { name: 'Experiment', email: 'experiment@example.test' },
    output: false,
  });

  async #walk(dir: string, out: { files: number; bytes: number; pictures: number; pictureBytes: number; markdown: number; biggest: { path: string; size: number }; firstPicture?: string }): Promise<void> {
    for (let offset = 0; ; offset += 500) {
      const page = await this.#ws.fs.readdir(dir, { limit: 500, offset });
      for (const e of page) {
        const path = `${dir}/${e.name}`;
        if (e.isDirectory) {
          if (e.name !== '.git') await this.#walk(path, out);
          continue;
        }
        out.files++;
        out.bytes += e.size;
        if (e.size > out.biggest.size) out.biggest = { path, size: e.size };
        if (/\.mdx?$/i.test(e.name)) out.markdown++;
        if (PICTURE.test(e.name)) {
          out.pictures++;
          out.pictureBytes += e.size;
          out.firstPicture ??= path;
        }
      }
      if (page.length < 500) return;
    }
  }

  async #report(): Promise<Record<string, unknown>> {
    const out = { files: 0, bytes: 0, pictures: 0, pictureBytes: 0, markdown: 0, biggest: { path: '', size: 0 } } as Parameters<ClonerDO['#walk']>[1];
    await this.#walk(DIR, out);
    let pictureMagic: string | undefined;
    if (out.firstPicture) {
      const reader = (await this.#ws.fs.readFile(out.firstPicture)).getReader();
      const { value } = await reader.read();
      await reader.cancel();
      pictureMagic = [...(value ?? new Uint8Array()).slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join(' ');
    }
    return { ...out, pictureMagic, databaseBytes: this.ctx.storage.sql.databaseSize };
  }

  async clone(url: string, depth: number, ref?: string): Promise<Record<string, unknown>> {
    const started = Date.now();
    try {
      await this.#ws.git.clone({ url, dir: DIR, depth, ...(ref ? { ref } : {}) });
    } catch (e) {
      return { ok: false, phase: 'clone', ms: Date.now() - started, error: String(e).slice(0, 500) };
    }
    const cloneMs = Date.now() - started;
    const head = (await this.#ws.git.log({ dir: DIR, depth: 1 }))[0]?.oid;
    return { ok: true, cloneMs, head, ...(await this.#report()), totalMs: Date.now() - started };
  }

  async pull(): Promise<Record<string, unknown>> {
    const started = Date.now();
    try {
      await this.#ws.git.pull({ dir: DIR, fastForwardOnly: true, singleBranch: true });
    } catch (e) {
      return { ok: false, phase: 'pull', ms: Date.now() - started, error: String(e).slice(0, 500) };
    }
    return { ok: true, pullMs: Date.now() - started, ...(await this.#report()) };
  }

  /** Clone the default branch at depth 1, fetch `to` at depth 1, set the folder to it, then list what
   *  changed. `clone` takes a branch only as its `ref`, so the second commit is the older one here. */
  async shallowDiff(url: string, to: string): Promise<Record<string, unknown>> {
    const git = this.#ws.git;
    let phase = 'clone';
    try {
      await git.clone({ url, dir: DIR, depth: 1 });
      const before = (await git.log({ dir: DIR, depth: 1 }))[0]?.oid;
      phase = 'fetch';
      const fetched = await git.fetch({ dir: DIR, remote: 'origin', remoteRef: to, depth: 1, singleBranch: true });
      const head = fetched.fetchHead;
      if (!before || !head) return { ok: false, phase, before, fetched };
      phase = 'reset';
      await git.reset({ dir: DIR, hard: true, ref: head });
      const after = (await git.log({ dir: DIR, depth: 1 }))[0]?.oid;
      phase = 'diff';
      const changed = await git.diffSummary({ dir: DIR, ref: before, to: head });
      const count = (status: string) => changed.filter((c) => c.status === status).length;
      phase = 'status';
      const dirty = (await git.status({ dir: DIR })).length;
      return { ok: true, before, head, after, added: count('A'), modified: count('M'), deleted: count('D'), sample: changed.slice(0, 8), dirty, databaseBytes: this.ctx.storage.sql.databaseSize };
    } catch (e) {
      return { ok: false, phase, error: String(e).slice(0, 500) };
    }
  }

  /** Run one git command line, as a Galaxy's `git` tool would. */
  async cli(argv: string[], cwd: string): Promise<Record<string, unknown>> {
    try {
      await this.#ws.fs.mkdir(cwd, { recursive: true });
      const r = await this.#ws.git.cli({ argv, cwd });
      return { argv, cwd, exitCode: r.exitCode, stdout: r.stdout.slice(0, 2000), stderr: r.stderr.slice(0, 1000) };
    } catch (e) {
      return { argv, cwd, threw: String(e).slice(0, 500) };
    }
  }

  /** Search files under a folder, as a Galaxy's `search_files` tool would. */
  async grep(pattern: string, path: string, regex: boolean): Promise<Record<string, unknown>> {
    const t0 = Date.now();
    try {
      const matches = await this.#ws.fs.grep(pattern, path, { regex, limit: 50 });
      return { pattern, path, ms: Date.now() - t0, count: matches.length, matches: matches.slice(0, 20) };
    } catch (e) {
      return { pattern, path, threw: String(e).slice(0, 500) };
    }
  }

  async wipe(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const u = new URL(request.url);
    const name = u.searchParams.get('name');
    if (!name) return new Response('name required', { status: 400 });
    const stub = env.CLONER.getByName(name);
    try {
      if (u.pathname === '/clone') {
        const repo = u.searchParams.get('repo');
        if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return new Response('repo=owner/name required', { status: 400 });
        const depth = Number(u.searchParams.get('depth') ?? '1');
        return Response.json(await stub.clone(`https://github.com/${repo}.git`, depth, u.searchParams.get('ref') ?? undefined));
      }
      if (u.pathname === '/pull') return Response.json(await stub.pull());
      if (u.pathname === '/cli') {
        const argv = JSON.parse(u.searchParams.get('argv') ?? '[]') as string[];
        return Response.json(await stub.cli(argv, u.searchParams.get('cwd') ?? '/references'));
      }
      if (u.pathname === '/grep') {
        return Response.json(await stub.grep(u.searchParams.get('pattern') ?? '', u.searchParams.get('path') ?? '/references', u.searchParams.get('regex') === '1'));
      }
      if (u.pathname === '/shallowdiff') {
        const repo = u.searchParams.get('repo');
        const to = u.searchParams.get('to');
        if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo) || !to) return new Response('repo and to required', { status: 400 });
        return Response.json(await stub.shallowDiff(`https://github.com/${repo}.git`, to));
      }
      if (u.pathname === '/wipe') {
        await stub.wipe();
        return Response.json({ ok: true });
      }
    } catch (e) {
      return Response.json({ ok: false, phase: 'call', error: String(e).slice(0, 500) });
    }
    return new Response('not found', { status: 404 });
  },
};
