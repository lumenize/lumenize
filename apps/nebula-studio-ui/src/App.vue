<script setup lang="ts">
import { viewState, navigate, leaveTo, pageScope, scopeUrl, setupApp, personaUrl, platformUrl, type PreviewSize } from "./view-state";
import { ref, shallowRef, shallowReactive, computed, watch, watchEffect, onMounted, onUnmounted, nextTick } from "vue";
import ArrowUp from "~icons/lucide/arrow-up";
import ChevronRight from "~icons/lucide/chevron-right";
import RotateCw from "~icons/lucide/rotate-cw";
import Loader2 from "~icons/lucide/loader-2";
import UserRound from "~icons/lucide/user-round";
import Settings from "~icons/lucide/settings";
import Info from "~icons/lucide/info";
import ExternalLink from "~icons/lucide/external-link";
import Copy from "~icons/lucide/copy";
import Check from "~icons/lucide/check";
import Monitor from "~icons/lucide/monitor";
import Tablet from "~icons/lucide/tablet";
import Smartphone from "~icons/lucide/smartphone";
import UniverseView from "./UniverseView.vue";
import SetupPage from "./SetupPage.vue";
import AppSettings from "./AppSettings.vue";
import ConfirmDelete from "./ConfirmDelete.vue";
import HostWait from "./HostWait.vue";
import AccountMenu from "./AccountMenu.vue";
import { setPageIcon } from "./page-icon";
import PreviewTab from "./PreviewTab.vue";
import ScopePicture from "./ScopePicture.vue";
import lumenizeMark from "./lumenize-mark.svg";
import AboutForm from "./AboutForm.vue";
import ProfileForm from "./ProfileForm.vue";
import type { ProfilePatch } from "./ProfileForm.vue";
import type { PartValues } from "./setup-part";
import { aboutFormOpens, appNode, askForNameWhenMissing, mayWriteAbout, versionOf, withParts } from "./about-form";
import { heldName } from "./held-name";
import { stageModeOf } from "./setup-page";
import { ChatPost, MessageInput, Modal, ProfilePicture, TurnLine, type Shown } from "@lumenize/ui";
import { needsFreshLogin } from "./auth/home-logic";
import { ABOUT_ID, ABOUT_NODE_ID, displayNameOf, drawSmallerPicture, type _File } from "@lumenize/resources/frontend";
import { nebula as pageNebula, setOnHostDeleted } from "./nebula";
import { hasDominionOver, parseId } from "@lumenize/mesh/client";
import { MESSAGES_NODE_ID, SERVED_BUILDS, TURN_SUMMARIES, toolCallMarks, roundsOf, thoughtProcess, postAnswered, messageByline, answersLine, peopleInStudio, decidePreviewFrame, LANDING_ECHO_MS, BUTTON_ECHO_MS, LOAD_SILENCE_MS, TabRunner, ME_TAB, aboutDisplay, picturePath } from "@lumenize/nebula/client";
import type { ToolCallMark, TurnSummary, StudioClient } from "@lumenize/nebula/client";
import { byMoment, deriveParticipants, postsOf, writtenByAgent, type OrgNodeValue, type ParticipantRef, type QueryDescriptor } from "@lumenize/resources/client";
import type { FactoryResult, StoreEntry } from "@lumenize/resources/frontend";
import { startTurn, settleTurn, evaluateTurn, deriveTurnDisplay, previewLocked, readTurnStream, formatElapsed, streamedText, watchTurn, type TurnLiveness, type WatchedTurn } from "@lumenize/resources/turn-liveness";
import type { PreviewFrameState, PreviewFrameEvent, PreviewFrameAction, CastEntry, TabMessage } from "@lumenize/nebula/client";
// Type-only (erased at build — does NOT pull cloudflare:workers into the browser bundle).

// The scope this Studio works in is its HOST's: `crm.acme.lumenize.dev` is the galaxy `acme.crm`,
// and `acme.lumenize.dev` the universe `acme`, whose page lists its apps (ADR-021). Its tier picks
// the view. The client names no scope: its token comes from the platform host's refresh, which reads
// this page's host from `Origin` and answers with that host's scope as the token's `aud`.
const activeScope = pageScope;

// ── The URL, through src/view-state.ts only: `viewState` reads it, `navigate` / `leaveTo` write it ──
const overlay = computed(() => viewState.value.overlay);

// LOCAL notices only (login guidance, errors, nudges). The CONVERSATION renders from the
// chat's own subscription below — never from a local echo (D-echo: the sender sees
// its own message via the fanout, like everyone else).
type Msg = { role: "you" | "studio" | "error" | "thought"; text: string };
const messages = ref<Msg[]>([]);
const connected = ref(false);
const connecting = ref(false); // post-magic-link auto-connect in flight (shows "Signing you in…")
const busy = ref(false);

// ── The live thread (the subscription to the chat's posts) ──
// The query holds the whole thread: each post's content and meta sit in
// `store.resources._ChatMessage[id]`, which the render reads with no subscription of its own, and every
// participant's display name auto-subscribes by reading `store.lmz.profiles[profileId]`
// (refcounted; a name set later back-fills every earlier post).
// The thread is a value in the store: `ids` is `undefined` until its query answers, and reading it
// is what holds the query, for as long as this page shows a workspace.
const chatThread = computed(() => inWorkspace(postsOf(MESSAGES_NODE_ID)));
/** What `query` holds, while this page shows a workspace. */
function inWorkspace(query: QueryDescriptor) {
  return connected.value && isWorkspace(activeScope) ? nebula.value?.store.queryCurrent(query) : undefined;
}
type Held<T> = Record<string, StoreEntry<T | undefined> | undefined> | undefined;
/** Every resource of `typeName` this page holds, by its id. */
function held<T>(typeName: string): Held<T> {
  return (nebula.value?.store.resources as Record<string, Held<T>> | undefined)?.[typeName];
}
type Post = { content?: string; attachments?: _File[]; answers?: string[] };
const posts = computed(() => held<Post>("_ChatMessage"));
const messageIds = computed<string[]>(() => inOrder("_ChatMessage", chatThread.value?.ids));
/** `ids` in the order they were written, read from the snapshots the query holds, since a query's
 *  ids carry no order. */
function inOrder(typeName: string, ids: string[] | undefined): string[] {
  const all = held<unknown>(typeName);
  return (ids ?? []).map((id) => ({ id, validFrom: all?.[id]?.meta?.validFrom ?? "" })).sort(byMoment).map(({ id }) => id);
}
/** What each turn came to, by its reply's id. A reply that has one can show its thought process. */
const summaries = computed(() => {
  const ids = inWorkspace(TURN_SUMMARIES)?.ids;
  const all = held<TurnSummary>("TurnSummary");
  return new Map((ids ?? []).flatMap((id) => {
    const value = all?.[id]?.value;
    return value ? [[value.message, value] as const] : [];
  }));
});
/** The latest turn this page has heard from, by the first post it answers: best-effort animation, since
 *  the durable reply is truth. */
const heard = shallowRef<WatchedTurn | null>(null);
/** Whether a reply answers it. Read by the post alone, since each chunk of the turn makes a new `heard`. */
const heardPost = computed(() => heard.value?.post);
const heardAnswered = computed(() => heardPost.value !== undefined && isAnswered(heardPost.value));
/** That turn while no reply answers its post, whoever wrote it. */
const atWork = computed(() => (heardAnswered.value ? null : heard.value));
// Its reply is here, so nothing it streamed is read again.
watch(heardAnswered, (answered) => { if (answered) nebula.value?.client.dropStreams(heardPost.value!); });
/** The ids of the posts it has read, each marked in the thread until its reply comes. */
const readNow = computed(() => new Set(atWork.value?.read));
/** Everything it has streamed. Empty while all it has sent is that it is alive. */
const streamed = computed(() => (atWork.value ? streamedText(atWork.value).trim() : ""));
// ── The live transcript: one line by default, the full text on request ──
// Token streaming is an unreadable scroll at speed, so the thread shows only a line with the last
// words written; clicking opens a modal with everything so far. The transcript survives the
// stream's end while the modal is open — a reader mid-page is not interrupted by the durable
// message landing — and is dropped on close.
/** Open when the URL names the post whose turn's transcript it is; the text shown is what that turn streamed. */
const streamModalOpen = computed(() => overlay.value.transcript !== undefined);
/** What a turn streamed, with the first post it answers. While the modal shows one turn's, another's is not kept. */
const streamTranscript = shallowRef<{ post: string; text: string }>();
watch([streamed, () => overlay.value.transcript], ([text, named]) => {
  const post = heardPost.value;
  if (post !== undefined && text !== "" && (named ?? post) === post) streamTranscript.value = { post, text };
});
const transcriptEl = ref<HTMLPreElement | null>(null);
watch(streamTranscript, async () => {
  if (!streamModalOpen.value) return;
  await nextTick();
  transcriptEl.value?.scrollTo({ top: transcriptEl.value.scrollHeight });
});
function openStreamModal() {
  if (atWork.value) navigate({ transcript: atWork.value.post });
}
function closeStreamModal() {
  navigate({ transcript: undefined });
  if (!atWork.value) streamTranscript.value = undefined;
}
/** The text of the turn the URL names, or `undefined` when this page never heard that turn, as from a
 *  shared link after the fact. */
const transcriptText = computed(() => {
  const named = overlay.value.transcript;
  if (named !== undefined && streamTranscript.value?.post === named) return streamTranscript.value.text;
  return atWork.value?.post === named ? "" : undefined;
});
/** The id of my last post that the agent is sure to answer — "thinking" until a reply of its links back
 *  to it. In a chat that people share, it may leave a post alone, and then only its stream says it is at work. */
const lastPostedId = ref<string | null>(null);
/** Everyone in the chat, or `undefined` until this page holds the posts and the orgTree that say who is. */
const people = computed(() => {
  const nodes = held<OrgNodeValue>("_OrgNode");
  if (!chatThread.value?.ids || !nodes?.[MESSAGES_NODE_ID]?.value) return undefined;
  const claims = messageIds.value.flatMap((id) => posts.value?.[id]?.meta?.recordedClaims ?? []);
  return peopleInStudio((id) => nodes[id]?.value, claims);
});
/** Whether the agent answers every post here, as it does while one person is in the chat. */
const answersEveryPost = computed(() => people.value !== undefined && people.value.length <= 1);
/** The address each person was invited to this chat by, for one who has given no name yet. The invite's
 *  record sits on the chat's own orgTree node, so everyone in the chat may read it. */
const invites = computed(() => inWorkspace({ typeName: "_InviteStatus", nodeId: MESSAGES_NODE_ID, filter: { "value.node": MESSAGES_NODE_ID } }));
const invitedAs = computed(() => {
  const rows = held<{ email: string; sub?: string }>("_InviteStatus");
  return new Map((invites.value?.ids ?? []).flatMap((id): Array<[string, string]> => {
    const { sub, email } = rows?.[id]?.value ?? {};
    return sub && email ? [[sub, email]] : [];
  }));
});
/** Whom a post here may tag: Lumenize, and everyone else in the chat, by the address they were invited
 *  by until they give a name. One with neither is left out, since there is nothing to call them. */
const toTag = computed<Shown[]>(() => {
  const { store, client } = nebula.value ?? {};
  if (!store || !client) return [];
  const { sub: mySub, profileId: myProfile } = client.claims;
  const others = (people.value ?? []).filter(({ sub, profileId }) => sub !== mySub && profileId !== myProfile);
  return [lumenize, ...others.flatMap((person): Shown[] => {
    if (displayNameOf(store, person.profileId)) return [shownOf({ ...person, kind: "human" })];
    const email = invitedAs.value.get(person.sub);
    return email ? [{ name: email, agent: false }] : [];
  })];
});
/** Liveness of the turn this page waits for (`@lumenize/resources/turn-liveness`), my own or another's:
 *  chunks are a hint, the durable reply is truth, `failed` means re-send by hand — nothing retries
 *  automatically. */
const turn = ref<TurnLiveness | null>(null);

// ── The build `.dev` serves ───────────────────────────────────────────────────────────────────
// Every landing creates `.dev`'s newest `ServedBuild` (ADR-024's build version), and this Studio,
// like every other one open on the app, subscribes to them beside the chat, so every Studio hears
// every landing. A query answers before the first landing, so a new app's first build arrives too,
// and a restored subscription delivers the current value, so a landing missed while disconnected
// still arrives.
const servedBuilds = computed(() => inWorkspace(SERVED_BUILDS));
/** The build `.dev` serves now: the `ServedBuild` with the latest write. */
const servedBuild = computed<string | undefined>(() => {
  // Refused, there is no build to name. The builds sit at `messages`, as the chat does, so the
  // thread's banner already shows this refusal, and reading it here says so to the store.
  if (servedBuilds.value?.readError) return undefined;
  // The last written is the landed build.
  const id = inOrder("ServedBuild", servedBuilds.value?.ids).at(-1);
  const value = id ? held<{ star: string; buildVersion: string }>("ServedBuild")?.[id]?.value : undefined;
  return value?.star === "dev" ? value.buildVersion : undefined;
});

/**
 * What the thread shows in place of messages: a skeleton while its query loads, the refusal when the
 * person cannot read the chat, the hint to start when it holds nothing, or nothing at all.
 */
const threadPlaceholder = computed<"loading" | "refused" | "empty" | "none">(() => {
  const query = chatThread.value;
  if (!query) return "none";
  if (query.readError) return "refused";
  if (query.ids === undefined) return "loading";
  return thread.value.length === 0 && turnDisplay.value === "none" ? "empty" : "none";
});

type ThreadMsg = {
  id: string; mine: boolean; byline: string;
  /** The full names behind the byline, shown on hover. */
  bylineTitle?: string;
  /** Whoever acted, in front. */
  face: Shown;
  /** The person an act-bearing post was written for, or the author of the first post the agent's answers. */
  behind?: Shown;
  content: string;
  /** The files the post carries. */
  attachments: _File[];
  /** The `meta.validFrom` of the version shown, which names it when a file's ticket is asked for. */
  validFrom: string;
  /** What the turn came to, on a turn's reply alone. */
  summary?: TurnSummary;
  /** The turn's thought process, once someone has opened it. */
  thought?: Thought;
};
type Thought = { text: string; marks: ToolCallMark[] } | { error: string };
/** The full name, when the person set one and it is not what the byline already shows. */
function participantFullName(p: { kind: "agent" | "human"; profileId?: string }): string | undefined {
  const prof = p.profileId ? (nebula.value?.store.lmz.profiles as Record<string, { value?: { name?: string; nickname?: string } }>)?.[p.profileId]?.value : undefined;
  return prof?.name && prof.name !== participantName(p) ? prof.name : undefined;
}
function participantPicture(p: { kind: "agent" | "human"; profileId?: string }): string | undefined {
  const prof = p.profileId ? (nebula.value?.store.lmz.profiles as Record<string, { value?: { picture?: string } }>)?.[p.profileId]?.value : undefined;
  return picturePath(prof?.picture);
}
function participantName(p: { kind: "agent" | "human"; profileId?: string }): string {
  const store = nebula.value?.store;
  return (store && displayNameOf(store, p.profileId)) ?? (p.kind === "agent" ? "Lumenize" : "Someone");
}
function shownOf(p: ParticipantRef): Shown {
  const agent = p.kind === "agent";
  return { name: participantName(p), fullName: participantFullName(p), picture: participantPicture(p) ?? (agent ? lumenizeMark : undefined), agent };
}
/** Lumenize, where no post of its own is there to show it. */
const lumenize: Shown = { name: "Lumenize", picture: lumenizeMark, agent: true };
const thread = computed<ThreadMsg[]>(() => {
  const store = nebula.value?.store;
  if (!store) return [];
  // Read ahead of the posts, so its query goes out with theirs.
  const summaryOf = summaries.value;
  const mySub = (nebula.value?.client as { claims?: { sub?: string } } | undefined)?.claims?.sub;
  const out: ThreadMsg[] = [];
  for (const id of messageIds.value) {
    const snap = posts.value?.[id];
    const at = snap?.meta?.recordedClaims;
    if (!snap?.value || !at) continue; // content sub still loading
    const parties = deriveParticipants(at);
    // The recorded claims of each post this one says it answers. Only a post of the agent's has its
    // `answers` read; a post not loaded yet is left out.
    const answered = writtenByAgent({ recordedClaims: at })
      ? (snap.value.answers ?? []).map((postId) => posts.value?.[postId]?.meta?.recordedClaims).filter((c) => c !== undefined)
      : [];
    out.push({
      id,
      mine: at.sub === mySub && parties.length === 1,
      // "{coach} for {user}" on an impersonated post, and one name on any other: every party
      // resolved via its own Profile (the read IS the subscription).
      byline: messageByline(at, participantName),
      bylineTitle: answersLine(answered, participantName) ?? (parties.map(participantFullName).filter(Boolean).join(" for ") || undefined),
      face: shownOf(parties[0]!),
      // The person an impersonated post was written for.
      behind: parties.length > 1 ? shownOf(parties.at(-1)!) : undefined,
      content: String(snap.value.content ?? ""),
      attachments: snap.value.attachments ?? [],
      validFrom: snap.meta.validFrom,
      summary: summaryOf.get(id),
      thought: thoughts.get(id),
    });
  }
  return out;
});
// ⚠️ **No profile-completion gate here, deliberately.** A nickname is collected ONCE, on the way
// in: on the form that founds an account, or on the consent card every other arrival passes through
// (`canAccept`). So by the time anyone reaches a Studio or Universe surface they already have one.
// Re-introducing a blocking modal on this screen would interrupt a person mid-task to ask a question
// that was answered before they got here — and, when two dialogs were open at once, it made Save
// unclickable.
// A person who somehow arrives without a nickname degrades to `participantName`'s "Someone".

// A stored post of the agent's that answers my last one — TRUTH (the transient stream is
// only a hint). It answers mine when it names mine in `answers`, so one can answer several
// people (`postAnswered`).
const isAnswered = (post: string): boolean => postAnswered(post, messageIds.value, (id) => posts.value?.[id]);
// A reply is awaited: by my post, or by the turn this page hears at work, whoever wrote its post (the
// template shows the failed banner instead once the idle window lapses).
const awaitingReply = computed(() => (!!lastPostedId.value && !isAnswered(lastPostedId.value)) || !!atWork.value);
// The reply settles the liveness reducer, clearing any spurious `failed`, however late it lands (reconciliation).
watch(awaitingReply, (awaited) => {
  if (!awaited && turn.value) turn.value = settleTurn(turn.value);
});
// WHICH status bubble shows — derived, never template-order (see deriveTurnDisplay's
// JSDoc: a `failed` turn must outrank a frozen partial stream, which nothing clears).
const turnDisplay = computed(() => deriveTurnDisplay({
  streaming: streamed.value !== "",
  phase: turn.value?.phase,
  awaitingReply: awaitingReply.value,
}));
// The idle ticker: a coarse sweep is all the reducer needs (the window is 90s), and
// a spurious `failed` self-heals on the durable reply.
let turnTicker: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  turnTicker = setInterval(() => {
    if (turn.value) turn.value = evaluateTurn(turn.value, Date.now());
  }, 5_000);
});
onUnmounted(() => clearInterval(turnTicker));

// ── Visible motion while the turn is silent ──
// The model can send nothing for tens of seconds, and a build sends no words at all. A clock is
// truthful motion at 1 Hz, driven locally from when the turn was posted, with no server involved and
// no pretence of progress.
const turnStartedAt = ref<number | null>(null);
const nowTick = ref(Date.now());
let elapsedTicker: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  elapsedTicker = setInterval(() => { if (turn.value || atWork.value) nowTick.value = Date.now(); }, 1_000);
});
onUnmounted(() => clearInterval(elapsedTicker));
/** A turn is running, mine or another's, so the preview is locked. A failed turn unlocks it. */
const agentWorking = computed(() => previewLocked(turnDisplay.value));
/** The line's clock: from my post, while it waits for a turn or a turn that began with it runs, and
 *  otherwise from when this page first heard the turn at work. */
const turnClock = computed(() => {
  const mine = !atWork.value || atWork.value.post === lastPostedId.value;
  const from = mine && turnStartedAt.value !== null ? turnStartedAt.value : atWork.value?.since;
  return formatElapsed(from === undefined ? 0 : (nowTick.value - from) / 1000);
});
/** How many steps the turn has taken, and the end of what it wrote last. Read apart from the clock,
 *  whose ticks would read the whole text again. */
const lastDone = computed(() => {
  const { steps, latest } = readTurnStream(streamed.value);
  const words = latest.slice(-400).replace(/\s+/g, " ");
  return { steps, latest: words.length > 80 ? `…${words.slice(-80)}` : words };
});
/** The line under the thread while a turn works. */
const turnLine = computed(() => {
  if (turnDisplay.value === "thinking") return { says: "Lumenize is thinking…", clock: turnClock.value };
  if (turnDisplay.value !== "streaming") return undefined;
  return { says: "Lumenize is working", clock: turnClock.value, ...lastDone.value, opens: "Click to read the full transcript" };
});
const nebula = shallowRef<FactoryResult<StudioClient> | null>(null);
// ── A reply's thought process ──
// Put together from the turn's rounds as someone opens it, so no chat loads them until then. They
// are all stored before the reply is and never change, so they are read once.
const thoughts = shallowReactive(new Map<string, Thought>());
const thoughtsAsked = new Set<string>();
function openThought(id: string, summary: TurnSummary) {
  const client = nebula.value?.client;
  if (!client || thoughtsAsked.has(id)) return;
  thoughtsAsked.add(id);
  client.resources.queryCurrent(roundsOf(id)).then(
    ({ snapshots }) => { thoughts.set(id, { text: thoughtProcess(snapshots, summary), marks: toolCallMarks(snapshots) }); },
    (e: Error) => {
      thoughtsAsked.delete(id); // opening it again tries again
      thoughts.set(id, { error: `The thought process could not be read: ${e.message}` });
    },
  );
}
/** The person whose authority a tool call used, from the record the Galaxy wrote as it ran, never
 *  from the reply's text. */
const markedFor = (mark: ToolCallMark) => mark.parties[mark.parties.length - 1]!;
// account / hierarchy

// ── My profile — the ONE place to change how I appear, reached from the avatar menu ──
// The nickname is first collected on the way in, on the signup form or a consent card; this is where
// it (and an optional full name) can be changed afterwards. The form opens once the URL asks and
// the profile has arrived (`myProfile`), so it copies its fields from the profile once.
const profileOpen = computed(() => overlay.value.profile && connected.value);

const log = (role: Msg["role"], text: string) => messages.value.push({ role, text });

// Post-collapse Studio's WORKING scope is the app-level GALAXY ({u}.{g}); the preview it embeds
// is per-STAR, composed as the galaxy + `.dev` — the one surface where the split is real.
const isWorkspace = (s?: string) => !!s && s.split(".").length === 2;

/**
 * The app this Studio is for and its account, as Studio's upper left and the tab's title show them.
 * Each `_About` is read through the store, at this page's own mesh node and at the Universe, so the
 * read is a subscription and a rename arrives on an open page. Until a name arrives, and for a
 * viewer who cannot read it, each shows the slug its host spells: `acme.crm` is `crm` in `acme`.
 */
const appAbout = computed(() => {
  const [account = "", app = ""] = (activeScope ?? "").split(".");
  const store = nebula.value?.store;
  return {
    app: aboutDisplay(store?.resources._About?.[ABOUT_ID], app),
    account: aboutDisplay(store?.at("universe")._About?.[ABOUT_ID], account),
    accountUrl: scopeUrl(account),
  };
});
/** The account's own page reads its `_About` here for the tab's title; UniverseView reads it too. */
const accountAbout = computed(() => aboutDisplay(nebula.value?.store.resources._About?.[ABOUT_ID], activeScope ?? ""));
// The tab shows the name and the picture of the scope this page is for: the app's in Studio, the
// account's on its own page. One with no picture shows our mark.
watchEffect(() => {
  if (!activeScope) return;
  const { name, picture } = isWorkspace(activeScope) ? appAbout.value.app : accountAbout.value;
  document.title = name;
  setPageIcon(picture ?? lumenizeMark);
});
/**
 * Whether this viewer holds dominion over the account whose page this is, which is what lets its
 * page read an app's `_About`: passage runs upward, so only dominion opens a call down into an app.
 */
const accountDominion = computed(() => !!activeScope && !isWorkspace(activeScope) &&
  hasDominionOver((nebula.value?.client.claims ?? undefined) as Parameters<typeof hasDominionOver>[0], activeScope));
/** Whether this viewer holds dominion over the app whose Studio this is, which App settings' deletes need. */
const appDominion = computed(() => !!activeScope && isWorkspace(activeScope) &&
  hasDominionOver((nebula.value?.client.claims ?? undefined) as Parameters<typeof hasDominionOver>[0], activeScope));

// ── The page's own name: the `?about` form (ADR-017) ─────────────────────────────────────────────
/** The `_About` of this page's own mesh node, as the store holds it: the app's in Studio, the account's on its page. */
const ownAbout = computed(() => nebula.value?.store.resources._About?.[ABOUT_ID]);
/** The viewer's permission at this page's `about` node, worked out in the tab from the tree it holds. */
const aboutPermission = computed(() => nebula.value?.client.resources.permissionAt(ABOUT_NODE_ID));
const canWriteAbout = computed(() => mayWriteAbout(aboutPermission.value));
/** The URL opens the form, only for a viewer who may write and once the entry has arrived; for anyone else `?about` opens nothing. */
const aboutOpen = computed(() => aboutFormOpens({
  overlay: overlay.value.about, connected: connected.value, entry: activeScope ? ownAbout.value : undefined, permission: aboutPermission.value,
}));
/** The app this account's page waits for at `/setup/crm`, `null` where the path names no app, and
 *  `undefined` on every other page. */
const settingUp = isWorkspace(activeScope) ? undefined : setupApp(viewState.value.pathname);
/** What says whether this page's scope lacks a name. The setup page asks for its own names itself. */
const ownNaming = () => ({ entry: activeScope && settingUp === undefined ? ownAbout.value : undefined, permission: aboutPermission.value });
// A page whose name is missing saves the one its founder typed at signup, if that is who this is.
// Otherwise it asks for a name once in each load, by putting `?about` in its URL in place, as the
// empty account's create form does.
const ownHeldName = heldName({ source: ownNaming, ask: () => heldNameAt(), save: saveAbout });
askForNameWhenMissing(() => ({ ...ownNaming(), held: ownHeldName.phase }), () => navigate({ about: true }, { replace: true }));
/** Shrinks a picked picture and uploads it, for the About form and the profile form alike. */
async function uploadPicture(file: File): Promise<string> {
  return await nebula.value!.client.uploadPicture(await downscaleImage(file));
}
/** The mesh node that holds an `_About`: this page's own, or that of the app `app`. */
function aboutHome(app?: string) {
  const { client } = nebula.value!;
  return app === undefined ? client.resources : client.at(appNode(app)).resources;
}
/** The name this person typed at signup for this page's own scope, or for the app `app`. */
function heldNameAt(app?: string): Promise<string | undefined> {
  return nebula.value!.client.heldName(app);
}
/**
 * One update of an `_About`, with the viewer's own token, from `validFrom`, the version `value` was
 * made from. So a change someone else saved meanwhile is refused as a conflict, which the form shows,
 * instead of being overwritten.
 */
async function saveAbout(value: PartValues, validFrom: string | undefined, app?: string): Promise<void> {
  await aboutHome(app).transaction({
    [ABOUT_ID]: { op: "update", typeName: "_About", ...(validFrom ? { ifUnchangedSince: validFrom } : {}), value },
  });
}
/** Change parts of an `_About` and keep the rest. An update writes the value whole, so it reads what
 *  is stored first, since nothing here has read an app created a moment ago. */
async function changeAbout(change: PartValues, app?: string): Promise<void> {
  const stored = await aboutHome(app).read("_About", ABOUT_ID);
  await saveAbout(withParts((stored as { value?: PartValues } | null)?.value, change), versionOf(stored), app);
}

/** MY live public profile — the same slot every byline reads, so a save here re-renders them all. */
const myProfile = computed<{ name?: string; nickname?: string; picture?: string } | undefined>(() => {
  const pid = (nebula.value?.client as { claims?: { profileId?: string } } | undefined)?.claims?.profileId;
  if (!pid) return undefined;
  return (nebula.value?.store.lmz.profiles as
    Record<string, { value?: { name?: string; nickname?: string; picture?: string } }> | undefined)?.[pid]?.value;
});

/** My picture as the account control shows it: only a path the picture route returned. */
const myPicture = computed(() => picturePath(myProfile.value?.picture));

function openProfile() {
  navigate({ profile: true });
}
function closeProfile() { navigate({ profile: false }); }
/** A merge patch at the person's own Profile: a field left out is kept, and `null` removes one. */
async function saveProfile(patch: ProfilePatch): Promise<void> {
  await nebula.value!.client.patchMyProfile(patch);
}
/** An avatar's longer side, in pixels: a phone photo is ten times that, and nobody needs it at
 *  full size next to a chat bubble. */
const AVATAR_MAX_PIXELS = 512;

/** Shrink to an avatar before upload, re-encoding as PNG anything over 256 KB. The original goes up
 *  when the browser cannot draw it, and the server still sniffs and bounds it. */
async function downscaleImage(file: File): Promise<Blob> {
  return (await drawSmallerPicture(file, { max: AVATAR_MAX_PIXELS, type: "image/png", force: file.size > 256 * 1024 })) ?? file;
}

const previewStar = (s: string) => `${s}.dev`;
/** What the stage draws, which its template keys on. */
const stageMode = computed(() => stageModeOf({ connected: connected.value, workspace: isWorkspace(activeScope), settingUp }));

// ── The preview's tabs ────────────────────────────────────────────────────────────────────────
// `Me` frames the dev Star's own host under this person's own session. Each persona the app's
// `docs/personas.md` names frames its own host, `mary--dev.crm.acme.lumenize.dev`, whose refresh
// mints that member's token for this browser's session. Which tab is in view rides the URL
// (`view-state.ts`), and every persona of the cast has a tab. A tab's frame
// first loads when the tab comes into view, or when the agent asks it to run code, and stays
// loaded after.
const ME = ME_TAB;
/** The cast `readCast` answered: each persona's slug and name. */
const cast = ref<CastEntry[]>([]);
const castRead = ref(false);
const tabsInUrl = computed(() => viewState.value.tabs);
/** The tab in view: the URL's while the cast holds it, else `Me`. Until the cast has been read
 *  the URL's is taken as given, so a reload opens the tab it names and not `Me` first. */
const inView = computed(() => {
  const named = tabsInUrl.value.tab;
  if (!named) return ME;
  if (!castRead.value) return named;
  return cast.value.some((c) => c.slug === named) ? named : ME;
});

/** Read the cast again. Everyone who sees the strip is at the chat floor, which `readCast` checks. */
async function readCast(): Promise<void> {
  const n = nebula.value;
  if (!n || !activeScope || !isWorkspace(activeScope)) return;
  try {
    cast.value = await n.client.readCast();
  } catch (e) {
    log("error", `Could not read the app's personas: ${(e as Error).message}`);
  }
  castRead.value = true;
}
// A persona the cast no longer holds loses its frame, and its slug leaves the URL.
watch(cast, (next) => {
  const slugs = new Set(next.map((c) => c.slug));
  for (const tab of Object.keys(loadedFrames.value)) if (tab !== ME && !slugs.has(tab)) unloadFrame(tab);
  const { tab } = tabsInUrl.value;
  if (tab && !slugs.has(tab)) navigate({ tab: undefined }, { replace: true });
});

/**
 * The widths the preview is drawn at. A page in a narrow frame sees a narrow viewport, so its
 * breakpoints answer as they would on that device. The frame is centred and the rest of the pane
 * stays empty. The size is the URL's, so a reload or a shared link shows the same one.
 */
const PREVIEW_WIDTHS = [
  { size: undefined, label: "Desktop", frame: "w-full border-0" },
  { size: "tablet", label: "Tablet", frame: "w-192 max-w-full border-0 border-x border-base-300" },
  { size: "phone", label: "Phone", frame: "w-97.5 max-w-full border-0 border-x border-base-300" },
] as const;
const previewWidth = computed(() => PREVIEW_WIDTHS.find((w) => w.size === tabsInUrl.value.size) ?? PREVIEW_WIDTHS[0]);
function selectSize(size: PreviewSize | undefined) {
  navigate({ size }, { replace: true });
}

function selectTab(tab: string) {
  navigate({ tab: tab === ME ? undefined : tab }, { replace: true });
}
/** The persona whose link was just copied, shown as a check for a moment. */
const copiedFor = ref<string | undefined>();
async function copyPersonaLink(slug: string) {
  try {
    await navigator.clipboard.writeText(tabUrl(slug));
    copiedFor.value = slug;
    setTimeout(() => { if (copiedFor.value === slug) copiedFor.value = undefined; }, 2_000);
  } catch (e) {
    log("error", `Could not copy the link: ${(e as Error).message}`);
  }
}

/** The dev Star's own host, `Me`'s, or a persona's host in that Star. */
const tabUrl = (tab: string) => tab === ME ? scopeUrl(previewStar(activeScope!)) : personaUrl(previewStar(activeScope!), tab);
const tabOrigin = (tab: string) => new URL(tabUrl(tab)).origin;
/** The address bar's text for the tab in view: its host and path, as a browser shows them. */
const tabAddress = computed(() => {
  const u = new URL(tabUrl(inView.value));
  return `${u.host}${u.pathname}`;
});

// ── The frames ────────────────────────────────────────────────────────────────────────────────
// Studio asks a frame to reload, naming the build, and the frame decides, so the frame keeps its
// URL (ADR-017); `decidePreviewFrame` (src/preview-frame.ts in apps/nebula) says when to ask, when
// to ask again and when no client is there to ask, and this part only posts, times and navigates,
// one state per frame. A landed build reloads the frame in view at once, and each other loaded
// frame when it next comes into view.
/** Each loaded frame, as the template renders it; `key` replaces the element to navigate it. */
const loadedFrames = ref<Record<string, { url: string; key: number }>>({});
/** What each frame's page said about its session, shown while its tab is in view. */
const frameNotices = ref<Record<string, string | undefined>>({});
const frameStates = new Map<string, PreviewFrameState>();
const frameEls = new Map<string, HTMLIFrameElement>();
/** Persona frames an outcome left with a stale token, reloaded when each next comes into view. */
const reloadOnView = new Set<string>();
const newRequestId = () => crypto.randomUUID().slice(0, 8);
function setFrameEl(tab: string, el: unknown) {
  if (el instanceof HTMLIFrameElement) frameEls.set(tab, el); else frameEls.delete(tab);
}
function onFrame(tab: string, event: PreviewFrameEvent) {
  const { state, action } = decidePreviewFrame(frameStates.get(tab) ?? {}, event);
  frameStates.set(tab, state);
  actOnFrame(tab, action);
}
function actOnFrame(tab: string, action: PreviewFrameAction) {
  if (action.kind === "set-address") {
    setFrameAddress(tab);
  } else if (action.kind === "ask") {
    const { request } = action;
    frameEls.get(tab)?.contentWindow?.postMessage(
      { type: "lumenize:reload", id: request.id, ...(request.build ? { build: request.build } : {}) }, tabOrigin(tab));
    setTimeout(() => onFrame(tab, { type: "no-echo", id: request.id }),
      request.kind === "button" ? BUTTON_ECHO_MS : LANDING_ECHO_MS);
  }
}
/** Point a frame at its host's root, for a frame with no client to ask. */
function setFrameAddress(tab: string) {
  const frame = loadedFrames.value[tab];
  if (!frame) return;
  frameStates.set(tab, { ...(frameStates.get(tab) ?? {}), pending: undefined }); // the navigation answers any request in flight
  tabRunner.forget(tab); // the page it replaces had a client, and this one has yet to say so
  loadedFrames.value = { ...loadedFrames.value, [tab]: { url: tabUrl(tab), key: frame.key + 1 } };
}
function unloadFrame(tab: string) {
  const { [tab]: _gone, ...rest } = loadedFrames.value;
  loadedFrames.value = rest;
  tabRunner.forget(tab);
  frameStates.delete(tab);
  reloadOnView.delete(tab);
  frameNotices.value = { ...frameNotices.value, [tab]: undefined };
}
function onFrameLoad(tab: string) {
  const loadAt = Date.now();
  setTimeout(() => onFrame(tab, { type: "load-settled", loadAt }), LOAD_SILENCE_MS);
}
// ── Running code in a tab ─────────────────────────────────────────────────────────────────────
// The agent's `run_in_tab` reaches this Studio through its client, and `TabRunner`
// (src/tab-runner.ts in apps/nebula) decides what to load, post and wait for. This part only
// creates a frame, navigates it and posts to it. A frame the agent loads stays out of view until
// the person picks its tab.
const tabRunner = new TabRunner({
  isLoaded: (tab) => loadedFrames.value[tab] !== undefined,
  load: (tab) => { loadedFrames.value = { ...loadedFrames.value, [tab]: { url: tabUrl(tab), key: 0 } }; },
  reload: (tab) => setFrameAddress(tab),
  post: (tab, message) => frameEls.get(tab)?.contentWindow?.postMessage(message, tabOrigin(tab)),
}, { tabs: () => [ME, ...cast.value.map((c) => c.slug)] });
/** Run `code` in `tab`, reading the cast first so a persona a turn has just named has its tab. */
async function runInTab(tab: string, code: string) {
  if (tab !== ME && !cast.value.some((c) => c.slug === tab)) await readCast();
  runningIn.value = { ...runningIn.value, [tab]: (runningIn.value[tab] ?? 0) + 1 };
  try {
    return await tabRunner.run(tab, code);
  } finally {
    runningIn.value = { ...runningIn.value, [tab]: runningIn.value[tab]! - 1 };
  }
}
/** How many of the agent's runs are in flight in each tab, for the mark on the tab. */
const runningIn = ref<Record<string, number>>({});

/** The Reload button: the frame in view reloads whatever build it runs, since the person asked. */
function onReloadButton() {
  onFrame(inView.value, { type: "button", id: newRequestId() });
}
/** Bring the tab in view up to date: load its frame the first time, reload it when an outcome left
 *  it a stale token, and otherwise ask it for the build `.dev` serves. */
function showTab(tab: string) {
  if (!connected.value || !activeScope || !isWorkspace(activeScope)) return;
  if (!loadedFrames.value[tab]) {
    loadedFrames.value = { ...loadedFrames.value, [tab]: { url: tabUrl(tab), key: 0 } };
    reloadOnView.delete(tab); // a first load mints a fresh token
  } else if (reloadOnView.delete(tab)) {
    onFrame(tab, { type: "button", id: newRequestId() }); // the reload loads what `.dev` serves now
    return;
  }
  if (servedBuild.value) onFrame(tab, { type: "value", build: servedBuild.value, id: newRequestId() });
}
watch([inView, connected], ([tab]) => showTab(tab));
watch(servedBuild, (build) => { if (build && loadedFrames.value[inView.value]) onFrame(inView.value, { type: "value", build, id: newRequestId() }); });

// ── What a post of the agent's may have changed ───────────────────────────────────────────────────
// A turn can rewrite `docs/personas.md`, invite a persona or change its grants, and Studio cannot
// tell which a post was about. So each one of the agent's reads the cast again and reloads every
// loaded persona frame: a persona just accepted has a page where it had none, and one made an
// admin carries that in a new token. Only a post that arrives after the thread first answered
// counts.
let threadBaseline: Set<string> | null = null;
// The thread's first answer is the baseline.
watch(() => chatThread.value?.ids, (ids) => { if (ids) threadBaseline ??= new Set(ids); });
const handledNotices = new Set<string>();
const agentNotices = computed<string[]>(() => messageIds.value.filter((id) => {
  const snap = posts.value?.[id];
  const recordedClaims = snap?.meta?.recordedClaims;
  return !!snap?.value && !!recordedClaims && writtenByAgent({ recordedClaims });
}));
watch(agentNotices, (ids) => {
  const fresh = threadBaseline ? ids.filter((id) => !threadBaseline!.has(id) && !handledNotices.has(id)) : [];
  if (fresh.length === 0) return;
  for (const id of fresh) handledNotices.add(id);
  void readCast().then(reloadPersonaFrames);
});
function reloadPersonaFrames() {
  for (const tab of Object.keys(loadedFrames.value)) {
    if (tab === ME) continue;
    if (tab === inView.value) onFrame(tab, { type: "button", id: newRequestId() });
    else reloadOnView.add(tab);
  }
}

// ── session ──────────────────────────────────────────────────────────────────
// ⚠️ **There is deliberately no login code here.** Signing in lives on the platform host, which
// serves every tier — a Tenant who never sees Studio needs the same front door. Studio only ever
// ARRIVES authenticated: with no session, the client sends this page to log in, naming it in
// `return_to`, and the login brings the person back.

/**
 * What a frame inside this Studio says about its session. A frame's client posts when it has no
 * token for its host, or when someone logs out inside it; either way Studio's own session is
 * untouched, and the stage says so. ⚠️ Only a message from a frame this page created, at the origin
 * it framed, is read — any other page could post the same shape.
 */
function onFrameMessage(e: MessageEvent) {
  const tab = [...frameEls].find(([, el]) => el.contentWindow === e.source)?.[0];
  if (tab === undefined || e.origin !== tabOrigin(tab)) return;
  const type = (e.data as { type?: unknown } | null)?.type;
  if (type === "lumenize:loaded" || type === "lumenize:login-required" || type === "lumenize:ran") tabRunner.onMessage(tab, e.data as TabMessage);
  const notice = (text: string | undefined) => { frameNotices.value = { ...frameNotices.value, [tab]: text }; };
  if (type === "lumenize:login-required") notice(tab === ME
    ? "The preview has no session for its workspace."
    : `${tab} is not a member of the workspace yet. Ask in the chat for the cast to be built.`);
  else if (type === "lumenize:logout") notice("You logged out inside the preview. Your Studio session is unchanged.");
  else if (type === "lumenize:loaded") {
    const id = (e.data as { id?: unknown }).id;
    // A fresh load posts this before any login notice of its own, so it clears the last load's.
    if (id === undefined) notice(undefined);
    onFrame(tab, { type: "loaded", id: typeof id === "string" ? id : undefined, at: Date.now(), resendId: newRequestId() });
  }
}
onMounted(() => window.addEventListener("message", onFrameMessage));
onUnmounted(() => window.removeEventListener("message", onFrameMessage));

async function connect(n: FactoryResult<StudioClient>) {
  // This page's own scope was deleted, from here or elsewhere, and the client has stopped: an
  // app's page leaves as a delete of it does, and an account's page for Home.
  setOnHostDeleted(() => (activeScope?.includes(".") ? onAppDeleted() : leaveTo(platformUrl("arrival"))));
  await n.ready; // rejects with no session, after the client has sent this page to log in
  // The thread is shared, so every chunk shows, whichever post the turn began with. Each is also a signal
  // that the turn is alive, for my own post too, which the turn that runs takes in. The first one is sent
  // once the agent has a post to answer, so a post it leaves alone shows nothing. A chunk with no text says
  // only that the turn is alive, as it does through a build.
  n.client.onStreamChunk((stream, text, post, read) => {
    if (post === undefined) return;
    const now = Date.now();
    heard.value = watchTurn(heard.value, { post, stream, text, now, read });
    if (!isAnswered(post)) turn.value = startTurn(now); // a chunk can come after the reply does
  });
  n.client.setRunInTab(runInTab);
  nebula.value = n;
  connected.value = true;
  if (isWorkspace(activeScope)) {
    void readCast();
  }
  await nudgeNextStep();
}

/** After connecting, prepare the view for the scope the URL named.
 *
 *  ⚠️ **No auto-forward — the URL is the view (ADR-017).** An account's host, `acme.lumenize.dev`,
 *  IS the Universe page: UniverseView renders the apps and the Create form, and *entering* an app is
 *  a navigation the person makes (a click → `enterApp` → the app's host). Forwarding a lone-app
 *  account into its Studio from here would show a view the address does not name; Home's
 *  fast-forward does that before any host is chosen. All this does is load the app list for
 *  UniverseView; a workspace just confirms it is ready. */
async function nudgeNextStep() {
  // A workspace is ready to chat. The empty-thread hint lives in the template (shown only
  // while the conversation has no content), so there is nothing to log here.
  if (isWorkspace(activeScope)) return;
  await loadUniverseApps(); // an empty list opens the Create form
}

onMounted(() => {
  if (!pageNebula) return; // not a scope's host: nothing to connect to
  connecting.value = true;
  connect(pageNebula)
    .catch(() => { /* no session — the client has already sent this page to log in */ })
    .finally(() => {
      connecting.value = false;
    });
});

/** Post what `MessageInput` hands over: its text, and the files whose bytes it has stored. */
async function send({ text, attachments }: { text: string; attachments: _File[] }) {
  if (!nebula.value) return; // MessageInput sends nothing while `busy` disables it
  // The composer only renders inside a workspace (a Universe shows UniverseView instead), so `send`
  // is always a chat submit — no Universe branch to guard.
  busy.value = true;
  try {
    // The COMMIT is the trigger (the collapse): postUserMessage writes the
    // post; the Galaxy's commit hook starts the turn under MY authority; the reply
    // arrives on the chat's subscription like everyone else's (no echo, no reply
    // channel). The preview reloads when the landing's `ServedBuild` arrives, not here.
    const posted = await nebula.value.client.postUserMessage(text, attachments);
    if (!answersEveryPost.value) return;
    lastPostedId.value = posted;
    turn.value = startTurn(Date.now());
    turnStartedAt.value = Date.now();
    nowTick.value = turnStartedAt.value;
  } catch (e) {
    log("error", `send failed: ${(e as Error).message}`);
  } finally {
    busy.value = false;
  }
}

// ── The Universe page (UniverseView) — create an app, or open an existing one ──────────────────
const createError = ref<string | undefined>();

/** The apps under the account this page manages: the galaxies directly beneath this page's own
 *  scope, read through `expand`, whose parent is the token's `aud`. `undefined` until the list has
 *  loaded. Empty once an account's last app is deleted — it is founded with one — which is what
 *  makes the create modal open. */
const universeApps = ref<{ scope: string }[] | undefined>();

async function loadUniverseApps() {
  const client = nebula.value?.client;
  if (!client) return;
  const apps: { scope: string }[] = [];
  let after: string | undefined;
  do {
    const page = await client.scopes.expand(after);
    apps.push(...page.children.filter((c) => c.tier === "galaxy").map((c) => ({ scope: c.scope })));
    after = page.nextCursor;
  } while (after);
  universeApps.value = apps;
}

/** The app this page is entering once its host answers (`HostWait`). */
const waitingFor = ref<string | undefined>();

/** Open an app's Studio once its host answers (`HostWait`): one created moments ago may still be
 *  waiting for its certificate, and whoever may write at this account waits on its setup page. A full
 *  load on another host: a different scope is a different socket and token, and the host IS the
 *  scope. */
function enterApp(scope: string): void {
  waitingFor.value = scope;
}

/** How long a refused name write stays on the form before the page moves on to the new app. */
const NAME_REFUSAL_MS = 4000;

/** Create the app, name it, then go on to its Studio, whose host a person can share (ADR-017), by way
 *  of its setup page: creating it ordered its certificate, which takes minutes to issue. The
 *  scope to open is the server's returned `instanceName`, not the typed slug, so the host can never
 *  disagree with what was created. `busy` stays set while the page waits, so the form cannot submit
 *  again.
 *
 *  `createGalaxy` already needed dominion over the account, so no refusal of the name is expected.
 *  One that comes shows on the form briefly, and the page moves on regardless: the setup page finds
 *  no name stored and asks for it, and so does Studio. */
async function onCreateApp(slug: string, name: string) {
  const universe = activeScope;
  if (!universe || busy.value) return;
  createError.value = undefined;
  busy.value = true;
  let created: string;
  try {
    ({ instanceName: created } = await nebula.value!.client.scopes.createGalaxy(universe, slug));
  } catch (e) {
    createError.value = (e as Error).message || "Could not create the app.";
    busy.value = false;
    return;
  }
  if (name) {
    try {
      await changeAbout({ name }, created);
    } catch (e) {
      createError.value = `The app was created, but its name was not saved: ${(e as Error).message}`;
      await new Promise((resolve) => setTimeout(resolve, NAME_REFUSAL_MS));
    }
  }
  enterApp(created);
}

/** Log out: the client sends this page to the platform host's logout page, which ends every
 *  session this browser holds, with ending them on every device already chosen when `everywhere`. */
async function logout(options: { everywhere?: boolean } = {}) {
  const client = nebula.value?.client;
  if (client) await client.logout(options);
  else leaveTo(platformUrl("logout", options));
}

// ── Deleting: an app from its Studio (`?app`), an account from its page ─────────────────────────
// Each delete stands behind ConfirmDelete, which is component state and never the URL.

/** The app's settings are open: its tenants and its own delete. A workspace's overlay only. */
const appSettingsOpen = computed(() => overlay.value.app && connected.value && isWorkspace(activeScope));

/**
 * After this app is deleted, its account's page if the cookie behind this page's token opens it,
 * otherwise Home. An app's admin who holds nothing at the account would only meet a login there.
 */
function onAppDeleted() {
  const universe = activeScope!.split(".")[0];
  const access = (nebula.value?.client as { claims?: { access?: { authScope?: string; scopeAdmin?: boolean } } } | undefined)
    ?.claims?.access;
  const opens = access?.authScope !== undefined && !needsFreshLogin(
    { scope: universe }, [{ scope: access.authScope, scopeAdmin: access.scopeAdmin === true }]);
  leaveTo(opens ? scopeUrl(universe) : platformUrl("arrival"));
}

/** "Delete this account" was pressed on the universe page; the confirmation is open. */
const confirmingAccount = ref(false);
</script>

<template>
  <div class="flex h-screen flex-col bg-base-200">
    <!-- My profile — reached from the avatar menu, and the ONLY place these change after the
         consent screen collected them. Mounted once the profile has arrived, so it copies its
         fields from the profile itself. -->
    <ProfileForm
      v-if="profileOpen && myProfile"
      :profile="myProfile"
      :upload="uploadPicture"
      :save="saveProfile"
      @close="closeProfile"
      @logout-everywhere="logout({ everywhere: true })"
    />

    <!-- The full live transcript — opened from the line under the thread; scrolls with the stream. -->
    <Modal v-if="streamModalOpen" aria-labelledby="transcript-title" @close="closeStreamModal">
      <div class="modal-box max-w-3xl">
        <h3 id="transcript-title" class="text-lg font-bold">What Lumenize is thinking</h3>
        <p v-if="transcriptText === undefined" class="mt-3 text-sm opacity-70" data-testid="turn-transcript-missing">This page did not see that message being written.</p>
        <pre v-else ref="transcriptEl" class="mt-3 max-h-[60vh] overflow-auto whitespace-pre-wrap rounded bg-base-200 p-3 font-mono text-xs" data-testid="turn-transcript">{{ transcriptText || "(nothing yet)" }}</pre>
        <div class="modal-action">
          <button type="button" class="btn btn-sm" data-testid="turn-transcript-close" @click="closeStreamModal">Close</button>
        </div>
      </div>
    </Modal>

    <!-- The one bar across the top: whose page this is, the preview's tabs, and the account menu. Each
         part draws its own piece of the line beneath the bar, so the tab in view can leave its piece
         out and join the address row under it. -->
    <header v-if="connected" class="flex h-13 shrink-0" data-testid="account-bar">
      <div v-if="isWorkspace(activeScope)" class="flex w-96 shrink-0 items-center gap-2.5 border-b border-base-300 px-4">
        <ScopePicture :name="appAbout.app.name" :picture="appAbout.app.picture" test-id="studio-app-picture" />
        <div class="flex min-w-0 flex-col leading-tight">
          <h1 class="truncate font-bold" data-testid="studio-app-name" :title="appAbout.app.name">{{ appAbout.app.name }}</h1>
          <a class="link link-hover truncate text-sm text-base-content/70" :href="appAbout.accountUrl" data-testid="studio-account-name"
            :title="appAbout.account.name">{{ appAbout.account.name }}</a>
        </div>
      </div>
      <div v-else class="flex min-w-0 flex-1 items-center gap-2.5 border-b border-base-300 px-4">
        <ScopePicture :name="accountAbout.name" :picture="accountAbout.picture" test-id="universe-picture" />
        <h1 class="truncate font-bold" :data-testid="stageMode === 'universe' ? 'universe-name' : 'bar-account-name'" :title="accountAbout.name">{{ accountAbout.name }}</h1>
        <span v-if="busy" class="ml-auto flex items-center gap-1.5 text-sm text-base-content/70">
          <Loader2 class="size-3.5 animate-spin" /> Working…
        </span>
      </div>

      <!-- A tab for Me, on the dev Star's own host, and one for each persona of the cast, on its own.
           More tabs than fit scroll sideways. -->
      <div v-if="stageMode === 'preview'" role="tablist" class="flex min-w-0 flex-1 items-end overflow-x-auto [scrollbar-width:none]" data-testid="preview-tabs">
        <span class="w-2 shrink-0 self-stretch border-b border-base-300"></span>
        <PreviewTab :slug="ME" label="Me" :shown="{ name: myProfile?.nickname ?? myProfile?.name ?? 'Me', picture: myPicture, agent: false }" :active="inView === ME" :running="!!runningIn[ME]" @select="selectTab(ME)" />
        <PreviewTab v-for="c in cast" :key="c.slug" :slug="c.slug" :label="c.slug" :title="c.name || c.slug" :active="inView === c.slug"
          :running="!!runningIn[c.slug]" @select="selectTab(c.slug)" />
        <span class="flex-1 self-stretch border-b border-base-300"></span>
      </div>

      <div class="flex items-center border-b border-base-300 px-3">
        <AccountMenu :picture="myPicture" :name="myProfile?.name" @logout="logout()">
          <button v-if="canWriteAbout" class="btn btn-ghost btn-sm justify-start text-sm font-normal" data-testid="menu-about"
            @click="navigate({ about: true })"><Info class="size-4" /> {{ isWorkspace(activeScope) ? "About this app" : "About this account" }}</button>
          <div v-else-if="aboutPermission === undefined" class="skeleton h-8 w-full" data-testid="menu-about-loading"></div>
          <button v-if="isWorkspace(activeScope)" class="btn btn-ghost btn-sm justify-start text-sm font-normal" data-testid="menu-app"
            @click="navigate({ app: true })"><Settings class="size-4" /> App settings</button>
          <hr class="my-1 border-base-300" />
          <button class="btn btn-ghost btn-sm justify-start text-sm font-normal" data-testid="menu-profile" @click="openProfile"><UserRound class="size-4" /> Profile</button>
        </AccountMenu>
      </div>
    </header>

    <div class="flex min-h-0 flex-1">
      <!-- The chat rail exists only inside a workspace on a live session. A Universe has no chat, so its
           page is the stage alone. -->
      <section v-if="connected && isWorkspace(activeScope)" class="flex w-96 shrink-0 flex-col border-r border-base-300">
        <div class="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
          <!-- The DURABLE thread (the chat's subscription) — every participant, live,
               attributed by the whole-chain byline resolved through each party's Profile. -->
          <template v-for="m in thread" :key="m.id">
            <ChatPost
              flat :face="m.face" :behind="m.behind" :byline="m.byline" :byline-title="m.bylineTitle" :mine="m.mine" :content="m.content"
              :version="{ id: m.id, validFrom: m.validFrom }" :attachments="m.attachments" :read-by="readNow.has(m.id) ? 'Lumenize' : undefined" data-testid="chat-post" :data-post="m.id"
              @file-error="(e) => log('error', `download failed: ${e.message}`)"
            />
            <!-- `pl-10.5` sets it under the reply's text, past the picture. -->
            <details v-if="m.summary" class="group -mt-3 pl-10.5 text-sm text-base-content/70" data-testid="thought-process" :data-message="m.id"
              @toggle="($event.target as HTMLDetailsElement).open && openThought(m.id, m.summary)">
              <summary class="flex w-fit cursor-pointer list-none items-center gap-1 select-none hover:text-base-content"><ChevronRight class="size-4 transition-transform group-open:rotate-90" />Thought process</summary>
              <p v-if="!m.thought" class="mt-2 skeleton h-8 w-full" data-testid="thought-loading"></p>
              <p v-else-if="'error' in m.thought" class="mt-2">{{ m.thought.error }}</p>
              <template v-else>
                <!-- Whose authority each tool call used, from the record the Galaxy wrote as it ran. -->
                <ul v-if="m.thought.marks.length" class="mt-2 flex flex-col gap-1" data-testid="tool-call-marks">
                  <li v-for="mark in m.thought.marks" :key="mark.index" data-testid="tool-call-mark" :data-message="mark.message" :data-sub="markedFor(mark).sub">
                    <span class="badge badge-ghost badge-sm">{{ mark.name }}</span> under {{ participantName(markedFor(mark)) }}'s authority
                  </li>
                </ul>
                <pre class="mt-2 whitespace-pre-wrap break-words bg-base-100 border border-base-300 rounded-field p-2 text-xs max-h-80 overflow-auto" data-testid="thought-text">{{ m.thought.text }}</pre>
              </template>
            </details>
          </template>
          <!-- In place of messages, chosen by `threadPlaceholder`: a skeleton while the thread loads,
               the refusal, or the empty-thread hint. The hint is not a logged message, so the first
               turn that lands clears it for good (no stale bubble). -->
          <div v-if="threadPlaceholder === 'loading'" data-testid="thread-loading" aria-busy="true">
            <div class="skeleton h-10 w-64"></div>
          </div>
          <div v-else-if="threadPlaceholder === 'refused'" role="alert" class="alert alert-warning text-sm" data-testid="thread-refused">
            You cannot read this chat: {{ chatThread?.readError?.message }}
          </div>
          <ChatPost v-else-if="threadPlaceholder === 'empty'" flat :face="lumenize" byline="Lumenize" content="Connected. Describe the app you want to build." data-testid="thread-empty" />
          <!-- ONE status, chosen by `turnDisplay` — the branches are keyed on the
               derived value, so precedence is the reducer's and not this list's order. -->
          <div v-if="turnLine" class="flex items-center gap-2.5">
            <ProfilePicture :shown="lumenize" class="shrink-0" />
            <TurnLine v-bind="turnLine" pulsing @open="openStreamModal" />
          </div>
          <div v-else-if="turnDisplay === 'failed'" class="chat chat-start">
            <div class="chat-bubble chat-bubble-error text-sm">
              No reply arrived — this turn may have been lost. Re-send your message to try again.
            </div>
          </div>
          <!-- Local notices (login guidance, nudges, errors) — never the conversation. -->
          <template v-for="(m, i) in messages" :key="'n' + i">
            <div :class="['chat', 'chat-start']">
              <div :class="['chat-bubble', m.role === 'error' ? 'chat-bubble-error' : '']">{{ m.text }}</div>
            </div>
          </template>
        </div>

        <footer class="px-4 pb-4">
          <!-- The composer: Enter sends and Shift+Enter adds a line; `+`, a drop or a paste adds a file. -->
          <MessageInput :node-id="MESSAGES_NODE_ID" :people="toTag" placeholder="Describe a change…" :disabled="busy" @send="send">
            <Loader2 v-if="busy" class="size-4 animate-spin" /><ArrowUp v-else class="size-5" />
          </MessageInput>
        </footer>
      </section>

      <!-- Stage: the Universe page, the setup page or the preview. -->
      <section class="flex min-w-0 flex-1 flex-col" :class="{ 'bg-base-100': stageMode !== 'universe' }">
        <div class="flex-1 min-h-0 overflow-auto">
          <!-- Deleting, behind confirmations that never ride the URL. Outside the chain below, whose
               v-else belongs to the universe page's v-else-if. -->
          <ConfirmDelete
            v-if="confirmingAccount && stageMode === 'universe' && activeScope && nebula"
            :target="activeScope"
            what="this account"
            :scopes="nebula.client.scopes"
            @deleted="leaveTo(platformUrl('arrival'))"
            @cancel="confirmingAccount = false"
          />
          <HostWait v-if="waitingFor && activeScope" :key="waitingFor" :url="scopeUrl(waitingFor)"
            :setup-url="accountDominion ? scopeUrl(activeScope, { page: 'setup', app: parseId(waitingFor).galaxy! }) : undefined" />
          <AppSettings
            v-if="appSettingsOpen && activeScope && nebula"
            :galaxy="activeScope"
            :dominion="appDominion"
            :scopes="nebula.client.scopes"
            @close="navigate({ app: false })"
            @app-deleted="onAppDeleted"
          />

          <!-- Until the client connects. With no session it has already sent this page to log in. -->
          <div v-if="stageMode === 'connecting'" class="p-8 flex items-center gap-2 text-sm opacity-80" data-testid="connecting">
            <Loader2 class="size-4 animate-spin" /> Signing you in…
          </div>

          <!-- A new app's setup page, at `/setup/crm` on its account's host. -->
          <SetupPage
            v-else-if="stageMode === 'setup' && activeScope"
            :account="activeScope"
            :app="settingUp ?? null"
            :apps="universeApps"
            :store="nebula?.store"
            :dominion="accountDominion"
            :profile="myProfile"
            :form-open="aboutOpen || profileOpen"
            :upload="uploadPicture"
            :held-name="heldNameAt"
            :change-about="changeAbout"
            :save-about="saveAbout"
            :save-profile="saveProfile"
          />

          <!-- The Universe page: create an app, or open an existing one. -->
          <UniverseView
            v-else-if="stageMode === 'universe' && activeScope"
            :universe="activeScope"
            :store="nebula?.store"
            :dominion="accountDominion"
            :apps="universeApps"
            :create="overlay.create"
            :busy="busy"
            :error="createError"
            @create="onCreateApp"
            @create-open="(auto) => navigate({ create: true }, { replace: auto })"
            @create-close="navigate({ create: false })"
            @open="enterApp"
            @delete-account="confirmingAccount = true"
          />

          <!-- Live preview, below the tab in view: a row with Reload and the tab's address, then its
               frame, which loads when the tab first comes into view. -->
          <div v-else class="flex h-full w-full flex-col" data-testid="preview-window">
            <div class="flex items-center gap-1 border-b border-base-300 px-2 py-1" data-testid="preview-bar">
              <button class="btn btn-ghost btn-sm btn-square" :disabled="busy" title="Reload preview" @click="onReloadButton">
                <RotateCw class="size-4" />
              </button>
              <!-- The address the tab was opened at. The page is on another host, so Studio cannot
                   read where a person has since gone inside it. -->
              <span class="mr-1 min-w-0 flex-1 truncate rounded-field bg-base-200 px-3 py-1.5 text-sm" data-testid="preview-address"
                :title="tabUrl(inView)">{{ tabAddress }}</span>
              <div class="flex gap-1" role="group" aria-label="Preview size" data-testid="preview-sizes">
                <button v-for="w in PREVIEW_WIDTHS" :key="w.label" class="btn btn-sm btn-square"
                  :class="w === previewWidth ? 'btn-secondary' : 'btn-ghost'" :aria-pressed="w === previewWidth"
                  :title="`Preview at ${w.label.toLowerCase()} size`" :data-testid="`size-${w.label.toLowerCase()}`"
                  @click="selectSize(w.size)">
                  <Tablet v-if="w.size === 'tablet'" class="size-4" /><Smartphone v-else-if="w.size === 'phone'" class="size-4" /><Monitor v-else class="size-4" />
                </button>
              </div>
              <a class="btn btn-ghost btn-sm btn-square" :href="tabUrl(inView)" target="_blank" rel="noopener"
                title="Open this page in a new browser tab" data-testid="persona-open"><ExternalLink class="size-4" /></a>
              <button class="btn btn-ghost btn-sm btn-square" title="Copy the link to this page" data-testid="persona-copy"
                @click="copyPersonaLink(inView)"><Check v-if="copiedFor === inView" class="size-4" /><Copy v-else class="size-4" /></button>
            </div>
            <!-- While a turn runs the agent is writing this app's data, often from these same tabs,
                 so the window says so and takes no clicks. The tabs still switch, to watch. -->
            <div v-if="agentWorking" data-testid="preview-working">
              <progress class="progress progress-primary block h-1 w-full rounded-none"></progress>
              <p class="flex items-center gap-2 border-b border-base-300 bg-secondary/40 px-4 py-2 text-sm">
                <span class="loading loading-dots loading-xs" aria-hidden="true"></span>
                Lumenize is still working, so what you see here may change. The preview is locked until it finishes.
              </p>
            </div>
            <p v-if="frameNotices[inView]" class="border-b border-base-300 bg-secondary/40 px-4 py-2 text-sm" data-testid="preview-notice">{{ frameNotices[inView] }}</p>
            <div class="relative flex-1 min-h-0" :class="{ 'bg-base-200': previewWidth.size }">
              <!-- Every frame is laid out at the preview's size, one over another, and only the one in view shows.
                   `v-show` would give the others no width, and the agent measures a page in a tab nobody looks at. -->
              <iframe v-for="(frame, tab) in loadedFrames" :key="`${tab}:${frame.key}`"
                :ref="(el) => setFrameEl(String(tab), el)" :src="frame.url" class="absolute inset-0 mx-auto h-full bg-base-100" :class="[previewWidth.frame, tab === inView ? '' : 'invisible']"
                :title="tab === ME ? 'Preview' : `Preview as ${tab}`" @load="onFrameLoad(String(tab))" />
              <div v-if="agentWorking" class="absolute inset-0 z-10 cursor-progress bg-base-100/50" data-testid="preview-lock"></div>
            </div>
          </div>
        </div>
      </section>
    </div>
    <!-- This page's own name, picture and description: the account's on its page, the app's in Studio.
         Mounted only while `aboutFormOpens` says so, so it starts fresh from the entry each time.
         Last in the page, so it stacks above the empty account's create form, which opens beneath it. -->
    <AboutForm
      v-if="activeScope && aboutOpen && ownAbout"
      :kind="isWorkspace(activeScope) ? 'app' : 'account'"
      :slug="isWorkspace(activeScope) ? (activeScope.split('.')[1] ?? activeScope) : activeScope"
      :entry="ownAbout"
      :upload="uploadPicture"
      :save="saveAbout"
      @close="navigate({ about: false })"
    />
  </div>
</template>
