/**
 * Universe — singleton per universe (e.g., instanceName = "acme"): an account.
 *
 * Composes the {@link Resources} plane, as the Galaxy and the Star do (ADR-007), so an account
 * has an org tree, with the `about` node the plane creates in every tree and the account's
 * `_About` on it. Its ontology is the chat ontology's row, the one the Galaxy runs, so Studio's
 * Client sends the same version from the account's page as from an app's (ADR-024). Every
 * ontology carries the platform's types, `_About` among them, and nothing on a Universe creates
 * the chat's types.
 *
 * **One door.** `@mesh() get resources` returns the plane's request surface whole, and each member
 * checks itself: `resetDevData` refuses any host but a `.dev` Star, a Client's
 * `installOntologyVersion` is refused as it is at a Galaxy, and `invite` makes a member of the
 * account who holds what an admin granted them and no dominion.
 */

import { mesh } from '@lumenize/mesh';
import { debug } from '@lumenize/debug';
import { ScopedMeshDO, requireDominionHere } from '@lumenize/mesh';
import { Resources } from '@lumenize/resources';
import type { ResourcesHost, ResourcesRequests, ResourcesResults } from '@lumenize/resources';
import { chatOntologySeedRow } from './chat-ontology';

export class Universe extends ScopedMeshDO implements ResourcesHost {
  #resources!: Resources;

  override onStart(): void {
    // Construction is observable: `ctx.id.name`, since `onStart` runs before any identity is stamped.
    debug('nebula.Universe.onStart').debug('started', { name: this.ctx.id.name });
    this.#resources = new Resources(this.ctx, () => this.lmz, {
      current: () => chatOntologySeedRow(),
      bundleId: (version) => `${this.lmz.instanceName ?? this.ctx.id.name}/chat/${version}`,
      // The chat ontology changes only with a deploy, so nobody hands the Universe a row.
      installer: () => undefined,
    });
    try { this.#resources.installedOntology(); } catch (error) {
      debug('nebula.Universe.onStart').error('chat ontology install failed', { name: this.ctx.id.name, error });
    }
  }

  /**
   * The one `@mesh()` door onto the resource plane — its request surface, whose members derive the
   * caller's own address and check each op themselves.
   */
  @mesh() // any caller with passage: each member behind the door checks itself
  get resources(): ResourcesRequests {
    return this.#resources.requests;
  }

  /**
   * The plane's response-leg surface, where a failed update's reaper and the node invite's facade
   * answer land. Deliberately NOT `@mesh()`: those answers arrive locally or at the fire-back door,
   * and neither checks for `@mesh()`. Its `onOntologyPulled` installs whatever row it is handed, so
   * `@mesh()` would let any caller with passage load a validator of their own onto this Universe.
   */
  get resourcesResults(): ResourcesResults {
    return this.#resources.results;
  }

  @mesh(requireDominionHere) // a descendant's member is refused: dominion never flows up
  setUniverseConfig(key: string, value: unknown) {
    const config = this.ctx.storage.kv.get<Record<string, unknown>>('config') ?? {};
    config[key] = value;
    this.ctx.storage.kv.put('config', config);
  }

  @mesh() // open to a descendant's member: shared universe config, read-only
  getUniverseConfig(): Record<string, unknown> {
    return this.ctx.storage.kv.get<Record<string, unknown>>('config') ?? {};
  }
}
