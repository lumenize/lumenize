/**
 * @lumenize/nebula/client — Studio's Node.js- and browser-safe surface.
 *
 * `StudioClient` and what Studio's chat reads: the chat constants, participant derivation and the
 * turn-liveness reducer. Everything a generated app's page uses is `@lumenize/resources/client`
 * (or `/frontend`), and the host grammar is `@lumenize/mesh/client`.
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
export { picturePath } from './picture-path';

// Scope-deletion wire types — re-exported so Studio, which depends on `@lumenize/nebula`, can type
// the confirm screen against the SHARED shape instead of hand-copying it. A hand-copy silently
// rots: `nebula-studio-ui` has no `vue-tsc` and is the sole `SKIP_PACKAGES` entry, so a field
// rename there surfaces only as a runtime TypeError.
export type {
  AffectedScope, ScopeDeletionBlocker, ScopeDeletionAffectedUsers, ScopeDeletionPlan,
} from '@lumenize/mesh/auth';

// Chat identity + the platform chat-ontology version label (pure strings — the value a
// chat client sends as its `ontologyVersion`).
export { DEFAULT_CHAT_ID, CHAT_NODE_ID, MESSAGES_NODE_ID, ROUNDS_NODE_ID, AGENTS_FILES_NODE_ID, AGENT_SETTINGS_ID, COLLABORATOR_GRANTS, CHAT_MESSAGE_ONTOLOGY_VERSION } from './chat-constants';
export type { MessageSnapshot } from './chat-constants';

// Participant derivation — display identity from the stamped `meta.recordedClaims`
// (author from `sub`, kind from whether that subject is the agent). Pure.
export { deriveKind, deriveParticipants, waitingPosts, toolCallMarks, roundsOf, messagesOf, turnCalls, postAnswered, messageByline } from './participants';
export type { ThreadMessage, ToolCallMark, TurnCall, StoredMessage } from './participants';
export {
  startTurn, signalTurn, signalOtherTurn, settleTurn, evaluateTurn, deriveTurnDisplay, TURN_IDLE_MS, TURN_HEARTBEAT_MS,
  previewLocked, stepLine, pendingLine, streamSteps, formatElapsed, STEP_MARK, PENDING_MARK,
  type TurnLiveness, type TurnPhase, type TurnDisplay,
} from './turn-liveness';
export {
  decidePreviewFrame, LANDING_ECHO_MS, BUTTON_ECHO_MS, LOAD_SILENCE_MS,
  type PreviewFrameState, type PreviewFrameEvent, type PreviewFrameAction, type PendingRequest,
} from './preview-frame';
// The cast an app's `docs/personas.md` names, and how Studio carries a run request to a tab.
export { parseCast, type CastEntry } from './cast';
export { TabRunner, ME_TAB, TAB_RUN_BOUND_MS, NO_SESSION_RETRY_MS, type TabPort, type TabMessage } from './tab-runner';
export type { ParticipantKind, ParticipantRef } from './participants';
