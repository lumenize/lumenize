/**
 * What a Star loads to run an app's `onNewOntologyVersion` hook: the platform's class, as the
 * source the Worker Loader takes, and the bounds a run keeps to. The app's code arrives as the
 * row's `indexBundle`, loaded beside the class as `app.js`, so every Star runs the class that is
 * deployed whatever version it installs.
 */
import type { DurableObject } from 'cloudflare:workers';

/** The facet every run loads under, one name for every version. Deleting it before a run clears
 *  whatever an earlier run left in its database, one an eviction cut off included, and deleting it
 *  when a run settles stops any code the run left behind. */
export const HOOK_FACET_NAME = 'ontology-hook';

/** The CPU a run may spend. A facet runs on its Star's machine, so a hook that spins without
 *  awaiting holds the Star until this limit throws inside the facet: 3.2 to 3.7 s of wall clock,
 *  measured deployed (`experiments/facet-callback/RESULTS.md`). */
export const HOOK_CPU_MS = 1_000;

/** The wall-clock bound on a run, as on an ask. A run that outlasts it is treated as a throw. It
 *  is a timer, so it ends a run that awaits, never one that spins. */
export const HOOK_BOUND_MS = 10_000;

/** The facet's class as `facets.get` types it. `run` answers the name of each call the hook left
 *  in flight when it returned, or started from a callback afterwards, which `run` waited for. */
export interface OntologyHookHost extends DurableObject {
  run(context: unknown): Promise<string[]>;
}

/**
 * The platform's class, `OntologyHookHost`. `run` awaits what the context hands the hook and
 * passes it to the app's `onNewOntologyVersion`, when `app.js` exports one as a function. It wraps
 * `resources` and `orgTree`, and the pair `at` answers, so it counts each call until the call
 * settles, and the hook still gets the call's own Promise. When the hook returns, `run` waits until no call is in flight, a call a
 * callback makes when another answers included, and resolves with the names of the calls it waited
 * for. A throw from the hook rejects at once. Written as source, not built from a function's
 * `toString()`, since the Worker's bundler may wrap a nested function in a helper the facet lacks.
 */
export const HOOK_HOST_SOURCE = `
import { DurableObject } from 'cloudflare:workers';
import * as app from './app.js';

export class OntologyHookHost extends DurableObject {
  async run(context) {
    const hook = app.onNewOntologyVersion;
    if (typeof hook !== 'function') return [];
    const [resources, orgTree, rootNodeId] = await Promise.all([context.resources, context.orgTree, context.rootNodeId]);
    const inFlight = new Map();
    let next = 0;
    let returned = false;
    const waited = [];
    let wake = () => {};
    const counted = (stub) => new Proxy(stub, {
      get(target, name) {
        if (typeof name !== 'string' || name === 'then') return undefined;
        return (...args) => {
          const call = target[name](...args);
          const id = next++;
          inFlight.set(id, name);
          if (returned) waited.push(name);
          const settled = () => { inFlight.delete(id); wake(); };
          Promise.resolve(call).then(settled, settled);
          return call;
        };
      },
    });
    // Another mesh node's pair is reached by pipelining on the one call that names it, so a hook
    // writes at(target).orgTree.getState() as a page does, and each call is counted as its own are.
    const at = (target) => {
      const node = context.at(target);
      return { resources: counted(node.resources), orgTree: counted(node.orgTree) };
    };
    await hook({ resources: counted(resources), orgTree: counted(orgTree), rootNodeId, at });
    returned = true;
    waited.push(...inFlight.values());
    for (;;) {
      if (inFlight.size === 0) {
        // A callback a settled call set off runs before the next macrotask, so a call it makes is
        // counted by then.
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (inFlight.size === 0) return waited;
      }
      await new Promise((resolve) => { wake = resolve; });
    }
  }
}
`;
