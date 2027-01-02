/**
 * @lumenize/nebula/client — Studio's Node.js- and browser-safe surface.
 *
 * `StudioClient` and what Studio's chat reads: the chat constants and participant derivation. The
 * state of a running turn is `@lumenize/resources/turn-liveness`, everything a generated app's page
 * uses is `@lumenize/resources/client` (or `/frontend`), and the host grammar is `@lumenize/mesh/client`.
 *
 * The main `@lumenize/nebula` entry re-exports `Universe`, `Galaxy`, `Star` and the entrypoint,
 * which transitively import `cloudflare:workers` and fail outside Workers. This file leaves them out.
 */

// Studio's own Client: NebulaClient plus chat posts and picture uploads.
export { StudioClient } from './studio-client';
export type { StudioClientConfig } from './studio-client';

// What a page shows for a scope and for any stored picture: a name or the slug, and a picture only
// when it is a path the picture route returned. Pure.
export { aboutDisplay, type AboutDisplay } from './about-display';
export { picturePath } from '@lumenize/resources/client';

// Scope-deletion wire types — re-exported so Studio, which depends on `@lumenize/nebula`, can type
// the confirm screen against the SHARED shape instead of hand-copying it. A hand-copy silently
// rots: `nebula-studio-ui` has no `vue-tsc` and is the sole `SKIP_PACKAGES` entry, so a field
// rename there surfaces only as a runtime TypeError.
export type {
  AffectedScope, ScopeDeletionBlocker, ScopeDeletionAffectedUsers, ScopeDeletionPlan,
} from '@lumenize/mesh/auth';

// Chat identity + the platform chat-ontology version label (pure strings — the value a
// chat client sends as its `ontologyVersion`).
export { CHAT_NODE_ID, MESSAGES_NODE_ID, ROUNDS_NODE_ID, AGENTS_FILES_NODE_ID, COLLABORATOR_GRANTS, CHAT_MESSAGE_ONTOLOGY_VERSION } from './chat-constants';
export type { MessageSnapshot, TurnSummary } from './chat-constants';
export { thoughtProcess } from './thought-process';

// Participant derivation — display identity from the stamped `meta.recordedClaims`
// (author from `sub`, kind from whether that subject is the agent). Pure.
export { deriveKind, deriveParticipants, waitingPosts } from '@lumenize/resources/client';
export type { ParticipantKind, ParticipantRef, ThreadMessage } from '@lumenize/resources/client';
export { toolCallMarks, roundsOf, TURN_SUMMARIES, SERVED_BUILDS, turnCalls, postAnswered, messageByline, answersLine, peopleInStudio } from './participants';
export type { ToolCallMark, TurnCall } from './participants';
export {
  decidePreviewFrame, LANDING_ECHO_MS, BUTTON_ECHO_MS, LOAD_SILENCE_MS,
  type PreviewFrameState, type PreviewFrameEvent, type PreviewFrameAction, type PendingRequest,
} from './preview-frame';
// The cast an app's `docs/personas.md` names, and how Studio carries a run request to a tab.
export { parseCast, type CastEntry } from './cast';
export { TabRunner, ME_TAB, TAB_RUN_BOUND_MS, NO_SESSION_RETRY_MS, type TabPort, type TabMessage } from './tab-runner';
