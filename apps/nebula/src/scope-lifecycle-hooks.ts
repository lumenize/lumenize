/**
 * The scope lifecycle hooks Mesh's auth layer calls when a scope is deleted or created — `NebulaAuthFacade`
 * on a deletion or `createGalaxy`, and the auth router when a claim is accepted — the one module
 * that holds every `rawRpcStub` call `apps/nebula` makes (ADR-023's `@rawRpc()` bridge): a wipe
 * through `teardownScope()`, a galaxy's certificate wake through `orderCertificate()`, and a fresh
 * start for its agent's Profile through `reset()`.
 *
 * The auth layer decides WHICH scopes a deletion or a creation touches, and cannot name a Galaxy or a
 * Star (dependency direction), so it hands the targets here and this module wipes each one's Durable
 * Object through `ScopedMeshDO.teardownScope()`. None is a mesh method: `@mesh()` would let any admin wipe
 * a live app without deleting it.
 */
import { debug } from '@lumenize/debug';
import { rawRpcStub } from '@lumenize/mesh/raw-rpc';
import type { ScopeLifecycleHooks, ScopeTarget } from '@lumenize/mesh/auth';

/** The Durable Object binding each tier's scope lives at. */
const BINDING: Record<ScopeTarget['tier'], 'UNIVERSE' | 'GALAXY' | 'STAR'> = {
  universe: 'UNIVERSE', galaxy: 'GALAXY', star: 'STAR',
};

/**
 * Whether a teardown's rejection is the reset it ordered rather than a failure. `teardownScope()` ends in
 * `ctx.abort('scope-deleted')`, which rejects the in-flight call; the caller receives an Error whose
 * message is the abort's reason and whose `durableObjectReset` is `true`. Measured under
 * `wrangler dev` (recorded in this module's task file's build notes); any other rejection is a
 * teardown that did not finish.
 */
function isOrderedReset(err: unknown): boolean {
  return err instanceof Error && err.message === 'scope-deleted'
    && (err as { durableObjectReset?: unknown }).durableObjectReset === true;
}

/** What a new app's agent is called until the app's admin names it. */
const NEW_AGENT = { name: 'Agent' };

/**
 * Start the Profile of `app`'s agent over: named as a new app's is, or cleared for a deleted app.
 * A failure is logged and never thrown, as a teardown's is.
 */
async function resetAgent(app: string, cause: 'deletion' | 'creation', operationId: string): Promise<void> {
  const profileId = `agent:${app}`;
  try {
    await rawRpcStub('PROFILE', profileId).reset(cause === 'creation' ? NEW_AGENT : {});
  } catch (err) {
    debug('nebula.scope.teardown').error('agent profile reset failed', { profileId, cause, operationId, error: err });
  }
}

export const scopeLifecycleHooks: ScopeLifecycleHooks = {
  async teardown(targets, cause, operationId) {
    const log = debug('nebula.scope.teardown');
    // Each target on its own: one that fails is logged, naming it, and the rest still run. So does a
    // galaxy's agent, apart from its galaxy, whose teardown always rejects.
    const agents = targets.filter(({ tier }) => tier === 'galaxy')
      .map(({ instanceName }) => resetAgent(instanceName, cause, operationId));
    await Promise.all(targets.map(async ({ instanceName, tier }) => {
      try {
        await rawRpcStub(BINDING[tier], instanceName).teardownScope(cause, operationId);
        log.debug('torn down', { instanceName, tier, cause, operationId });
      } catch (err) {
        if (isOrderedReset(err)) {
          log.debug('reset as ordered', { instanceName, tier, cause, operationId });
          return;
        }
        log.error('teardown failed', { instanceName, tier, cause, operationId, error: err });
      }
    }));
    await Promise.all(agents);
  },

  // The Galaxy records the wake and orders from its own alarm, so this only reaches it; a failure
  // is logged naming the galaxy, and the next wake, or an already-accepted acceptance, retries it.
  async orderCertificate(galaxy, operationId) {
    try {
      await rawRpcStub('GALAXY', galaxy).orderCertificate(operationId);
    } catch (err) {
      debug('nebula.scope.certificate').error('certificate wake failed', { galaxy, operationId, error: err });
    }
  },
};
