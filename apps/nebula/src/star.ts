/**
 * Star — singleton per star (e.g., instanceName = "acme.app.tenant-a")
 *
 * Owns a DAG tree for organizing resources and controlling access, and a
 * temporal resource store — both inside the composed
 * {@link Resources} plane (ADR-007 — composition, not reimplementation), which the
 * Galaxy composes the same way. The plane owns the op, the ontology it validates
 * against and the one version rule; the Star keeps only where its ontology comes from
 * (its parent Galaxy's current row for it, asked by fire-back).
 *
 * **Two doors.** `@mesh() get resources` returns the plane's request surface, whose
 * members derive the caller's own address and check each op; the Star has no per-op
 * entries of its own. `@mesh() get chats` opens a chat of the app's.
 */

import { mesh, toRecordedClaims } from '@lumenize/mesh';
import type { AuthClaims } from '@lumenize/mesh/auth';
import { debug } from '@lumenize/debug';
import { ScopedMeshDO } from '@lumenize/mesh';
import { Resources } from '@lumenize/resources';
import type { OntologySource, ResourcesHost, ResourcesRequests, ResourcesResults, SyncPageFigures } from '@lumenize/resources';
import type { Galaxy } from './galaxy';
import { appOfStar, chatsNodeOf, openChat } from './app-chats';
import { removeScopeFiles } from './files';

export class Star extends ScopedMeshDO implements ResourcesHost {
  #resources!: Resources

  onStart() {
    // Construction is observable: `ctx.id.name`, since `onStart` runs before any identity is
    // stamped. A route that refuses a binding before routing proves itself by this never appearing.
    debug('nebula.Star.onStart').debug('started', { name: this.ctx.id.name })
    this.#resources = new Resources(this.ctx, () => this.lmz, this.#ontologySource(), undefined,
      { syncPage: () => this.syncPageFigures(), hostNode: chatsNodeOf(this.ctx.id.name!) })
  }

  /**
   * The figures a batch's pages use here where they differ from the plane's own, read at each
   * page: none on a running system. The baseline test app's Star answers smaller ones, so a test
   * can end a page on a handful of rows.
   */
  protected syncPageFigures(): SyncPageFigures | undefined {
    return undefined
  }

  /** Before a teardown wipes this Star, remove the files stored under its scope (`files.ts`). */
  protected override async beforeScopeTeardown(): Promise<void> {
    await removeScopeFiles(this.env.BLOBS, this.lmz.instanceName!);
  }

  /**
   * The Star's ontology source: its parent Galaxy's CURRENT row for this Star, asked by a call
   * whose answer lands at `resourcesResults.onOntologyPulled`, so `current()` answers `null` and
   * the op is told `checking`. The call rides the asking op's context — an upward call every
   * member has passage for — and asks for CURRENT, never for the version the op pinned: a Star
   * serves the version its Galaxy chooses for it (ADR-024), so a tab on an older bundle is told to
   * refresh rather than installed back onto.
   *
   * The `.dev` Star keys its validator bundle on its own name, and the Galaxy's other Stars share
   * one per version, keyed on the Galaxy. The `.dev` Star's row comes from a build that runs code a
   * chat collaborator can shape, a root `postcss.config.*` or a Tailwind `@plugin` module, so no
   * bundle it cached may ever be the one a tenant loads under the same version.
   */
  #ontologySource(): OntologySource {
    return {
      current: () => {
        this.lmz.call('GALAXY', this.galaxyId,
          this.ctn<Galaxy>().getCurrentOntology(),
          this.ctn<Star>().resourcesResults.onOntologyPulled());
        return null
      },
      bundleId: (version) => this.lmz.instanceName === `${this.galaxyId}.dev`
        ? `${this.lmz.instanceName}/${version}`
        : `${this.galaxyId}/${version}`,
      // The Galaxy above, as its own system principal, hands a Star the row it just landed.
      installer: () => `system:${this.galaxyId}`,
    }
  }

  // ─── Helpers ───────────────────────────────────────────────────────

  /**
   * Universe-scoped galaxy identifier — the first two dot-segments of Star's
   * instanceName (e.g. `acme.app.tenant-a` → `acme.app`). Both segments
   * together form a globally unique galaxy address: the leading segment is
   * the universe, the second is the galaxy slug, and identical galaxy slugs
   * in different universes produce different identifiers. Used as the
   * Galaxy DO instance name AND as the prefix of a tenant Star's Worker Loader
   * `bundleId` (`<universe.galaxy>/<version>`); the `.dev` Star keys on its own name.
   *
   * `protected` (historically so a subclass could reach it; the `DevStar` subclass
   * is gone now, so it's effectively Star-internal). A pure accessor over
   * `instanceName`, not dev logic — leaving it `protected` adds no misusable surface.
   */
  protected get galaxyId(): string {
    return appOfStar(this.lmz.instanceName!);
  }

  /**
   * The one `@mesh()` door onto the resource plane — its request surface, whose members derive
   * the caller's own address and check each op themselves. A getter, so a chain reads
   * `ctn<Star>().resources.transaction(…)`, the spelling `client.resources.*` already uses.
   */
  @mesh() // any member with passage: each member behind the door checks itself
  get resources(): ResourcesRequests {
    return this.#resources.requests
  }

  /**
   * What a page calls to open a chat: `open(others)` answers the orgTree node of the chat of its
   * caller and the people named, created where there is none (`app-chats.ts`). A Galaxy and a
   * Universe have no such getter, so the call is refused there.
   */
  @mesh() // any member with passage: `open` puts its caller in the chat it answers
  get chats(): { open(others: string[]): string } {
    return {
      open: (others) => openChat(this.lmz, this.#resources,
        toRecordedClaims(this.lmz.callContext.originAuth?.claims as unknown as AuthClaims), others),
    }
  }

  /**
   * The plane's response-leg surface — where a failed update's reaper, the node invite's facade
   * answer and this Star's ontology pull land. Deliberately NOT `@mesh()`: those answers arrive
   * locally or at the fire-back door, and neither checks for `@mesh()`. `@mesh()` would let any
   * caller with passage call `onOntologyPulled`, which checks no permission and installs whatever
   * row it is handed: a validator of their own, and an `onNewOntologyVersion` hook this Star runs
   * as its system principal.
   */
  get resourcesResults(): ResourcesResults {
    return this.#resources.results
  }
}
