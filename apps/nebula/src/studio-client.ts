import { NebulaClient, type NebulaClientConfig, type _File } from '@lumenize/resources/client';
import { mesh, InvalidArgumentError, LoginRequiredError } from '@lumenize/mesh/client';
import type { RunAnswer } from '@lumenize/resources/frontend';
import type { CastEntry } from './cast';
import { MESSAGES_NODE_ID } from './chat-constants';
import type { Galaxy } from './galaxy';

/** What a {@link StudioClient} is built with: a `NebulaClient`'s config, with nothing added. */
export type StudioClientConfig = NebulaClientConfig;

/** The `name` of the Error a {@link StudioClient} answers `runInTab` with when it shows no preview. */
export const NO_PREVIEW_ERROR = 'NoPreviewError';

/**
 * Studio's own Client: a {@link NebulaClient} plus what only Studio does — post to the build
 * thread and upload a profile picture. A build that lands reaches Studio as a `ServedBuild` on the
 * chat, which every Studio on the app subscribes to through the ordinary query, so this class
 * hears no push of its own.
 *
 * It lives in `apps/nebula` rather than beside `NebulaClient` because posting is Nebula's chat:
 * it writes a `_ChatMessage` at `MESSAGES_NODE_ID`, which `@lumenize/resources`
 * may not import (`mesh.md` § *Package dependency direction*). Studio gets one from the same
 * factory a generated app calls, by passing the class: `createNebulaClient({ Client: StudioClient, … })`.
 */
export class StudioClient extends NebulaClient {
  /** The page this client was built for; `undefined` when the browser auto-detected it, and an
   *  upload then falls back to the current origin. */
  #baseUrl?: string;
  /** How this Studio runs code in one of its preview tabs, set by the page that holds the frames. */
  #runInTab?: (tab: string, code: string) => Promise<RunAnswer>;

  constructor(config: StudioClientConfig) {
    super(config);
    this.#baseUrl = config.baseUrl;
  }

  /**
   * The cast the app's `docs/personas.md` names: each persona's slug and name, which Studio's
   * preview turns into a tab per persona. Read at the chat floor, as everyone who sees the tabs is
   * there; an app whose file names no cast answers an empty list. It asks the mesh node hosting
   * this page, which is a Galaxy wherever Studio is served; any other host refuses the call.
   */
  async readCast(): Promise<CastEntry[]> {
    return await this.callOwnMeshNode<CastEntry[]>(this.ctn<Galaxy>().readCast(), { idempotent: true });
  }

  /**
   * The name this person typed on the signup form for this page's own scope, or for the app `app`,
   * until that scope has one, and `undefined` otherwise. A page saves it as the person's own write
   * before it asks anyone for a name.
   */
  async heldName(app?: string): Promise<string | undefined> {
    const asked = this.ctn<Galaxy>().resources.heldName();
    return await (app === undefined
      ? this.callOwnMeshNode<string | undefined>(asked, { idempotent: true })
      : this.lmz.callAsync<string | undefined>('GALAXY', app, asked, { idempotent: true }));
  }

  /** Say how this Studio runs code in a preview tab. The page holding the frames calls it once. */
  setRunInTab(handler: (tab: string, code: string) => Promise<RunAnswer>): void {
    this.#runInTab = handler;
  }

  /**
   * Run `code` in one of this Studio's preview tabs and answer with what the page said. The
   * Galaxy calls it for the agent's `run_in_tab`, on a Studio tab of the person whose post the
   * call names, so the code runs with that person's own session, or a persona's they opened.
   *
   * `@mesh()`-decorated because a node calls it. No other Client can: a Client refuses a call whose
   * last hop is a Client (`MeshClient.onBeforeCall`). It throws, which the Galaxy hears as the
   * call's failure, when this Studio has no preview or the tab does not answer in time.
   */
  @mesh()
  runInTab(tab: string, code: string): Promise<RunAnswer> {
    if (!this.#runInTab) {
      // Named, so the Galaxy can pass this client over for the person's next tab: a script's
      // client, or one made by `impersonate()`, shows no preview, and ran nothing.
      throw Object.assign(new Error('This Studio tab is not showing a preview, so it has no tab to run code in'), { name: NO_PREVIEW_ERROR });
    }
    return this.#runInTab(tab, code);
  }

  /**
   * Upload a picture, a profile's or an account's or app's, and return the path it is served at.
   *
   * Upload ONLY, on purpose: the caller then writes the path where the picture belongs, into the
   * Profile with {@link NebulaClient.patchMyProfile}, or into an `_About` with an update, each of which
   * checks its own writer (App.vue does both). Two steps rather than one keep each write on the
   * path that already authorizes it, instead of widening the auth Worker's seam.
   * The bearer never leaves the client (`authedFetch`); the server derives WHOSE picture from the
   * verified claims and sniffs the bytes — the Content-Type sent here is a courtesy.
   *
   * Rejects by what the server said (ADR-026): `InvalidArgumentError` for a 400, 403, 413 or 415,
   * carrying the server's message and its code, such as `too_large`; `LoginRequiredError` for a 401
   * after a fresh token; an `Error` carrying `status` and `retryable: true` for a 429 or a 5xx, and
   * `status` alone for any other; `NetworkError` when no response came.
   */
  async uploadPicture(image: Blob): Promise<string> {
    const base = this.#baseUrl ?? (typeof window !== 'undefined' ? window.location.origin : '');
    const res = await this.authedFetch(`${base}/pictures`, {
      method: 'PUT', body: image, headers: image.type ? { 'content-type': image.type } : {},
    });
    if (!res.ok) throw await uploadRefusal(res);
    return ((await res.json()) as { url: string }).url;
  }

  /**
   * Post to the build thread — a single atomic create on the data plane
   * of the mesh node hosting this page, the app's Galaxy. The committed post IS the codegen trigger:
   * the Galaxy's commit hook starts the turn under the poster's own authority, and the reply
   * arrives on the subscription to the chat's posts.
   *
   * ⚠️ Writes NO identity fields: attribution comes entirely from the server-stamped
   * `meta.recordedClaims` (`sub` + `profileId` from the writer's verified JWT), which is what makes
   * author spoofing impossible — a client-written `author`/`role` would be a second, forgeable
   * source of truth. Returns the client-minted id of the post (idempotency, ADR-010), which the
   * agent's reply names in its `answers`. A post the host
   * refuses, such as one by a person with no `write` at the messages node, rejects with
   * `TransactionRefusedError` carrying the op's fate. `attachments` are the `_File` values
   * `files.upload` resolved with, each upload already finished, since the post names bytes the
   * Worker must hold.
   */
  async postUserMessage(content: string, attachments?: _File[]): Promise<string> {
    const messageId = crypto.randomUUID();
    // An ordinary transaction: a stale answer is decided where every write's is (ADR-024), and a
    // refusal rejects with `TransactionRefusedError` (ADR-026).
    await this.resources.transaction({
      [messageId]: {
        op: 'create', typeName: '_ChatMessage', nodeId: MESSAGES_NODE_ID,
        value: { content, ...(attachments?.length ? { attachments } : {}) },
      },
    });
    return messageId;
  }
}

/** The Error a refused picture upload rejects with, read from the server's answer. */
async function uploadRefusal(res: Response): Promise<Error> {
  const body = await res.json().catch(() => ({})) as { error?: string; error_description?: string };
  const message = body.error_description ?? `picture upload failed (${res.status})`;
  if ([400, 403, 413, 415].includes(res.status)) {
    return new InvalidArgumentError(message, body.error === undefined ? undefined : { code: body.error });
  }
  if (res.status === 401) return new LoginRequiredError(message, 401, body.error ?? 'unauthorized');
  // Plain: an answer the upload does not name, which a page tells apart by `status`.
  return Object.assign(new Error(message), res.status === 429 || res.status >= 500
    ? { status: res.status, retryable: true as const }
    : { status: res.status });
}
