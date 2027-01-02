import { DurableObject } from 'cloudflare:workers';

const VALIDATOR = `import { DurableObject } from 'cloudflare:workers';
export class Validator extends DurableObject { parse(value) { return { valid: true, value }; } }`;

/** One object with a box and a facet, driven as a Galaxy drives its own. RESULTS.md says what each run shows. */
export class Host extends DurableObject {
  #facet() {
    return this.ctx.facets.get('validator', async () => ({
      class: this.env.LOADER.get('validator', async () => ({
        compatibilityDate: '2026-10-01', mainModule: 'v.js', modules: { 'v.js': VALIDATOR }, globalOutbound: null,
      })).getDurableObjectClass('Validator'),
    }));
  }

  async #call() {
    const began = Date.now();
    try { await this.#facet().parse(1); return `ok in ${Date.now() - began} ms`; }
    catch (e) { return `${e} durableObjectReset=${e.durableObjectReset}`; }
  }

  /**
   * The facet is used once and then left idle, so `workerd` drops it at 10 s. The box's `destroy`
   * begins at `destroyAt` ms, and the facet is asked for again at 10.5 s.
   */
  async run({ destroyAt, boxFirst, letGo }) {
    const said = [], box = this.ctx.container, wait = (ms) => scheduler.wait(ms);
    if (box.running) { await box.destroy(); await wait(500); }
    if (boxFirst) { box.start({ enableInternet: false }); await wait(2500); }
    said.push(`the facet begins, box running=${box.running}: ${await this.#call()}`);
    const began = Date.now(), at = async (ms) => { while (Date.now() - began < ms) await wait(10); };
    if (!boxFirst) box.start({ enableInternet: false });
    await at(destroyAt);
    if (letGo) this.ctx.facets.abort('validator', Object.assign(new Error('let go'), { durableObjectReset: true }));
    await box.destroy();
    said.push(`the box was gone at ${Date.now() - began} ms`);
    await at(10_500);
    said.push(`the facet again: ${await this.#call()}`);
    box.start({ enableInternet: false });
    said.push(`the next box: ${await Promise.race([box.monitor().then(() => 'exited', String), wait(3000).then(() => `running=${box.running}`)])}`);
    await box.destroy().catch(() => {});
    return said;
  }
}

export default {
  async fetch(request, env) {
    const q = new URL(request.url).searchParams;
    const how = { destroyAt: Number(q.get('destroyAt') ?? 9400), boxFirst: q.get('boxFirst') !== '0', letGo: q.get('letGo') === '1' };
    const said = await env.HOST.get(env.HOST.idFromName(JSON.stringify(how))).run(how);
    return new Response([JSON.stringify(how), ...said].join('\n') + '\n');
  },
};
