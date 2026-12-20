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

  async clone(url: string, depth: number): Promise<Record<string, unknown>> {
    const started = Date.now();
    try {
      await this.#ws.git.clone({ url, dir: DIR, depth });
    } catch (e) {
      return { ok: false, phase: 'clone', ms: Date.now() - started, error: String(e).slice(0, 500) };
    }
    const cloneMs = Date.now() - started;
    return { ok: true, cloneMs, ...(await this.#report()), totalMs: Date.now() - started };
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
        return Response.json(await stub.clone(`https://github.com/${repo}.git`, depth));
      }
      if (u.pathname === '/pull') return Response.json(await stub.pull());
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
