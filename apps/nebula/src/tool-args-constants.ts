/**
 * The SOURCE + bundle id of each agent's tool-args validator, Studio's and an app's — a Node-safe
 * LEAF (no imports at all), shared by `codegen-loop.ts` and `app-agent.ts` (the tool surfaces) and
 * `scripts/gen-validator-seeds.ts` (which compiles them to the committed validator
 * literal under tsx) without either dragging the other's graph. The
 * `chat-constants.ts` / `chat-ontology.ts` split is the precedent.
 */

/** The arguments of the tools both agents have (`resource-tools.ts`). */
const RESOURCE_TOOL_ARGS_TYPES = `interface ReadResourceArgs { id: string; offset?: number; }
interface QueryResourcesArgs { typeName: string; nodeId: string; filter?: Record<string, any>; allowScan?: boolean; deleted?: boolean; cursor?: string; }
type ResourceOp =
  | { op: 'create'; typeName: string; nodeId: string; value: Record<string, any> }
  | { op: 'update'; ifUnchangedSince: string; value: Record<string, any> }
  | { op: 'move'; ifUnchangedSince: string; nodeId: string }
  | { op: 'delete'; ifUnchangedSince: string }
  | { op: 'undelete'; ifUnchangedSince: string; value?: Record<string, any> };
interface WriteResourcesArgs { ops: Record<string, ResourceOp>; }
`;

/** Tool-arg TS types — the ADR-001 source of truth for runtime validation. Compiled to
 *  a typia validator by `scripts/gen-validator-seeds.ts` and committed as
 *  `validator-seeds.ts`'s `TOOL_ARGS_VALIDATOR_MODULE` — never compiled at runtime.
 *  `BuildArgs.preview` is the model's call on the `.dev` preview: a build lands by default
 *  only when it has no type findings, `true` lands one whose findings the model judges
 *  harmless, `false` holds a clean one back, and a build not previewed is served nowhere
 *  (never landing when the bundle failed — no `dist` exists). `EditFileArgs`
 *  names one span: `anchor` must occur exactly once. No loop tool names a post: each runs
 *  under the claims recorded on the post its turn took up, and the model cannot choose another.
 *  `TakeUpArgs` is a decision's pick. `MarkCompleteArgs.message` is the message everyone in the
 *  chat reads, an argument because a model fills a required argument and may leave out text beside
 *  a call, and `answers` the posts that message answers. ⚠️ The facet is `createValidate`,
 *  which IGNORES excess keys — `toolArgsError` refuses them by name against
 *  the tool's declared properties, so a stale `publish` key cannot be silently dropped. */
export const TOOL_ARGS_TYPES = `
interface WriteFileArgs { path: string; content: string; }
interface ReadFileArgs { path: string; offset?: number; }
interface EditFileArgs { path: string; anchor: string; replacement: string; }
interface BuildArgs { preview?: boolean; }
interface MarkCompleteArgs { message: string; answers?: string[]; }
interface TakeUpArgs { postId: string; }
interface InviteArgs { email: string; scopeAdmin?: boolean; }
interface SetAgentProfileArgs { name?: string; pictureId?: string; }
interface RunInTabArgs { tab: string; code: string; }
interface ReadAttachmentArgs { id: string; }
interface KeepAttachmentArgs { id: string; path: string; }
interface GitArgs { args: string[]; }
interface ListFilesArgs { path: string; }
interface GrepArgs { pattern: string; path: string; regex?: boolean; ignoreCase?: boolean; limit?: number; }
interface RemoveReferenceArgs { name: string; }
${RESOURCE_TOOL_ARGS_TYPES}`;

/**
 * Stable Worker-Loader bundle id for the tool-args validator facet. The tool surface is
 * identical across tenants (not tenant data), so a shared id is correct — same
 * validator, shared cache (durable-objects.md Worker Loader cache).
 *
 * ⚠️ Any change to {@link TOOL_ARGS_TYPES} changes the emitted module, and this id MUST
 * bump with it: `getParserValidatorFacet` caches by id, so a changed module under a
 * reused id serves the STALE validator — and nothing catches a stale id the way the
 * generator's `--check` catches a stale literal. v4: `read_file` + `edit_file` joined,
 * `BuildArgs.publish` became `preview` (2026-09-05). v5: each loop tool's optional `postId`,
 * `take_up`, and `mark_complete`'s `answers` (2026-11-11). v6: `invite` joined (2026-11-11).
 * v7: the loop tools lost `postId` (2026-11-12). v8: `run_in_tab` joined (2026-11-14).
 * v10: `read_attachment` and `keep_attachment` joined (2026-12-21). v11: `git` joined (2026-12-21).
 * v12: `list_files`, `grep` and `remove_reference` joined, and `read_file` gained `offset` (2026-12-21).
 * v13: `read_resource`, `query_resources` and `write_resources` joined (2026-12-23).
 * v14: `set_agent_profile` joined (2026-12-23).
 */
export const TOOL_ARGS_BUNDLE_ID = 'nebula-devstudio-tool-args-v14';

/** The arguments of the tools an app's agent has (`APP_AGENT_TOOLS`), compiled as
 *  {@link TOOL_ARGS_TYPES} is, to a module of its own. */
export const APP_AGENT_TOOL_ARGS_TYPES = `
interface OpenFileArgs { path: string; offset?: number; }
interface CreateNodeArgs { parentNodeId: string; slug: string; label: string; }
interface GrantArgs { nodeId: string; sub: string; permission: 'read' | 'write' | 'admin'; }
interface RevokeArgs { nodeId: string; sub: string; }
interface FindPeopleArgs { name?: string; }
interface OpenChatArgs { people: string[]; text: string; }
interface InviteArgs { email: string; }
interface ReadAttachmentArgs { resourceId: string; validFrom: string; fileId: string; }
interface EditNotesArgs { anchor?: string; replacement: string; }
${RESOURCE_TOOL_ARGS_TYPES}`;

/** The bundle id of the validator made from {@link APP_AGENT_TOOL_ARGS_TYPES}, which MUST bump
 *  with it, as {@link TOOL_ARGS_BUNDLE_ID} must with Studio's. v2: `open_file`, `create_node`,
 *  `grant` and `revoke` joined (2026-12-23). v3: `find_people` and `open_chat` joined (2026-12-23).
 *  v4: `invite` and `read_attachment` joined (2026-12-23). v5: `edit_notes` joined (2026-12-23). */
export const APP_AGENT_TOOL_ARGS_BUNDLE_ID = 'nebula-app-agent-tool-args-v5';
