/**
 * Live self-verification harness — Bash entry point.
 *
 *   npx tsx apps/nebula/harness/drive.ts [scenario]   # default: message-roundtrip
 *   npx tsx apps/nebula/harness/drive.ts all          # sweep EVERY scenario, one boot each
 *   npx tsx apps/nebula/harness/drive.ts all --fast   # …skipping the ones that need Docker
 *   npx tsx apps/nebula/harness/drive.ts all --rerun  # …only those without a pass on this tree
 *   npx tsx apps/nebula/harness/drive.ts a b c        # sweep only the scenarios named
 *   npx tsx apps/nebula/harness/drive.ts --list       # load every scenario, boot nothing, list them
 *   HARNESS_DEBUG=1 npx tsx apps/nebula/harness/drive.ts   # stream wrangler-dev stdio
 *   HARNESS_LOG_WAIT_MS=60000 …                           # give up on a missing log line sooner
 *
 * A SIGINT or SIGTERM stops a run: a scenario keeps its capture, as a failure does, and cleans up;
 * a sweep starts nothing more and passes the signal to the scenarios running. A second one, two
 * seconds or more after the first, exits at once without cleanup.
 *
 * ⚠️ **Run the sweep after touching anything a scenario you did not write depends on** — a login
 * or consent semantic, `test/lib/email-login.ts`, a shared Studio screen. Nothing else will tell
 * you: `/live` is not in CI, so a broken scenario stays green-looking until someone runs it.
 *
 * Boots a fresh local `wrangler dev`, runs the named scenario against the *running* system,
 * tears the stack down, and **exits non-zero if any step fails** (the runnable gate the
 * `.claude/` skill wraps). One command: boot → identity → run scenario → inspect/assert →
 * wipe → report.
 *
 * @see tasks/archive/claude-live-verification.md
 */
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootDevStack, HAS_DOCKER, readDevVar, START_DOCKER, type DevStack } from './lib/harness';
import { stopOrphanedContainers } from './lib/containers';
import { hostSleptLine, HOST_SLEPT_MARK, watchForHostSleep } from './lib/host-sleep';
import { HARNESS_PATHS, LOCAL_STACK_EXTRA_PATHS, hashPaths, isFlake, namesToRerun, readRecord, scenarioPath, writeRecord } from './lib/sweep-record';
import type { ScenarioVerdict, SweepRecord } from './lib/sweep-record';
import { hostOrigin } from '@lumenize/mesh/client';
import { cloudflareCertificateApi, packNamesGalaxy } from '../src/certificate';
import { isStaleTestAccount, sweepStaleTestAccounts, sweepStaleTestPacks } from './lib/test-scopes';
import { superuserAccounts } from './lib/superuser-accounts';
import { installLocalhostLookup } from './lib/localhost-lookup';
import { deleteFoundedAccounts, sharedApp } from './lib/shared-app';
import { LEASE_ENV, sweepKeptApps } from './lib/kept-apps';
import { isKeptPack, poolSize } from './lib/kept-app-names';
import { ordersLine, watchPackOrders, type ListedPack } from './lib/pack-orders';
import { readSharedApp, RUN_ID } from './lib/shared-app-record';
import { readSweepCapture, startDeployedLogs } from './lib/deployed-logs';
import { waiting } from './lib/stdio';

/** A signal this soon after the first is the same stop, passed on by another process. */
const DUPLICATE_SIGNAL_MS = 2_000;
import * as messageRoundtrip from './scenarios/message-roundtrip';
import * as downwardDominion from './scenarios/downward-dominion';
import * as superuserEndToEnd from './scenarios/superuser-end-to-end';
import * as passageNotDominion from './scenarios/passage-not-dominion';
import * as studioChatReload from './scenarios/studio-chat-reload';
import * as turnstileCanary from './scenarios/turnstile-canary';
import * as impersonationExpiry from './scenarios/impersonation-expiry';
import * as impersonationLifecycle from './scenarios/impersonation-lifecycle';
import * as identityConvergence from './scenarios/identity-convergence';
import * as revokeIsTotal from './scenarios/revoke-is-total';
import * as profileTakeoverRefused from './scenarios/profile-takeover-refused';
import * as studioCodegenRest from './scenarios/studio-codegen-rest';
import * as upwardInviteRefused from './scenarios/upward-invite-refused';
import * as inviteRoundtrip from './scenarios/invite-roundtrip';
import * as nodeInviteRoundtrip from './scenarios/node-invite-roundtrip';
import * as galaxyBuildsItsTree from './scenarios/galaxy-builds-its-tree';
import * as grantsNamePeople from './scenarios/grants-name-people';
import * as appAgentProfile from './scenarios/app-agent-profile';
import * as agentsFilesAreData from './scenarios/agents-files-are-data';
import * as appAgentAnswers from './scenarios/app-agent-answers';
import * as appAgentSeesAndInvites from './scenarios/app-agent-sees-and-invites';
import * as appAgentRemembers from './scenarios/app-agent-remembers';
import * as appAgentSuggests from './scenarios/app-agent-suggests';
import * as appAgentInCompany from './scenarios/app-agent-in-company';
import * as studioInCompany from './scenarios/studio-in-company';
import * as appAgentTakesNoEarlyYes from './scenarios/app-agent-takes-no-early-yes';
import * as appChatPage from './scenarios/app-chat-page';
import * as appChatsOpen from './scenarios/app-chats-open';
import * as collaboratorReachesNoTenantStar from './scenarios/collaborator-reaches-no-tenant-star';
import * as devStarFollowsTheBuild from './scenarios/dev-star-follows-the-build';
import * as buildBox from './scenarios/build-box';
import * as refusalReachesTheModel from './scenarios/refusal-reaches-the-model';
import * as fourPartyChat from './scenarios/four-party-chat';
import * as waitingPostsAnswered from './scenarios/waiting-posts-answered';
import * as studioPostsNeverChange from './scenarios/studio-posts-never-change';
import * as roundsAsTheyLand from './scenarios/rounds-as-they-land';
import * as studioTakesInNewPosts from './scenarios/studio-takes-in-new-posts';
import * as agentInvites from './scenarios/agent-invites';
import * as loginTwoMemberships from './scenarios/login-two-memberships';
import * as signupOneEmail from './scenarios/signup-one-email';
import * as whoseAccountItWillBe from './scenarios/whose-account-it-will-be';
import * as someoneElseAskedForIt from './scenarios/someone-else-asked-for-it';
import * as inviteConsent from './scenarios/invite-consent';
import * as superuserFrontDoor from './scenarios/superuser-front-door';
import * as superuserJoin from './scenarios/superuser-join';
import * as authPagesRender from './scenarios/auth-pages-render';
import * as pagesCanBeRead from './scenarios/pages-can-be-read';
import * as tabIcons from './scenarios/tab-icons';
import * as studioSignedOutLanding from './scenarios/studio-signed-out-landing';
import * as everyPageHasAWayOut from './scenarios/every-page-has-a-way-out';
import * as studioOverlaysByUrl from './scenarios/studio-overlays-by-url';
import * as signupToFirstApp from './scenarios/signup-to-first-app';
import * as firstAppBuilt from './scenarios/first-app-built';
import * as broadcast120Subscribers from './scenarios/broadcast-120-subscribers';
import * as studioAsksForDecisions from './scenarios/studio-asks-for-decisions';
import * as studioGuidanceLoop from './scenarios/studio-guidance-loop';
import * as studioKeepsOrDropsTheChat from './scenarios/studio-keeps-or-drops-the-chat';
import * as studioSetsUpTheAgent from './scenarios/studio-sets-up-the-agent';
import * as studioShapesTheAgent from './scenarios/studio-shapes-the-agent';
import * as meshEntryReach from './scenarios/mesh-entry-reach';
import * as reaperVictimIsTheAddress from './scenarios/reaper-victim-is-the-address';
import * as gatewayStampsTheChain from './scenarios/gateway-stamps-the-chain';
import * as displayNamesReachSubscribers from './scenarios/display-names-reach-subscribers';
import * as starServesCurrentOntology from './scenarios/star-serves-current-ontology';
import * as grantNeedsANewSubscribe from './scenarios/grant-needs-a-new-subscribe';
import * as anyoneReads from './scenarios/anyone-reads';
import * as accountAndAppNames from './scenarios/account-and-app-names';
import * as studioShowsNames from './scenarios/studio-shows-names';
import * as pagesAskForNames from './scenarios/pages-ask-for-names';
import * as waitingPage from './scenarios/waiting-page';
import * as escapeClosesDialogs from './scenarios/escape-closes-dialogs';
import * as queryByFilter from './scenarios/query-by-filter';
import * as treeChangeMovesLists from './scenarios/tree-change-moves-lists';
import * as queryHoldsItsResult from './scenarios/query-holds-its-result';
import * as absentReadIsNull from './scenarios/absent-read-is-null';
import * as queryCatchesUp from './scenarios/query-catches-up';
import * as staleWriteCatchesUp from './scenarios/stale-write-catches-up';
import * as tabAtOneMoment from './scenarios/tab-at-one-moment';
import * as viewOpensInOneBatch from './scenarios/view-opens-in-one-batch';
import * as oneEngineAnswersEveryCall from './scenarios/one-engine-answers-every-call';
import * as syncAnswersInPages from './scenarios/sync-answers-in-pages';
import * as catchUpKeepsFailing from './scenarios/catch-up-keeps-failing';
import * as clientSenderPassage from './scenarios/client-sender-passage';
import * as nodeChainPassage from './scenarios/node-chain-passage';
import * as subscribeRefusalArrives from './scenarios/subscribe-refusal-arrives';
import * as clientRoutes from './scenarios/client-routes';
import * as unwrittenProfileHeals from './scenarios/unwritten-profile-heals';
import * as forgedContinuation from './scenarios/forged-continuation';
import * as lateAnswerDropped from './scenarios/late-answer-dropped';
import * as resubscribeWhenLost from './scenarios/resubscribe-when-lost';
import * as galaxyTreeFromAStar from './scenarios/galaxy-tree-from-a-star';
import * as pushSurvivesTokenLapse from './scenarios/push-survives-token-lapse';
import * as scopeHostsItsClients from './scenarios/scope-hosts-its-clients';
import * as deleteFromItsOwnPage from './scenarios/delete-from-its-own-page';
import * as redeployStrandsNoClient from './scenarios/redeploy-strands-no-client';
import * as deployCutsATurn from './scenarios/deploy-cuts-a-turn';
import * as scopeTeardown from './scenarios/scope-teardown';
import * as galaxyCap from './scenarios/galaxy-cap';
import * as claimLifecycle from './scenarios/claim-lifecycle';
import * as refreshReadsTheHost from './scenarios/refresh-reads-the-host';
import * as linksSignNobodyIn from './scenarios/links-sign-nobody-in';
import * as linksSignInOnce from './scenarios/links-sign-in-once';
import * as failedSendSaysTryAgain from './scenarios/failed-send-says-try-again';
import * as invitesLandOnTheirHost from './scenarios/invites-land-on-their-host';
import * as logoutEndsEveryHost from './scenarios/logout-ends-every-host';
import * as hostsAndFrames from './scenarios/hosts-and-frames';
import * as devTabFrame from './scenarios/dev-tab-frame';
import * as buildReachesEveryStudio from './scenarios/build-reaches-every-studio';
import * as bodiedGetAnswers from './scenarios/bodied-get-answers';
import * as sessionSurvivesTokenLapse from './scenarios/session-survives-token-lapse';
import * as homeAsksTheApp from './scenarios/home-asks-the-app';
import * as homeListsEveryProfile from './scenarios/home-lists-every-profile';
import * as logoutEverywhere from './scenarios/logout-everywhere';
import * as studioAppSettings from './scenarios/studio-app-settings';
import * as hostRule from './scenarios/host-rule';
import * as personaHost from './scenarios/persona-host';
import * as personaTabs from './scenarios/persona-tabs';
import * as castFromATab from './scenarios/cast-from-a-tab';
import * as sharedListsTurn from './scenarios/shared-lists-turn';
import * as certificateWake from './scenarios/certificate-wake';
import * as deletedOnCloudflare from './scenarios/deleted-on-cloudflare';
import * as eachTransactionGetsOneMoment from './scenarios/each-transaction-gets-one-moment';
import * as clientOutcome from './scenarios/client-outcome';
import * as storeAnswersInValues from './scenarios/store-answers-in-values';
import * as toastsInAnApp from './scenarios/toasts-in-an-app';
import * as fileRoundtrip from './scenarios/file-roundtrip';
import * as fileImageShows from './scenarios/file-image-shows';
import * as chatTakesFiles from './scenarios/chat-takes-files';
import * as modelSeesAFile from './scenarios/model-sees-a-file';
import * as modelPullsAReference from './scenarios/model-pulls-a-reference';
import * as resetThenBuild from './scenarios/reset-then-build';
import * as studioBuildsPhotoJournal from './scenarios/studio-builds-photo-journal';
import * as appCreatesItsNodes from './scenarios/app-creates-its-nodes';
// @ts-expect-error — plain JS with JSDoc types (no build in dev, workflow.md); shared with deploy-test.sh.
import { TEST_ORIGIN, TEST_PERSONA_MAIL_DOMAIN } from '../scripts/test-deploy-config.mjs';
import { isFromDevApp, pageCapture, pageCheck, type PageExpectations } from './lib/page-check';

/** This checkout's root, which the path of every workerd it started begins with. */
const CHECKOUT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A runnable scenario. `needsContainer` defaults to TRUE — the historical behaviour, and the safe
 * default: a scenario that quietly declares `false` and then touches `ctx.container` fails at the
 * point of use rather than at the precheck. Declare `false` only when the scenario genuinely never
 * drives a build (auth, impersonation, resources, subscriptions), which then removes the Docker
 * requirement for that boot entirely.
 */
interface Scenario extends PageExpectations {
  run: (stack: Awaited<ReturnType<typeof bootDevStack>>) => Promise<void>;
  needsContainer?: boolean;
  /**
   * Whether the scenario works in a Galaxy's own state: its chat, its builds, its source. On a
   * deployed target `drive.ts` then leases it a kept app, reset to what a fresh signup leaves
   * (`lib/kept-apps.ts`), so it orders no certificate pack. The scenario takes the app from
   * `scenarioApp`, which on a local stack hands back a fresh `test-` app as before.
   */
  needsGalaxy?: boolean;
  /**
   * `--var NAME:VALUE` overrides applied to THIS boot only, for a scenario whose subject is server
   * configuration the identity path reads. Never a `.dev.vars` mutation — it auto-reverts per boot.
   */
  bootVars?: Record<string, string>;
  /**
   * Process env this scenario needs, applied ONLY to its own child in a sweep (`drive.ts all`).
   *
   * ⚠️ **Per-scenario rather than exported to the shell, because these are mutually exclusive.**
   * `turnstile-canary` needs the gate ON; every other scenario posts to those same open routes
   * without a bypass token and gets a 403 if it is. Setting it globally for a sweep therefore
   * fails everything else — as it did, on the first hand-run of one.
   */
  sweepEnv?: Record<string, string>;
  /**
   * PARKED: a one-line reason this scenario is not run by the sweep. A red-first limb written
   * before its fix exists lands with one of these, and the phase that closes the hole removes it.
   *
   * ⚠️ **A parked scenario is REPORTED, never omitted.** `SCENARIOS` is the registry the sweep
   * reads, so a limb held back by simply not registering it is invisible — nothing prints, nothing
   * counts, and the only record that it was meant to exist is a task file that archives. The sweep
   * therefore prints every parked scenario with its reason and counts it apart from pass and fail.
   *
   * A DIRECT run (`drive.ts <name>`) still RUNS it, loudly. That is the whole point of parking
   * rather than deleting: the phase that wrote it watches it go red, and the phase that fixes the
   * hole watches it go green, both before the flag comes off.
   */
  skip?: string;
}

/** Registry of runnable scenarios (add new ones here — arbitrary, not a fixed test). */
const SCENARIOS: Record<string, Scenario> = {
  'message-roundtrip': messageRoundtrip,   // API driver round-trip + negative control
  'each-transaction-gets-one-moment': eachTransactionGetsOneMoment, // one moment per transaction, every op a snapshot, repeats recognized (no Docker)
  'client-outcome': clientOutcome, // a Client's method resolves only when it did what its name says, and rejects with a named Error otherwise (ADR-026) (no Docker, ~1 min)
  'store-answers-in-values': storeAnswersInValues, // what a page reads is a value it tests: a query handle holds no ids until its answer, and a refusal as readError (no Docker)
  'toasts-in-an-app': toastsInAnApp, // an app's build is held back for a .error read on a store entry; later, what a page cannot show reaches the person as a toast (Docker)
  'file-roundtrip': fileRoundtrip, // a page uploads a picture and reads it back; a reader without read is refused; bytes are written once; forty urls ask once; a deleted app's files go (Docker)
  'file-image-shows': fileImageShows, // forty FileImages: one tickets call at mount, nothing fetched below the fold, a lapsed ticket asked again, an empty frame without read (Docker)
  'chat-takes-files': chatTakesFiles, // Studio's chat: +, drop and paste each add a file; a reader sees them; 25 MiB refused; the PUT lands before the turn; an attached page runs no script
  'model-sees-a-file': modelSeesAFile, // the real model reads a drawn word, a Markdown file's word, names a .docx unreadable, and keeps the spec under docs/spec/
  'model-pulls-a-reference': modelPullsAReference, // the real model clones a repo, reads a chapter and a picture in it, pulls a change and removes it
  'reset-then-build': resetThenBuild, // a build after `git reset --hard` serves the earlier edit, and the next turn's record names the moved head
  'studio-builds-photo-journal': studioBuildsPhotoJournal, // the real model, asked for a photo journal, declares _File[], shows the photos with FileImage and loads them all before it prints (Docker, model)
  'downward-dominion': downwardDominion,        // real-login covering admin acts in a Star beneath; non-admin denied
  'superuser-end-to-end': superuserEndToEnd,    // real bootstrap login: verify → refresh → enumerate → Profile gate
  'passage-not-dominion': passageNotDominion,   // upward read RETURNS while upward write REFUSES; sibling Star refused
  'studio-chat-reload': studioChatReload,  // browser driver: login→chat→reload + capture
  'turnstile-canary': turnstileCanary,     // Turnstile ON (test secret) — gate + bypass + widget path
  'impersonation-expiry': impersonationExpiry, // impersonate() across a REAL token lapse (no Docker)
  'impersonation-lifecycle': impersonationLifecycle, // impersonate() end-to-end: identity → refusals → teardown
  'identity-convergence': identityConvergence, // one address, two real logins → ONE profileId (no fixture)
  'revoke-is-total': revokeIsTotal,            // two real sessions → a real 401 from a real server
  'profile-takeover-refused': profileTakeoverRefused, // manufactured scope dominion buys nothing (no fixture)
  'studio-codegen-rest': { ...studioCodegenRest, needsContainer: false }, // one real codegen turn over the Workers-AI REST transport — container-TOLERANT: a container-failed build step is a reported outcome, not a scenario failure
  'upward-invite-refused': upwardInviteRefused, // a real star admin's upward invite rejected by the facade's dominion message (no Docker)
  'invite-roundtrip': inviteRoundtrip,          // client.invite → facade → real email → click → acts through the bypass (no Docker)
  'node-invite-roundtrip': nodeInviteRoundtrip, // Star.resources.invite → both planes → real email → invitee acts at the node (no Docker)
  'galaxy-builds-its-tree': galaxyBuildsItsTree,  // a Galaxy builds its chat nodes at its start, and writes the agent's grant back when an admin has revoked it (no Docker)
  'app-agent-profile': appAgentProfile,  // an app's agent is called "Agent" until its admin names it, nobody else can, and a deletion clears it (no Docker)
  'app-chats-open': appChatsOpen,  // a chat is an orgTree node that grants the people in it, opened from a page, and everything about it is refused to anyone else (Docker: one build)
  'app-agent-answers': appAgentAnswers,  // the app's own agent does what a post in a chat asks, under the claims of the person who posted it, with the real model (Docker: one build)
  'app-agent-in-company': appAgentInCompany,  // in a chat two people share, the agent answers what is meant for it, and asks the person who can say yes (Docker: one build)
  'studio-in-company': studioInCompany,  // in Studio's chat with two people, the agent answers what is meant for it, and a post for the other person leaves nothing on either page (no Docker, ~2 min)
  'app-agent-takes-no-early-yes': appAgentTakesNoEarlyYes,  // people write "sure" about something else just before the agent asks to share their list, and it shares none (Docker: one build)
  'app-agent-remembers': appAgentRemembers,  // what a person tells an app's agent in one chat, it knows in another, and forgets when asked (Docker: one build)
  'app-agent-suggests': appAgentSuggests,  // an app's agent makes the suggestions its app asks for, and where it asks for them (Docker: one build)
  'app-agent-sees-and-invites': appAgentSeesAndInvites,  // the agent reads a picture, keeps it on a recipe, and invites a person by mail into a chat (Docker: one build)
  'app-chat-page': appChatPage,  // an app's chats on its own page, in browsers signed in as Sally and as Sam, with the real model (Docker: two builds)
  'agents-files-are-data': agentsFilesAreData,  // an app's AGENTS.md and agent settings: a collaborator writes them on the Galaxy, a .dev member reads them, another app's member is refused (no Docker)
  'grants-name-people': grantsNamePeople,  // every grant holds its person's profileId, from an invite, a starting grant or a later one, and a page shows the name (no Docker)
  'collaborator-reaches-no-tenant-star': collaboratorReachesNoTenantStar,  // a collaborator's two memberships reach nothing in a tenant's Star, from .dev's host, the app's page or the Star's own (no Docker)
  'dev-star-follows-the-build': devStarFollowsTheBuild, // the `.dev` Star runs the last landed build's row; a tenant installs nothing; Wipe reports a refusal
  'build-box': buildBox,                   // ephemeral build drive: per-step BuildReport, sequential + overlap + failed-bundle + serve readback (Docker)
  'refusal-reaches-the-model': refusalReachesTheModel, // a seeded v-memo is refused whole with its vapor.md pointer, then the real model's turn: each refused build stores its refusals (Docker)
  'four-party-chat': fourPartyChat,        // HEADLINE — owner + coach + invited collaborator + Nebula, one thread, attributed (no Docker)
  'waiting-posts-answered': waitingPostsAnswered, // two people post; each call runs under the claims of the post it names, and neither post ever shows as failed (no Docker)
  'studio-posts-never-change': studioPostsNeverChange, // nobody changes or deletes a post or a round of Studio's chat, a forged TurnSummary shows nowhere, and a deleted chat node comes back (no Docker)
  'rounds-as-they-land': roundsAsTheyLand, // a turn's rounds are stored by the agent as it runs, each call's result as it lands, before its message (no Docker)
  'studio-takes-in-new-posts': studioTakesInNewPosts, // a post that comes while Studio's agent works joins the turn, whose one reply answers both (no Docker)
  'agent-invites': agentInvites,            // the agent invites under the asker's claims; only an app's admin can; outcomes are posted to the chat (no Docker)
  // ── prove-then-choose: the login re-order, driven end to end on real mail (no Docker) ──────────
  'login-two-memberships': loginTwoMemberships, // one email → a session per membership; the multi-membership dead end is gone
  'signup-one-email': signupOneEmail,           // signing up costs exactly ONE email, whichever page it starts on — asserted by counting real mail
  'whose-account-it-will-be': whoseAccountItWillBe, // the signup form shows whose account it will be, and founds it for no one else
  'someone-else-asked-for-it': someoneElseAskedForIt, // the person a stranger's letter went to reports it: the link and the stranger's proof stop, and it is logged once (no Docker)
  'invite-consent': inviteConsent,              // an invitation is an OFFER: Home, modal, consent — pre-accept + decline limbs
  'superuser-front-door': superuserFrontDoor,   // the superuser logs in like anyone else and consents to the platform root
  'superuser-join': superuserJoin,              // a coaching session: front door → Home → a user's app → working there as the user
  'auth-pages-render': authPagesRender,         // the auth screens RENDER — content, never a status code (browser)
  'pages-can-be-read': pagesCanBeRead,          // no text on the platform pages, the account's page or Studio is too faint, in light and in dark (browser)
  'tab-icons': tabIcons,                        // a tab shows its app's or account's picture, our mark on our own pages, and nothing of ours to an app's people (browser)
  'studio-signed-out-landing': studioSignedOutLanding, // signed out, Studio is ONE landing — no chat rail; Sign in is the auth SPA's door (browser)
  'every-page-has-a-way-out': everyPageHasAWayOut,     // a Star's page with no app, /auth/emails, /auth/logout and Studio each lead to Home, which stays (browser)
  'studio-overlays-by-url': studioOverlaysByUrl,       // the profile editor, manage panel and create form open ONLY by URL; Back closes (browser)
  // ── the browser lane for a stranger's first hour: signup → first app → first build ──────────
  'signup-to-first-app': signupToFirstApp,       // the whole clean signup, driven by CLICKING — the app is created through the UI, never by API (no Docker)
  'first-app-built': firstAppBuilt,              // a prompt typed in the rendered composer produces a built app in the preview (Docker)
  'broadcast-120-subscribers': broadcast120Subscribers, // one commit to 120 subscribers on one query all lands — the ONLY test anywhere past a hundred targets (no Docker)
  // ── the guidance tree: the MODEL in the loop, observed — limbs reported, never gated ───────
  'studio-guidance-loop': studioGuidanceLoop,   // a stated convention lands in AGENTS.md and holds; a data-bound request uses resources; skills activate (no Docker; REST lane; ~10 real turns)
  'studio-asks-for-decisions': studioAsksForDecisions, // the real model keeps a plan's open questions, brings them one at a time with a recommendation, and asks another way when told (no Docker; 3 real turns)
  'studio-keeps-or-drops-the-chat': studioKeepsOrDropsTheChat, // the real model writes a family's app with its chat and no grant at the root, then takes the chat out for good (Docker; ~5 real turns)
  'studio-sets-up-the-agent': studioSetsUpTheAgent,  // Studio's agent sets an app's agent up from a script, and asks nothing that was already said (Docker: two apps built)
  'studio-shapes-the-agent': studioShapesTheAgent, // the real model names an app's agent, changes what it is told, and reads back what it did (Docker: one build; ~3 real turns)
  // ── what a logged-in browser session reaches past `@mesh` — red until the executor closes it ──
  'mesh-entry-reach': meshEntryReach,           // every chain a remote caller must not run, refused past a real gate (no Docker)
  'reaper-victim-is-the-address': reaperVictimIsTheAddress,  // a forged reply reaps nobody; a real disconnect still reaps (no Docker)
  'gateway-stamps-the-chain': gatewayStampsTheChain,        // a tab's appended hop reaches no subscriber row and no co-member's guard (no Docker)
  'display-names-reach-subscribers': displayNamesReachSubscribers, // consent's nickname lands at a first accept and reaches a live subscriber at a later one (no Docker)
  // ── a Star converges on its Galaxy's CURRENT ontology, never on the asking tab's ──────────
  'star-serves-current-ontology': starServesCurrentOntology, // a stale tab cannot move a Star; a reverted ontology is served (Docker — three real builds)
  'grant-needs-a-new-subscribe': grantNeedsANewSubscribe, // a refused subscribe holds its Error, and a grant reaches the page only when it subscribes again (Docker — one real build)
  'anyone-reads': anyoneReads, // a grant to anyone gives read to a member no admin named, and nothing more; an invite beneath it writes its own grant (Docker — one real build)
  'account-and-app-names': accountAndAppNames, // anyone reads the account's name and the app's through client.at; only the tree at their own mesh node lets an update land
  'studio-shows-names': studioShowsNames, // Studio and the account's page show each name read through the store, a slug where there is none, and a picture only from the picture route
  'pages-ask-for-names': pagesAskForNames, // the account's page and Studio each ask an admin for the scope's name in the ?about form, open it from the avatar menu, and never ask a reader or a named scope
  'waiting-page': waitingPage, // a new app is waited for on its account's /setup/crm, which offers what is still empty and opens Studio by itself unless something is unsaved
  'escape-closes-dialogs': escapeClosesDialogs, // Escape closes Profile, the transcript, About and Create an app, and takes each overlay out of the URL (no Docker)
  'query-by-filter': queryByFilter, // a member's filter delivers the Deals he may read, and a write moves one out of it (Docker — one real build)
  'tree-change-moves-lists': treeChangeMovesLists, // an edge, a delete and an undelete move todos through members' open lists, awake and asleep (Docker — one real build)
  'query-holds-its-result': queryHoldsItsResult, // a page's lists hold their result: rows draw with no subscription, a commit is one message (no Docker)
  'absent-read-is-null': absentReadIsNull, // a read of an id nothing holds is undefined, then null; a later create replaces it, and a paint in flight keeps (no Docker)
  'query-catches-up': queryCatchesUp, // a page back past the grace period catches its lists up from its moments, reading nothing from the start (no Docker)
  'stale-write-catches-up': staleWriteCatchesUp, // a write refused as stale brings its tab to the refusal's moment before its handler runs, or skips when it is there (no Docker)
  'tab-at-one-moment': tabAtOneMoment, // a save during a batch waits for its step, the writer's tab applies the host's version of its save, and a cut batch starts again from the tab's moment (no Docker)
  'view-opens-in-one-batch': viewOpensInOneBatch, // a view's subscriptions reach its host as one batch, an added list's batch names the held ones and waits for a running one, and a batch is applied in one step (no Docker)
  'one-engine-answers-every-call': oneEngineAnswersEveryCall, // a read answers each page as of the moment it began, through the tree as it stood; a filter names any path of a row; a batch names its query as its subscription stored it (no Docker)
  'sync-answers-in-pages': syncAnswersInPages, // a batch answers in pages that each end under the host's figures, holds each named subscription after its page, removes what it no longer names, and refuses a malformed call whole (no Docker)
  'catch-up-keeps-failing': catchUpKeepsFailing, // a catch-up that fails is tried again, and three failures in a row stop the Client with an OutOfSyncError, the count carried across a reconnect and reset by a success (no Docker)
  // ── a call from another tab reaches the receiving Client, which refuses it ─────────────────
  'client-sender-passage': clientSenderPassage, // a tab's call to another tab is refused by the receiving Client, before it decodes the chain (no Docker)
  'node-chain-passage': nodeChainPassage, // every real profile id answers, NEBULA_SUB's included, though none is a UUID (no Docker)
  'subscribe-refusal-arrives': subscribeRefusalArrives, // a refused subscribe rejects at once, refused before or after the ack (no Docker)
  'client-routes': clientRoutes, // a Client's frame runs in place, goes by a declared route, or is refused before anything wakes (no Docker)
  'unwritten-profile-heals': unwrittenProfileHeals, // a page subscribed to a Profile nobody wrote hears its first write, at its own write or its next socket (no Docker, ~1 min)
  'forged-continuation': forgedContinuation, // a Client aims its continuation only at itself; only `lmz` offered → 426 (no Docker)
  'late-answer-dropped': lateAnswerDropped, // an answer meant for an earlier load is dropped by the Client that receives it (no Docker)
  'resubscribe-when-lost': resubscribeWhenLost, // every new connection restores what a Client holds, after a freeze, a rotation, a drop past the grace period, a new admin verdict or sub (no Docker)
  'galaxy-tree-from-a-star': galaxyTreeFromAStar, // a Star's page holds its Galaxy's tree under the Galaxy's address: subscribe, version, pair, refusals, roster, repair, reconnect, reaper (no Docker)
  'push-survives-token-lapse': pushSurvivesTokenLapse, // a push that meets an expired token waits for the reconnect; a revoked session's never arrives (no Docker, ~3 min)
  'scope-hosts-its-clients': scopeHostsItsClients, // /gateway/{id} on a scope's host lands on that scope's node; refusals wake none; a deletion closes 4410 (no Docker)
  'delete-from-its-own-page': deleteFromItsOwnPage, // deleting an app or an account from its own page lands somewhere that exists; the scope's pages stop (no Docker)
  'redeploy-strands-no-client': redeployStrandsNoClient, // after a redeploy a change still reaches every tab its host held, whatever the sockets did; deployed only, with HARNESS_REDEPLOY=1 (no Docker)
  'deploy-cuts-a-turn': deployCutsATurn, // a deploy with an immediate code update cuts a turn, and the Galaxy's next construction takes it up again, to its reply; deployed only, with HARNESS_REDEPLOY=1
  'scope-teardown': scopeTeardown, // the facade's creates and deletes wipe Durable Objects server-side; records name the page (no Docker)
  'galaxy-cap': galaxyCap, // one owner cannot pass MAX_GALAXIES_PER_OWNER at create or signup; the root counts none (no Docker)
  'claim-lifecycle': claimLifecycle, // nothing enters a Star its founder has not accepted; a founding acceptance wipes its scopes; every founding, acceptance and consume records (no Docker)
  'refresh-reads-the-host': refreshReadsTheHost, // which cookies the refresh reads, which membership it picks, and a dead cookie's expiry (no Docker)
  'links-sign-nobody-in': linksSignNobodyIn, // an image, a navigation or a rendered page signs nobody in; an invite pre-fills only for an accepted someone (no Docker)
  'links-sign-in-once': linksSignInOnce, // a link's button spends it, every replay finds it used, the cap refuses on the page (no Docker)
  'failed-send-says-try-again': failedSendSaysTryAgain, // a send the provider refuses answers 502 "try again" to a Star's claim, a login and a signup link (no Docker)
  'invites-land-on-their-host': invitesLandOnTheirHost, // a re-invite lands on its host; a 401 with a pending membership offers consent (no Docker)
  'logout-ends-every-host': logoutEndsEveryHost, // one logout ends every host, records each sub, and is bounded (no Docker)
  'hosts-and-frames': hostsAndFrames, // each host gets its own page, token and framing; no scope page reads Home's data (no Docker)
  'dev-tab-frame': devTabFrame, // Studio frames its dev tab; pushes, logout and a tokenless tab keep to their own sessions (Docker)
  'build-reaches-every-studio': buildReachesEveryStudio, // a landing reaches every Studio, each frame reloads at its URL or keeps its banner (Docker)
  'bodied-get-answers': bodiedGetAnswers, // a GET or HEAD carrying an empty body answers as a plain one on the platform host
  'session-survives-token-lapse': sessionSurvivesTokenLapse, // a real 15-minute lapse, renewed through the platform host (no Docker, ~16 min)
  // ── every action lives on the page that owns it ─────────────────────────────────────────────
  'home-asks-the-app': homeAsksTheApp, // nobody is sent to an empty page unasked: Home asks each workspace and tenant, and no other site reads the answer (no Docker)
  'home-lists-every-profile': homeListsEveryProfile, // Home groups by Profile, marks what needs a fresh login, acts on nothing, steps aside for one app (no Docker)
  'logout-everywhere': logoutEverywhere, // the Profile page's link ends a session on a device this browser never saw, and records whose (no Docker)
  'studio-app-settings': studioAppSettings, // Studio lists its tenants and deletes one; a caller without dominion is refused by the facade (no Docker)
  // ── passage and dominion read the host's scope ──────────────────────────────────────────────
  'host-rule': hostRule, // a token acts from its host: dominion down, passage up, the facade refuses below the parent (no Docker)
  'persona-host': personaHost, // a persona is invited by mail, accepted by the Worker's handler, and opened by an admin through the impersonation mint (no Docker)
  'persona-tabs': personaTabs, // Studio's tabs from docs/personas.md; the me tab builds the cast, and each persona's tab is that member's own page
  'cast-from-a-tab': castFromATab, // the real model builds a cast and a persona's data with run_in_tab, in the asker's Studio and nobody else's
  'shared-lists-turn': sharedListsTurn, // the real model is asked for lists a user shares; what it builds is reported, never gated
  'certificate-wake': certificateWake, // a create or acceptance wakes its galaxy's certificate order by name; nothing else does (no Docker)
  'deleted-on-cloudflare': deletedOnCloudflare, // a deletion leaves no pack and no stored data, read from Cloudflare's API; deployed only (no Docker)
  'app-creates-its-nodes': appCreatesItsNodes, // an app's onNewOntologyVersion makes its nodes before `.dev` records the version; a throw records nothing (Docker — real builds)
};

/**
 * Run EVERY registered scenario, one fresh boot each, and report a table.
 *
 * ⚠️ **This exists because the registry is a suite that nothing runs.** `/live` is not in CI, so a
 * change to a shared login semantic silently breaks the scenarios someone else wrote, and the
 * breakage surfaces whenever the next person happens to run one — which for a scenario nobody has
 * touched in a month is never. Measured 2026-09-01: a build shipped its own five scenarios green
 * while breaking NINE of the seventeen that came before it, none of which any vitest suite could
 * see. One command is the difference between finding that in four minutes and not finding it.
 *
 * A CHILD PROCESS per scenario, deliberately: each needs its own `wrangler dev` with its own
 * `bootVars`, `sweepEnv` values are mutually exclusive (see `Scenario.sweepEnv`), and a scenario
 * that leaks a handle or wedges a workerd cannot then take the rest of the sweep with it.
 *
 * EVERY child's output is kept — one file per scenario under a per-sweep directory in the OS
 * temp dir, named beside each failure in the summary. Until 2026-09-06 a red's evidence died
 * with the process (only `HARNESS_DEBUG` printed it), which is how three `first-app-built`
 * 404s in one day went unattributed: the limb's own manifest line was printed and lost.
 *
 * A SOURCE EDIT DURING THE SWEEP IS DETECTED, not trusted to discipline: the files `wrangler
 * dev` watches are fingerprinted at boot and re-checked around every scenario. A save there
 * hot-reloads every later child's Worker, and a reload mid-request answers 503 — five phantom
 * reds in a row on 2026-09-05 (`live.md`). When it trips the sweep says so once, tags every
 * result from that scenario on as belonging to no tree, and exits non-zero.
 *
 * `--concurrency=N` RUNS N SCENARIOS AT ONCE, AGAINST A DEPLOYED TARGET ONLY. A deployed scenario
 * spends most of its time waiting on Cloudflare — a new app's certificate, a teardown's listing —
 * so overlapping those waits is where a deployed sweep's two hours go. A local sweep refuses it: each
 * scenario boots a `wrangler dev` and the sweep clears stray `workerd` processes between them, which
 * a neighbour would lose. Three things keep concurrent scenarios apart. Each founds accounts of its
 * own under `testSlug`. The run's shared app is founded here before any scenario starts, since two
 * first callers would each found one. And a scenario whose `bootVars` name the bootstrap address
 * signs in as the one deployed superuser, whose mail every such scenario waits on, so those run one
 * at a time. A failure under concurrency that passes alone is contention: say so, never retry it away.
 *
 * With N above 1 the LONGEST START FIRST, by each scenario's duration in the last sweep on the same
 * venue, which every sweep records in `durations-{venue}.json` beside its kept outputs. A scenario
 * with no record starts first too, so a new one cannot become the run's long tail. On 2026-10-07 the
 * 20-minute `deleted-on-cloudflare` started last at concurrency 2 and kept the run going long after
 * everything else had finished.
 *
 * `--rerun` RUNS ONLY WHAT HAS NOT PASSED ON THE TREE IN FRONT OF IT. Every sweep records each
 * scenario's verdict as it finishes, against the code the stack runs, the harness's own code and
 * the scenario's file (`lib/sweep-record.ts`). A rerun on the same tree skips each scenario that
 * passed from the file it has now, so a fix confined to a scenario reruns that scenario, and a sweep
 * stopped part way resumes where it stopped. Any edit to the code or the harness changes the tree,
 * and a rerun then runs everything. A scenario that failed on a tree and passes when run again on it
 * is reported as a flake, never as a fix.
 *
 * NAMING TWO OR MORE SCENARIOS SWEEPS ONLY THOSE (`only`), into the same record, so a deployed
 * pass of the scenarios a build touched can be resumed with `--rerun` as a full sweep can. A
 * parked scenario named that way runs, as it does when named alone.
 *
 * A FAILURE THE HOST SLEPT UNDER IS NOT RECORDED. The scenario's own run says so (`lib/host-sleep.ts`),
 * and its verdict is evidence of nothing, as a stopped one's is: a rerun runs it again, and a pass
 * there is not called a flake.
 */
async function sweep(fast: boolean, concurrency: number, rerun: boolean, only?: string[]): Promise<void> {
  const deployed = Boolean(process.env.HARNESS_TARGET_URL);
  if (concurrency > 1 && !deployed) {
    console.error('[harness] --concurrency needs HARNESS_TARGET_URL: a local sweep boots a wrangler dev per scenario and clears workerd between them');
    process.exitCode = 2;
    return;
  }
  const { spawn, spawnSync } = await import('node:child_process');
  const { mkdirSync, writeFileSync, readdirSync, readFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join, resolve, dirname } = await import('node:path');
  const logDir = join(tmpdir(), 'lumenize-sweep', new Date().toISOString().replace(/[:.]/g, '-'));
  mkdirSync(logDir, { recursive: true });
  // Before any request of the sweep's own, so no object of this run is running when the tail
  // attaches, which would reset it about five minutes later (`startSweepCapture`).
  const capture = deployed ? await startSweepCapture(logDir, process.env.HARNESS_TARGET_URL!) : undefined;
  process.on('exit', () => capture?.stop());
  await sweepStalePacks();
  if (deployed) await sweepStaleAccounts(process.env.HARNESS_TARGET_URL!);
  // A record-mode run passes whatever its pages said, so its passes are no evidence for `--rerun`.
  if (process.env.HARNESS_PAGE_CHECK === 'record') {
    console.error('[harness] HARNESS_PAGE_CHECK=record runs one scenario at a time, never a sweep: a sweep would record passes the page check fails');
    process.exit(2);
  }
  const runId = RUN_ID;
  const sweepStarted = Date.now();
  const registered = (only ?? Object.keys(SCENARIOS))
    .filter((n) => !fast || (SCENARIOS[n].needsContainer ?? true) === false);
  // PARKED scenarios are reported, never omitted — a limb held back by absence is a limb nobody
  // can see. They are listed before the run so the count at the top is the count that will print.
  const parked = only ? [] : registered.filter((n) => SCENARIOS[n].skip !== undefined);
  const names = only ? registered : registered.filter((n) => SCENARIOS[n].skip === undefined);
  const durationsFile = join(tmpdir(), 'lumenize-sweep', `durations-${deployed ? 'deployed' : 'local'}.json`);
  let durations: Record<string, number> = {};
  try { durations = JSON.parse(readFileSync(durationsFile, 'utf8')) as Record<string, number>; } catch { /* first sweep on this venue */ }
  // Longest first, a scenario with no record before any (stable, so ties keep registration order).
  if (concurrency > 1) names.sort((a, b) => (durations[b] ?? Infinity) - (durations[a] ?? Infinity));
  // The watched tree: the Worker's own source, the packages it bundles, and the container
  // image's context, hashed by CONTENT. A modification time also moves when an editor or a tool
  // saves a file unchanged, which tripped this once with nothing edited (2026-10-04).
  const repoRoot = resolve(dirname(process.argv[1]!), '..', '..', '..');
  const watched = ['apps/nebula/src', 'apps/nebula/container',
    ...readdirSync(join(repoRoot, 'packages')).map((p) => `packages/${p}/src`)];
  const fingerprint = (): string => hashPaths(repoRoot, watched);
  const booted = fingerprint();

  // What this sweep's passes are evidence about, and with `--rerun` the scenarios still owed one.
  const recordFile = join(tmpdir(), 'lumenize-sweep', `results-${deployed ? 'deployed' : 'local'}.json`);
  const record = readRecord(recordFile);
  const harnessHash = hashPaths(repoRoot, HARNESS_PATHS);
  const tree = deployed
    ? await deployedTree(process.env.HARNESS_TARGET_URL!, record, harnessHash, repoRoot)
    : { id: `local:${hashPaths(repoRoot, [...watched, ...LOCAL_STACK_EXTRA_PATHS])}:${harnessHash}` };
  const fileHashOf = (name: string): string => hashPaths(repoRoot, [scenarioPath(name)]);
  const verdicts: Record<string, ScenarioVerdict> =
    tree.id !== undefined && record?.tree === tree.id ? { ...record.scenarios } : {};
  let toRun = names;
  if (tree.id === undefined) {
    console.error(`[harness] no verdict from this sweep is kept for --rerun: ${tree.why}`);
  } else if (rerun && record?.tree !== tree.id) {
    console.error('[harness] --rerun: the code or the harness changed since the last sweep on this venue, so every scenario runs');
  } else if (rerun) {
    toRun = namesToRerun(names, record, tree.id, fileHashOf);
    console.error(`[harness] --rerun: ${names.length - toRun.length} passed on this tree already, so ${toRun.length} run`);
  }
  // Refused before the first boot: each such scenario would otherwise fail on its own, two seconds
  // apiece, and the sweep would read as a dozen broken scenarios (2026-12-22, a cloud session whose
  // container had restarted).
  const needDocker = deployed ? [] : toRun.filter((n) => SCENARIOS[n].needsContainer ?? true);
  if (needDocker.length > 0 && !HAS_DOCKER) {
    console.error(`[harness] no Docker daemon is reachable, and ${needDocker.length} of these ${toRun.length} scenarios need one. ${START_DOCKER} \`--fast\` skips them.`);
    process.exitCode = 3;
    return;
  }
  const flakes: string[] = [];

  console.error(`[harness] sweeping ${toRun.length} scenario(s)${fast ? ' (container-free only)' : ''} — each one's output kept under ${logDir}`);
  for (const n of parked) console.error(`⏭️  ${n.padEnd(26)} PARKED — ${SCENARIOS[n].skip}`);
  console.error('');
  let taintedFrom: string | undefined;
  const checkTree = (name: string): void => {
    if (taintedFrom === undefined && fingerprint() !== booted) {
      taintedFrom = name;
      console.error(`\n⚠️  source under wrangler dev's watch changed since this sweep booted — every result from "${name}" on belongs to no tree (live.md: a sweep and a source save cannot overlap)\n`);
    }
  };

  const results: Array<{ name: string; ok: boolean; secs: string; detail: string; tainted: boolean }> = [];
  const allPacks = appPacks();
  const packs = allPacks && (async () => livePacks(await allPacks()));
  // A failed first listing leaves no baseline, and every pack already on the zone would count as
  // ordered, so such a run prints no count.
  const listedBefore = allPacks ? await allPacks().catch(() => undefined) : undefined;
  const packsBefore = new Set((listedBefore ?? []).map((p) => p.id));
  const orders = allPacks && listedBefore && watchPackOrders(allPacks, packsBefore);
  let peakPacks = 0;
  if (concurrency > 1) {
    const app = await sharedApp(deployedStack(process.env.HARNESS_TARGET_URL!), readDevVar('TEST_TOKEN'));
    console.error(`[harness] ${concurrency} at a time; the run's shared app is ${app.galaxy}\n`);
  }
  // One superuser scenario at a time on a deployed target: they share one inbox (see above).
  const signsInAsSuperuser = (name: string): boolean =>
    deployed && SCENARIOS[name].bootVars?.AUTH_BOOTSTRAP_EMAIL !== undefined;
  let superuserTurn: Promise<void> = Promise.resolve();
  const inSuperuserTurn = async (run: () => Promise<void>): Promise<void> => {
    const previous = superuserTurn;
    let release!: () => void;
    superuserTurn = new Promise((resolve) => { release = resolve; });
    await previous;
    try { await run(); } finally { release(); }
  };
  // A signal stops the sweep: nothing more starts, and each running scenario gets the signal in its
  // own process group, so it keeps its capture and cleans up. A second signal is passed on and ends
  // the sweep, and each scenario then exits without cleanup.
  const running = new Set<number>();
  let stoppedBy: NodeJS.Signals | undefined;
  let stoppedAt = 0;
  const stopSweep = (signal: NodeJS.Signals) => {
    // `npx`, `tsx` and a terminal each pass a Ctrl-C on, so one stop can arrive more than once.
    if (stoppedBy !== undefined && Date.now() - stoppedAt < DUPLICATE_SIGNAL_MS) return;
    const again = stoppedBy !== undefined;
    stoppedBy = signal;
    stoppedAt = Date.now();
    console.error(again ? `[harness] ${signal} again: passing it on and exiting`
      : `[harness] ${signal}: no further scenario starts; passing it on to the ${running.size} running`);
    for (const pid of running) { try { process.kill(-pid, signal); } catch { /* already gone */ } }
    if (again) process.exit(130);
  };
  process.on('SIGINT', stopSweep);
  process.on('SIGTERM', stopSweep);
  // One kept app per scenario that may run at once, and one more. A scenario that leases takes the
  // lowest free index and hands it back when it ends, so no two running scenarios share a Galaxy.
  const freeLeases = Array.from({ length: poolSize(concurrency) }, (_, i) => i);
  const runScenario = async (name: string): Promise<void> => {
    const t0 = Date.now();
    checkTree(name);
    const lease = deployed && SCENARIOS[name].needsGalaxy ? freeLeases.shift() : undefined;
    if (deployed && SCENARIOS[name].needsGalaxy && lease === undefined) throw new Error(`no free lease for ${name}`);
    // A stray workerd from a previous scenario starves the next one's boot and its alarms, which
    // reads as a flaky scenario rather than as contention (`testing.md`). Only a local sweep boots
    // one: a deployed sweep has none to clear. Only this checkout's are killed, matched by the
    // path of the binary they run, so another repo's test run on the same machine is left alone;
    // a vitest suite or an `npm run dev` in this checkout still goes down with them.
    if (!process.env.HARNESS_TARGET_URL) {
      spawnSync('pkill', ['-9', '-f', `${CHECKOUT_ROOT}/.*workerd`], { stdio: 'ignore' });
      stopOrphanedContainers();
    }
    // Re-exec the DOCUMENTED command rather than `node <this file>`: this is a `.ts` entry point,
    // so a bare node spawn exits instantly with a loader error — which the sweep would then report
    // as seventeen failing scenarios in 0.1 s each. (It did, on the first run.)
    if (concurrency > 1) console.error(`▶  ${name}`);
    const child = spawn(
      'npx',
      ['tsx', process.argv[1]!, name],
      {
        // The parent swept stale packs once already, so each child skips it; and every child is
        // one run, so on a deployed target they share one app (lib/shared-app.ts).
        // On a deployed target each child reads the sweep's capture rather than attaching a tail.
        env: {
          ...process.env, ...SCENARIOS[name].sweepEnv, HARNESS_PACKS_SWEPT: '1', HARNESS_RUN_ID: runId,
          ...(capture && { HARNESS_SWEEP_CAPTURE: capture.path }),
          ...(lease !== undefined && { [LEASE_ENV]: String(lease) }),
        },
        // Its own process group, so a signal reaches it once, from the sweep, and reaches its stack too.
        detached: true,
      },
    );
    if (child.pid !== undefined) running.add(child.pid);
    let out = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.on('data', (chunk) => { out += chunk; });
    const status = await new Promise<number | null>((resolve) => child.on('close', resolve));
    if (child.pid !== undefined) running.delete(child.pid);
    if (lease !== undefined) { freeLeases.push(lease); freeLeases.sort((a, b) => a - b); }
    writeFileSync(join(logDir, `${name}.log`), out);
    const ok = status === 0;
    const slept = !ok && out.includes(HOST_SLEPT_MARK);
    // The line under the scenario's own failure header comes first: the stack's stdio can print
    // an Error line earlier, as Studio's vite does for a dropped socket.
    const detail = ok ? '' : `${slept ? '(the host slept under it) ' : ''}`
      + (/FAILED after [\d.]+s[^\n]*:\n(.+)/.exec(out)?.[1]
        ?? /^(?:\[harness\] fatal: )?(?:AssertionError|\w*Error)(?: \[\w+\])?:.*$/m.exec(out)?.[0]
        ?? '(see the kept output)').slice(0, 120);
    checkTree(name); // an edit DURING this scenario taints it too
    const tainted = taintedFrom !== undefined;
    // A scenario that ends after a stop was cut short by it, so its result is evidence of nothing.
    if (!tainted && !slept && stoppedBy === undefined && tree.id !== undefined) {
      const file = fileHashOf(name);
      if (isFlake(verdicts[name], file, ok)) flakes.push(name);
      verdicts[name] = { ok, file, at: new Date().toISOString() };
      writeRecord(recordFile, { tree: tree.id, scenarios: verdicts });
    }
    results.push({ name, ok, secs: ((Date.now() - t0) / 1000).toFixed(1), detail, tainted });
    durations[name] = Math.round((Date.now() - t0) / 1000);
    writeFileSync(durationsFile, JSON.stringify(durations, null, 2));
    console.error(`${ok ? '✅' : '❌'} ${name.padEnd(26)} ${results.at(-1)!.secs}s ${detail}${tainted ? ' (source changed mid-sweep)' : ''}`);
    if (!ok && process.env.HARNESS_DEBUG) console.error(out);
    if (packs) peakPacks = Math.max(peakPacks, (await packs().catch(() => [])).length);
    await orders?.poll();
  };
  const queue = [...toRun];
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    for (let name = queue.shift(); name !== undefined && stoppedBy === undefined; name = queue.shift()) {
      const next = name;
      await (signsInAsSuperuser(next) ? inSuperuserTurn(() => runScenario(next)) : runScenario(next));
    }
  }));
  capture?.stop();
  // The last scenario's containers, which no later scenario's cleanup will stop.
  if (!process.env.HARNESS_TARGET_URL) stopOrphanedContainers();
  // On a deployed target, what the run left. Its shared app keeps its pack until the stale-pack
  // sweep takes it, three days on. Any other pack the run added was left by a scenario's cleanup,
  // which reports and never throws, so a leak fails a sweep whose scenarios all passed.
  // A Galaxy deletes its pack a few seconds after the harness's deletion returns, and the listing
  // marks it `pending_deletion` only after that, so a pack is listed again for up to a minute
  // before it counts as left behind. A listing that fails keeps the one before it.
  const leaked: string[] = [];
  if (packs) {
    let left = await packs().catch((e: Error) => { console.error(`[harness] ⚠️  packs could not be listed: ${e.message}`); return []; });
    const shared = readSharedApp(DEPLOYED_STACK_ID, runId);
    const sharedHost = shared && new URL(hostOrigin({ kind: 'scope', scope: shared.galaxy }, TEST_ORIGIN)).hostname;
    const zoneHost = new URL(TEST_ORIGIN).hostname;
    const leftBehind = (p: { id: string; hosts: string[] }): boolean =>
      !packsBefore.has(p.id) && !(sharedHost !== undefined && packNamesGalaxy(p.hosts, sharedHost))
      && !isKeptPack(p.hosts, zoneHost);
    for (let waited = 0; left.some(leftBehind) && waited < PACK_SETTLE_MS; waited += PACK_RELIST_MS) {
      console.error(`[harness] a pack this run added is still listed: ${left.filter(leftBehind).flatMap((p) => p.hosts).join(', ')}; listing again in ${PACK_RELIST_MS / 1000} s`);
      await new Promise((r) => setTimeout(r, PACK_RELIST_MS));
      left = await packs().catch(() => left);
    }
    const added = left.filter((p) => !packsBefore.has(p.id));
    console.log(orders ? `\n${ordersLine(await orders.stop())}` : '\n[harness] certificate packs ordered by this run: unknown, since the zone could not be listed at its start');
    console.log(`[harness] app packs on the zone: ${left.length}, ${added.length} added by this run (peak ${Math.max(peakPacks, left.length)})`);
    for (const p of added) {
      const name = p.hosts.filter((h) => !h.startsWith('*.')).join(', ');
      const ours = sharedHost !== undefined && packNamesGalaxy(p.hosts, sharedHost);
      const kept = isKeptPack(p.hosts, zoneHost);
      console.log(`  📜 ${name}${ours ? " — the run's shared app" : kept ? ' — a kept app, founded now' : ' — left behind'}`);
      if (!ours && !kept) leaked.push(name);
    }
  }

  const failed = results.filter((r) => !r.ok);
  const wall = ((Date.now() - sweepStarted) / 60_000).toFixed(1);
  const passedEarlier = names.length - toRun.length;
  console.log(`\n[harness] ${results.length - failed.length}/${results.length} passed${passedEarlier > 0 ? `, ${passedEarlier} more passed earlier on this tree` : ''}${parked.length > 0 ? `, ${parked.length} parked` : ''} in ${wall} min, ${concurrency} at a time`);
  for (const n of flakes) {
    console.log(`  ⚠️  ${n} — failed on this tree before and passed now, from the same file: a flake. Say so where the sweep is reported; never retry it away`);
  }
  for (const n of parked) console.log(`  ⏭️  ${n} — PARKED, not run: ${SCENARIOS[n].skip}`);
  for (const f of failed) console.log(`  ❌ ${f.name} — ${f.detail}\n     output: ${join(logDir, `${f.name}.log`)}`);
  if (failed.length > 0) console.log(`  (every scenario's full output is under ${logDir})`);
  if (leaked.length > 0 && failed.length === 0) {
    console.log(`\n❌ every scenario passed, yet ${leaked.length} pack(s) were left behind: a cleanup failed`);
    process.exitCode = 1;
  }
  if (taintedFrom !== undefined) {
    console.log(`\n⚠️  the source changed during the sweep — results from "${taintedFrom}" on belong to no tree; re-run the sweep`);
  }
  if (failed.length > 0 || taintedFrom !== undefined) process.exitCode = 1;
  if (stoppedBy !== undefined) {
    console.log(`\n🛑 the sweep was stopped by ${stoppedBy}: ${toRun.length - results.length} scenario(s) never started; the same command with \`--rerun\` resumes it`);
    process.exitCode = 130;
  }
}

/**
 * On a deployed target, delete the `test-` accounts older than the account sweep's window
 * (`lib/test-scopes.ts`), as the deployed superuser, once per sweep and before any scenario runs:
 * the superuser scenarios read Home, which lists fifty accounts at most. A single scenario's run
 * leaves this to the next sweep, since a sweep's superuser scenarios would race it for the
 * superuser's mail. It then deletes an earlier generation's kept apps, and the old tenant Stars
 * beneath the current ones (`lib/kept-apps.ts`).
 */
async function sweepStaleAccounts(target: string): Promise<void> {
  try {
    const api = await superuserAccounts(deployedStack(target), readDevVar('TEST_TOKEN'));
    const now = new Date();
    const deleted = await sweepStaleTestAccounts(api, (universe) => isStaleTestAccount(universe, now),
      (line) => console.error(`[harness] ${line}`));
    console.error(`[harness] swept ${deleted.length} stale test account(s)`);
    await sweepKeptApps(deployedStack(target), readDevVar('TEST_TOKEN'), api, (line) => console.error(`[harness] ${line}`), now);
  } catch (e) {
    // A failed sign-in or listing leaves the accounts for the next sweep; it is no reason to skip this one.
    console.error(`[harness] ⚠️  the stale-account sweep failed: ${(e as Error).message}`);
  }
}

/**
 * On a deployed target, delete the test zone's certificate packs older than the sweep's window
 * (`lib/test-scopes.ts`), once per run. A local stack orders no packs, so it sweeps nothing. A run
 * without the test zone's token and id in `.dev.vars` still runs, and says the packs went unswept.
 */
async function sweepStalePacks(): Promise<void> {
  if (!process.env.HARNESS_TARGET_URL || process.env.HARNESS_PACKS_SWEPT) return;
  let token: string;
  let zoneId: string;
  try {
    token = readDevVar('TEST_CERTIFICATE_API_TOKEN');
    zoneId = readDevVar('TEST_CERTIFICATE_ZONE_ID');
  } catch {
    console.error('[harness] ⚠️  no TEST_CERTIFICATE_API_TOKEN / TEST_CERTIFICATE_ZONE_ID in .dev.vars — '
      + "stale test packs are not swept, and the test zone's pack count only grows");
    return;
  }
  const zoneHost = new URL(TEST_ORIGIN).hostname;
  try {
    const deleted = await sweepStaleTestPacks(cloudflareCertificateApi(zoneId, token), zoneHost, new Date(),
      (line) => console.error(`[harness] ${line}`));
    console.error(`[harness] swept ${deleted.length} stale test pack(s) on ${zoneHost}`);
  } catch (e) {
    // A failed listing leaves the packs for the next run; it is no reason to skip this one.
    console.error(`[harness] ⚠️  the stale-pack sweep failed: ${(e as Error).message}`);
  }
}

/**
 * On a deployed target, the zone's packs that name an app's host — two labels or more beneath the
 * zone, so the zone's own Universal pack is never counted — or `undefined` where packs cannot be
 * read: a local stack orders none, and a run without the zone's token reads none.
 */
/** How long a pack a cleanup should have deleted may stay listed before it counts as left behind. */
const PACK_SETTLE_MS = 60_000;
const PACK_RELIST_MS = 10_000;

/** The packs still in use: a deleted pack stays listed `pending_deletion` for ten minutes and more. */
function livePacks(packs: ListedPack[]): ListedPack[] {
  return packs.filter((p) => p.status !== 'pending_deletion' && p.status !== 'deleted');
}

/** The zone's app packs in every status, on a deployed target. */
function appPacks(): (() => Promise<ListedPack[]>) | undefined {
  if (!process.env.HARNESS_TARGET_URL) return undefined;
  let api: ReturnType<typeof cloudflareCertificateApi>;
  try {
    api = cloudflareCertificateApi(readDevVar('TEST_CERTIFICATE_ZONE_ID'), readDevVar('TEST_CERTIFICATE_API_TOKEN'));
  } catch {
    return undefined;
  }
  const zoneDepth = new URL(TEST_ORIGIN).hostname.split('.').length;
  return async () => (await api.list())
    .filter((p) => p.hosts.some((h) => h.replace(/^\*\./, '').split('.').length >= zoneDepth + 2));
}

/**
 * The tree a deployed sweep's passes are evidence about: the commit the target was deployed from,
 * which `/_version` confirms without naming it, and the harness's own code. A deploy carrying
 * uncommitted changes has no commit that names it, so no verdict on it is kept for a rerun.
 */
async function deployedTree(
  target: string, record: SweepRecord | undefined, harnessHash: string, repoRoot: string,
): Promise<{ id?: string; why?: string }> {
  const { spawnSync } = await import('node:child_process');
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).stdout.trim();
  const recorded = record?.tree.startsWith('deployed:') ? record.tree.split(':')[1] : undefined;
  for (const sha of new Set([recorded, head].filter((s): s is string => Boolean(s)))) {
    let answer: { match?: boolean; dirty?: boolean };
    try {
      answer = await (await fetch(new URL(`/_version?sha=${sha}`, target))).json() as typeof answer;
    } catch (e) {
      return { why: `the target's /_version did not answer (${(e as Error).message})` };
    }
    if (answer.dirty) return { why: 'the target was deployed with uncommitted changes, which no commit names' };
    if (answer.match) return { id: `deployed:${sha}:${harnessHash}` };
  }
  return { why: "the target runs neither HEAD nor the last sweep's commit" };
}

/** The deployed test target's stack id, which keys its run's shared app (`lib/shared-app-record.ts`). */
const DEPLOYED_STACK_ID = `deployed:${TEST_ORIGIN}`;

/** The deployed test Worker, which `scripts/deploy-test.sh` names the same way. */
const TEST_WORKER = process.env.TEST_WORKER_NAME ?? 'test-nebula';

/**
 * A deployed stack whose `logs` is the test Worker's own lines, from a `wrangler tail` filled in by
 * Workers Logs (`lib/deployed-logs.ts`), so a limb that reads them runs in both venues. Under a sweep
 * it reads the sweep's capture from where it stood when the scenario started; run alone, it starts
 * a capture of its own, live before the scenario's first request. Either stops with the stack.
 */
async function withDeployedLogs(stack: Omit<DevStack, 'logs'>): Promise<DevStack> {
  const shared = process.env.HARNESS_SWEEP_CAPTURE;
  const logs = shared !== undefined
    ? readSweepCapture(shared)
    : await startDeployedLogs(TEST_WORKER, () => fetch(`${stack.baseUrl}/_version?sha=tail-probe`));
  return { ...stack, logs: logs.text, cleanup: async () => { logs.stop(); await stack.cleanup(); } };
}

/**
 * A deployed sweep's one capture of the test Worker's lines, kept in `<logDir>/<worker>.log`, which
 * each scenario reads through `HARNESS_SWEEP_CAPTURE`. One tail serves the whole sweep because a tail
 * attaching or detaching is a code update for the Worker, which resets every object running on it
 * about five minutes later (`experiments/abort-neighbor/RESULTS.md`). A tail per scenario reset
 * whichever scenario ran beside it.
 */
async function startSweepCapture(logDir: string, target: string): Promise<{ path: string; stop: () => void }> {
  const path = join(logDir, `${TEST_WORKER}.log`);
  let fd: number | undefined = openSync(path, 'a');
  try {
    const logs = await startDeployedLogs(TEST_WORKER,
      () => fetch(`${deployedStack(target).baseUrl}/_version?sha=tail-probe`),
      (text) => { if (fd !== undefined) writeSync(fd, text); });
    console.error(`[harness] one tail of ${TEST_WORKER} for the sweep, kept in ${path}`);
    return {
      path,
      stop: () => {
        if (fd === undefined) return;
        logs.stop();
        closeSync(fd);
        fd = undefined;
      },
    };
  } catch (e) {
    closeSync(fd);
    throw e;
  }
}

/** The deployed target as a stack: nothing booted, so nothing to tear down. */
function deployedStack(target: string): Omit<DevStack, 'logs'> {
  return {
    // The target's platform host, wherever HARNESS_TARGET_URL points on it: every session route
    // answers there. The only deployed target is the test one, whose origin its config names.
    id: DEPLOYED_STACK_ID,
    baseUrl: hostOrigin({ kind: 'platform' }, TEST_ORIGIN, target),
    origin: TEST_ORIGIN,
    personaMailDomain: TEST_PERSONA_MAIL_DOMAIN,
    signingKey: readDevVar('JWT_PRIVATE_KEY_BLUE'),
    activeKey: 'BLUE' as const,
    // ⚠️ State on a deployed target SURVIVES the run — scenarios provision fresh scopes per run,
    // which is what keeps repeat runs from colliding.
    cleanup: async () => {},
  };
}

installLocalhostLookup();

/**
 * Boot variables from the shell, `HARNESS_BOOT_VARS=NAME:VALUE,NAME:VALUE`, laid over a scenario's
 * own `bootVars` on every boot the run makes, a sweep's children included. They are for a choice no
 * scenario owns, such as which model Studio calls, so one set of scenarios can be compared under
 * two configurations. `bootDevStack` refuses a name the generated `Env` does not declare.
 */
function shellBootVars(): Record<string, string> {
  const raw = process.env.HARNESS_BOOT_VARS;
  if (!raw) return {};
  return Object.fromEntries(raw.split(',').filter(Boolean).map((pair) => {
    const i = pair.indexOf(':');
    if (i <= 0) throw new Error(`HARNESS_BOOT_VARS: "${pair}" is not NAME:VALUE`);
    return [pair.slice(0, i), pair.slice(i + 1)];
  }));
}

/**
 * Hold the deployed target `target` for this run, or say who holds it. A lease resets a kept app's
 * Galaxy, so a second run against the same target would reset a Galaxy under the first one's
 * scenario. The lock is a file in this machine's temp directory naming the holder's process, so a
 * holder that died leaves nothing in the way. A sweep's children run under their parent's hold.
 */
function holdTarget(target: string): boolean {
  if (process.env.HARNESS_TARGET_HELD === '1') return true;
  const dir = join(tmpdir(), 'lumenize-sweep');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `target-${createHash('sha256').update(target).digest('hex').slice(0, 16)}.lock`);
  for (;;) {
    try {
      writeFileSync(file, String(process.pid), { flag: 'wx' });
      break;
    } catch (e) {
      if ((e as { code?: string }).code !== 'EEXIST') throw e;
      const holder = Number(readFileSync(file, 'utf8'));
      let alive = false;
      try { process.kill(holder, 0); alive = true; } catch { /* gone */ }
      if (alive) {
        console.error(`[harness] another drive.ts (pid ${holder}) is running against ${target}; one run at a time resets its kept apps`);
        return false;
      }
      rmSync(file, { force: true });
    }
  }
  process.on('exit', () => { try { if (readFileSync(file, 'utf8') === String(process.pid)) rmSync(file, { force: true }); } catch { /* gone */ } });
  process.env.HARNESS_TARGET_HELD = '1';
  return true;
}

/** A single deployed run's watch on the packs it orders; a sweep keeps its own. */
let singleRunOrders: ReturnType<typeof watchPackOrders> | undefined;

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  // Reaching here means Node loaded every scenario and everything each imports, `src` included.
  // The `test` script of `apps/nebula` runs this, so a `src` import Node cannot load, such as the
  // root barrel of `@lumenize/resources`, which reaches `cloudflare:workers`, fails `npm test`
  // and CI. The harness's type check cannot see that: the types resolve, and only the load fails.
  if (argv.includes('--list')) {
    const names = Object.entries(SCENARIOS).map(([n, sc]) => (sc.skip === undefined ? n : `${n} (parked)`));
    console.log(`[harness] loaded ${names.length} scenarios in Node: ${names.join(', ')}`);
    return;
  }
  const named = argv.filter((a) => !a.startsWith('-'));
  const name = named[0] ?? 'message-roundtrip';
  const unknown = named.filter((n) => n !== 'all' && !SCENARIOS[n]);
  if (named.length > 1 && (named.includes('all') || unknown.length > 0)) {
    console.error(named.includes('all')
      ? '[harness] "all" takes no scenario names beside it'
      : `[harness] unknown scenario(s): ${unknown.join(', ')}`);
    process.exitCode = 2;
    return;
  }
  if (process.env.HARNESS_TARGET_URL && !holdTarget(process.env.HARNESS_TARGET_URL)) {
    process.exitCode = 2;
    return;
  }
  if (name === 'all' || named.length > 1) {
    const flag = argv.find((a) => a.startsWith('--concurrency'));
    const concurrency = flag === undefined ? 1 : Number(/^--concurrency=(\d+)$/.exec(flag)?.[1]);
    if (!Number.isInteger(concurrency) || concurrency < 1) {
      console.error(`[harness] "${flag}": write it --concurrency=N with N at least 1`);
      process.exitCode = 2;
      return;
    }
    return sweep(argv.includes('--fast'), concurrency, argv.includes('--rerun'),
      name === 'all' ? undefined : [...new Set(named)]);
  }

  const scenario = SCENARIOS[name];
  if (!scenario) {
    const known = Object.entries(SCENARIOS)
      .map(([n, sc]) => (sc.skip === undefined ? n : `${n} (parked)`))
      .join(', ');
    console.error(`[harness] unknown scenario "${name}". Known: all, ${known}`);
    process.exitCode = 2;
    return;
  }
  const needsContainer = scenario.needsContainer ?? true;
  // A direct run of a PARKED scenario still runs it — that is what parking is for: the phase that
  // writes a red-first limb watches it fail here, and the phase that closes the hole watches it
  // pass, both before the flag comes off. The sweep is the venue that holds back.
  if (scenario.skip !== undefined) {
    console.error(`[harness] ⚠️  "${name}" is PARKED (the sweep does not run it) — ${scenario.skip}`);
    console.error('[harness] running it anyway, because you named it directly.');
  }

  // DEPLOYED target — run the very same scenarios against a real Worker instead of a
  // local boot. Both venues run the FULL contract, including the mount-dependent limbs:
  // local `wrangler dev` never passes `/dev/fuse` to the container it starts (verified
  // by `docker inspect`: Devices=null, CapAdd=null), so `computerd` materializes the
  // synced /workspace subtree onto the container's real disk instead of kernel-mounting
  // it — functionally equivalent for a build (corrected 2026-08-29; "a build can only
  // fail locally" was the root-level-seeding bug, not the fallback). A deployed run
  // still earns its keep as the real-FUSE + real-infra check.
  // ⚠️ The target must carry the SAME JWT secrets as `.dev.vars`
  // — a scenario that mints (rung 3) signs with the local key, and every rung-1 login
  // rides the deployed worker's own issuer.
  //   npm run deploy:test && HARNESS_TARGET_URL=<url> npx tsx apps/nebula/harness/drive.ts build-box
  const target = process.env.HARNESS_TARGET_URL;
  if (target && process.env.HARNESS_BOOT_VARS) {
    // A deployed target boots nothing, so the variables would go unread and the run would read as theirs.
    console.error('[harness] HARNESS_BOOT_VARS applies to a local boot; a deployed target runs its own vars.');
    process.exitCode = 2;
    return;
  }
  if (!target && needsContainer && !HAS_DOCKER) {
    console.error(`[harness] no Docker daemon is reachable — the build-box image builds at boot. ${START_DOCKER}`);
    process.exitCode = 3;
    return;
  }

  if (target) {
    console.error(`[harness] DEPLOYED target — no local boot: ${target}`);
    // A run of one scenario leases the pool's first app; a sweep's child is handed its index.
    if (scenario.needsGalaxy && process.env[LEASE_ENV] === undefined) process.env[LEASE_ENV] = '0';
    await sweepStalePacks();
    // A sweep counts its children's orders itself.
    const allPacks = process.env.HARNESS_PACKS_SWEPT ? undefined : appPacks();
    const listedBefore = allPacks ? await allPacks().catch(() => undefined) : undefined;
    if (allPacks && listedBefore) singleRunOrders = watchPackOrders(allPacks, new Set(listedBefore.map((p) => p.id)));
  } else {
    console.error(needsContainer
      ? '[harness] booting a fresh local wrangler dev (cold build-box image build can take a few minutes)…'
      : '[harness] booting a fresh local wrangler dev WITHOUT the build box (no Docker needed)…');
  }
  const stack: DevStack = target
    ? await withDeployedLogs(deployedStack(target))
    : await bootDevStack({ withContainer: needsContainer, vars: { ...scenario.bootVars, ...shellBootVars() } });
  const t0 = Date.now();
  const secs = () => ((Date.now() - t0) / 1000).toFixed(1);
  const hostSleep = watchForHostSleep();
  // The Worker's own side of the story, kept with the red: the last of the dev stack's
  // stdio (its debug markers under the booted `DEBUG` namespaces). A red that only
  // quotes the scenario's assertion cannot be attributed — 2026-09-06's `build-box` 404
  // had four green build reports behind it and nothing said what the dist did.
  const keepCapture = () => {
    const stdio = stack.logs();
    if (stdio) {
      const lines = stdio.split('\n');
      console.error(`── ${target ? `${TEST_WORKER}'s tail and Workers Logs` : 'dev stack stdio'}, last ${Math.min(lines.length, 400)} of ${lines.length} lines ──`);
      console.error(lines.slice(-400).join('\n'));
      // The whole capture as well: a deployed one carries every client's traffic on the target,
      // so the line a limb missed is often far above the last 400.
      const file = join(tmpdir(), `lumenize-${name}-${new Date().toISOString().replace(/[:.]/g, '-')}.log`);
      writeFileSync(file, stdio);
      console.error(`── the whole capture: ${file}`);
    }
  };
  // Every account the scenario founded, deleted as its owner, pass or fail, which hands back the
  // certificate pack its app ordered on a deployed target (lib/shared-app.ts).
  // Locally a stack's storage goes with the stack and it ordered no pack, so nothing is handed back.
  let cleanedUp: Promise<void> | undefined;
  const cleanup = () => (cleanedUp ??= (async () => {
    if (process.env.HARNESS_TARGET_URL) {
      await deleteFoundedAccounts(stack, readDevVar('TEST_TOKEN'), (line) => console.error(`[harness] cleanup: ${line}`));
    }
    await stack.cleanup();
  })());
  // A signal stops the run where it stands, keeping the capture and cleaning up, so an agent that
  // already sees what it needs need not sit out an eleven-minute wait. A second one exits at once.
  let stoppedBy: NodeJS.Signals | undefined;
  let stoppedAt = 0;
  const stop = (signal: NodeJS.Signals) => {
    // `npx`, `tsx` and a terminal each pass a Ctrl-C on, so one stop can arrive more than once.
    if (stoppedBy !== undefined && Date.now() - stoppedAt < DUPLICATE_SIGNAL_MS) return;
    if (stoppedBy !== undefined) {
      console.error(`[harness] ${signal} again: exiting without cleanup`);
      process.exit(130);
    }
    stoppedBy = signal;
    stoppedAt = Date.now();
    process.exitCode = 130;
    console.error(`🛑 harness scenario "${name}" STOPPED by ${signal} after ${secs()}s`
      + `${waiting.what !== undefined ? `, waiting for ${waiting.what}` : ''}`);
    keepCapture();
    void cleanup().catch((e: Error) => console.error(`[harness] cleanup failed: ${e.message}`)).finally(() => process.exit(130));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  // A rejection nothing awaited would otherwise end Node before the `finally` below runs, leaving
  // the stack up under no parent and keeping no capture. It fails the run as a throw does: it says
  // whether the host slept, and gives a deployed capture's lines in flight the same moment.
  let rejected: Promise<void> | undefined;
  process.on('unhandledRejection', (reason) => {
    if (rejected !== undefined || stoppedBy !== undefined) return;
    process.exitCode = 1;
    console.error(`❌ harness scenario "${name}" FAILED after ${secs()}s, on a rejection nothing awaited:`);
    console.error(reason instanceof Error ? (reason.stack ?? reason.message) : String(reason));
    for (const gap of hostSleep.gaps()) console.error(hostSleptLine(gap));
    rejected = (async () => {
      if (target) await new Promise((r) => setTimeout(r, 10_000));
      keepCapture();
      await cleanup();
    })().catch((e: Error) => console.error(`[harness] cleanup failed: ${e.message}`)).finally(() => process.exit(1));
  });
  try {
    console.error(`[harness] booted at ${stack.baseUrl} — running scenario "${name}"…`);
    await scenario.run(stack);
    // What the pages said that the scenario did not declare (`lib/page-check.ts`).
    const findings = pageCheck(pageCapture, scenario);
    if (scenario.modelWritesTheApp) {
      for (const line of pageCapture.errors.filter(isFromDevApp)) console.error(`  ⚠️ an error on the page of the app that the model writes: ${line.slice(0, 200)}`);
    }
    if (process.env.HARNESS_PAGE_CHECK === 'record') for (const f of findings) console.log(`[page-check] ${f}`);
    else if (findings.length > 0) throw new Error(`the pages said what "${name}" does not declare:\n  - ${findings.join('\n  - ')}`);
    if (stoppedBy === undefined && rejected === undefined) console.log(`✅ harness scenario "${name}" PASSED (${secs()}s)`);
  } catch (err) {
    // A stopped run has said why already, and its scenario then fails on the stack it lost. So
    // has a run failed by a rejection nothing awaited.
    if (stoppedBy !== undefined || rejected !== undefined) return;
    console.error(`❌ harness scenario "${name}" FAILED after ${secs()}s:`);
    console.error(err instanceof Error ? (err.stack ?? err.message) : String(err));
    for (const gap of hostSleep.gaps()) console.error(hostSleptLine(gap));
    // A deployed capture delivers an invocation's lines when it ends; give the ones in flight a
    // moment, since the line a limb missed is often among them.
    if (target) await new Promise((r) => setTimeout(r, 10_000));
    keepCapture();
    process.exitCode = 1;
  } finally {
    // A rejection's own path keeps the capture after its settle, then cleans up and exits.
    await (rejected ?? cleanup());
    if (singleRunOrders) console.log(ordersLine(await singleRunOrders.stop()));
  }
}

main()
  .catch((err) => {
    console.error('[harness] fatal:', err instanceof Error ? (err.stack ?? err.message) : String(err));
    process.exitCode = 1;
  })
  .finally(() => {
    // Hard-exit after the verdict + teardown: a scenario that throws MID-FLIGHT leaves whatever it
    // had open (client WebSockets, waiters) still holding the event loop, so the process prints its
    // failure and then hangs — indistinguishable from a slow boot to the caller. The verdict is
    // already printed and the stack cleaned up; nothing after this is worth waiting for.
    process.exit(process.exitCode ?? 0);
  });
