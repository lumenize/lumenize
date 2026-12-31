<script setup lang="ts">
/**
 * Home — where a person chooses what to enter, and consents to each membership.
 *
 * Home lives on the platform host, which holds a refresh cookie per membership and gives a page no
 * token. So it reads one route, `POST /auth/home-summary`, authenticated by those cookies: a summary
 * per Profile they resolve to, the scopes of the cookies whose memberships are still pending, and the
 * scope and admin bit of each live cookie it read. One browser can hold several people's sessions, so
 * each Profile gets a card of its own.
 *
 * Home acts on no scope. Every row links to the host that can act on it: entering a scope, adding an
 * app on its account's page, deleting an account there. What it asks of this host is the summary, the
 * consent pair, and the two that say whom the signup page is for, all about the cookies.
 *
 * ⚠️ **A row's decisions are NOT made in this template.** `rowAction` names what a row offers, and its
 * badge, its press and whether it can be pressed all follow that. It is in `home-logic.ts` with the
 * rest, so each is assertable. See that file's header for why.
 *
 * **Home asks each workspace and tenant the person has joined whether it has something to show**
 * (`ask-app.ts`), all at once. Nobody is sent to an empty page without choosing it: `/` and an Accept
 * stay here instead, and the row says why. Pressing a row goes there whatever its host answered.
 *
 * **Every move into a scope's host waits for that host to answer** (`HostWait`). An Accept moves to
 * the accepted row's own page, as its emailed link does. The account's host answers at once; an app's
 * may still be waiting for its certificate. Someone who may write at the app's account then waits on
 * its setup page there, and anyone else on the count-up here, instead of a certificate error.
 *
 * ⚠️ **Accept re-reads the summary before it navigates or re-renders.** Taking up a membership can
 * change what the tree contains rather than just how one row looks — accepting the platform root
 * reveals its first level of descendants, which were withheld while the membership was unaccepted —
 * so patching the row in place would leave the screen showing a tree the server no longer agrees
 * with.
 */
import { viewState, leaveTo, scopeUrl, platformUrl } from '../view-state';
import { ref, reactive, onMounted, computed } from 'vue';
import LogOut from '~icons/lucide/log-out';
import Plus from '~icons/lucide/plus';
import Trash2 from '~icons/lucide/trash-2';
import { askApp } from './ask-app';
import { acceptMembership, readConsent, type AcceptedAs, type Consent } from './consent';
import ConsentModal from './ConsentModal.vue';
import RowBadge from './RowBadge.vue';
import { mayGoStraightIn } from './routes';
import { answerTo, drain, post, UNREACHABLE } from './post';
import HostWait from '../HostWait.vue';
import {
  appsToAsk, countOf, homeFastForward, nameOf, offersAccountActions, offersAppDelete, rendersExpanded, rowAction,
  rowLists, rowNote, sendsUnpressed, setupAppFor, signedInEmails, surfaceFor, unlistedPending,
  type AppAnswer, type HomeSummary, type Row, type ScopeNode,
} from './home-logic';

const home = ref<HomeSummary | undefined>();
const error = ref('');
const loading = ref(true);
/** The pending row whose consent is open. */
const consent = ref<Consent | undefined>();
const accepting = ref(false);
/** The scope whose page this one is entering once its host answers. `replace` takes this page out of
 *  the history, for one that would only send the person on again. */
const waitingFor = ref<{ scope: string; replace: boolean } | undefined>();
/** Where that wait is held, for someone who may write at the app's account. */
const setupUrl = computed(() => {
  const setup = waitingFor.value && setupAppFor(waitingFor.value.scope, home.value?.held ?? []);
  return setup && scopeUrl(setup.account, { page: 'setup', app: setup.app });
});
/** The one place this person can go, if there is only one. */
const onlyPlace = computed(() => home.value && homeFastForward(home.value));
/** Where a visit to this page is taken, once there is something to see. */
const straightIn = computed(() => mayGoStraightIn(viewState.value.pathname) ? onlyPlace.value : undefined);

/** The memberships that wait and that no card lists. */
const unlisted = computed(() => (home.value ? unlistedPending(home.value) : []));

/** What `email`'s row offers. */
const actionOf = (row: Row, email: string) => rowAction(row, email, home.value!);

/** What each app answered, filled in as they do. */
const answers = reactive<Record<string, AppAnswer>>({});
const asked = new Map<string, Promise<AppAnswer>>();
/** Whether there is something to see at `scope`, asked once however often it is wanted. */
function ask(scope: string): Promise<AppAnswer> {
  let answer = asked.get(scope);
  if (!answer) asked.set(scope, answer = askApp(scope).then((said) => answers[scope] = said));
  return answer;
}
const noteOf = (row: ScopeNode) => rowNote(row.scope, answers[row.scope], onlyPlace.value === row.scope);

/** The summary, or `undefined` when no cookie of this browser covers anything. */
async function loadHome(): Promise<HomeSummary | undefined> {
  const resp = await post('/auth/home-summary');
  if (resp.status === 401) { await drain(resp); return undefined; }
  if (!resp.ok) { await drain(resp); throw new Error(`home-summary ${resp.status}`); }
  return await resp.json() as HomeSummary;
}

let presses = 0;
/** Open the consent to the membership waiting at `scope`, unless another row is pressed meanwhile.
 *  One that cannot be read shows no card: the card says who put the membership there, and a guess at
 *  that could warn off someone invited. */
async function openConsent(scope: string) {
  if (accepting.value) return; // its card was closed, and this list is about to be read again
  const press = ++presses;
  const { consent: read } = await readConsent(scope);
  if (press !== presses) return;
  consent.value = read;
  if (!read) error.value = 'Could not open that one. Reload the page to try again.';
}

/** Do what the row offers. */
function press(row: Row, email: string) {
  const loginFor = (page: string) => platformUrl('login', { return_to: page });
  switch (actionOf(row, email)) {
    case 'invitation':
    case 'confirm': void openConsent(row.scope); return;
    // Its letter returns to the login page, which then draws the consent. The app's own page could
    // not send the person there: one with nothing built runs no code of ours.
    case 'sign-in-to-accept': leaveTo(loginFor(loginFor(scopeUrl(row.scope)))); return;
    case 'sign-in-again': leaveTo(loginFor(scopeUrl(row.scope))); return;
    case 'open': waitingFor.value = { scope: row.scope, replace: false };
  }
}

async function accept(names: AcceptedAs) {
  const taken = consent.value;
  if (!taken) return;
  const { scope } = taken;
  /** Say why, unless the card was closed: the row still offers what it did. */
  const fail = (why: string) => { if (consent.value === taken) error.value = why; };
  accepting.value = true;
  try {
    const { refused } = await acceptMembership(scope, names);
    if (refused) { fail(refused.error_description); return; }
    // The accepted row's own page, even where a fresh visit would fast-forward past it.
    const target = surfaceFor(scope);
    const [loaded, answer] = await Promise.all([loadHome(), target && ask(target)]);
    home.value = loaded; // re-read rather than patched — see the header
    // Escape closed the card meanwhile: they have joined, and stay on the list that now says so.
    if (consent.value !== taken) return;
    if (target && answer && sendsUnpressed(answer)) waitingFor.value = { scope: target, replace: straightIn.value !== undefined };
  } catch {
    fail(UNREACHABLE);
  } finally {
    if (consent.value === taken) consent.value = undefined;
    accepting.value = false;
  }
}

const starting = ref(false);
/**
 * To the signup page, for the person signed in here. The press replaces whatever proof the browser
 * held of an email, since a link opened earlier would otherwise decide whose account this is. With
 * several people signed in, or a session the server no longer takes, the page asks which email.
 */
async function startAccount() {
  if (!home.value || starting.value) return;
  starting.value = true;
  const [one, ...others] = signedInEmails(home.value);
  const traded = one && !others.length && !(await answerTo<unknown>('/auth/signup-ticket/from-session', { scope: one.scope })).refused;
  const { refused } = traded ? {} : await answerTo('/auth/signup-ticket/drop');
  if (!refused) { leaveTo(platformUrl('signup')); return; }
  error.value = refused.error_description;
  starting.value = false;
}

onMounted(async () => {
  try {
    const loaded = await loadHome();
    if (!loaded) { leaveTo(platformUrl('login')); return; }
    home.value = loaded;
    for (const scope of appsToAsk(loaded)) void ask(scope);

    // One accepted place to work and nothing else: they came to use it, not to choose between one option.
    const there = straightIn.value;
    if (there && sendsUnpressed(await ask(there))) {
      waitingFor.value = { scope: there, replace: true };
      return;
    }

    // A lone pending membership and nothing else opens its consent at once: it is the only thing here
    // to do.
    const [lone, ...others] = unlisted.value.flatMap((u) => u.memberships);
    if (lone && !others.length && !loaded.groups.length) void openConsent(lone.scope);
  } catch {
    error.value = 'Could not load this page. Reload it to try again.';
  } finally {
    // A fast-forward keeps "Loading…" up rather than flashing the list it is skipping.
    if (!waitingFor.value) loading.value = false;
  }
});
</script>

<template>
  <div class="w-full max-w-2xl mx-auto space-y-4">
    <HostWait v-if="waitingFor" :key="waitingFor.scope" :url="scopeUrl(waitingFor.scope)" :setup-url="setupUrl" :replace="waitingFor.replace" />

    <p v-if="loading" class="text-center text-base-content/70">Loading…</p>

    <div v-else-if="error" class="card bg-base-200">
      <div class="card-body items-center text-center">
        <p>{{ error }}</p>
        <a class="btn btn-primary btn-sm" :href="platformUrl('login')">Sign in</a>
      </div>
    </div>

    <template v-else>
      <div v-if="unlisted.length" class="card bg-base-200" data-testid="home-pending">
        <div class="card-body space-y-3">
          <section v-for="section in unlisted" :key="section.email" class="space-y-1">
            <h2 class="text-sm font-semibold text-base-content/70">{{ section.email }}</h2>
            <ul class="space-y-1">
              <li v-for="m in section.memberships" :key="m.scope">
                <button class="btn btn-ghost btn-block justify-start" @click="press(m, section.email)">
                  <span class="font-mono">{{ nameOf(m.scope) }}</span>
                  <RowBadge :action="actionOf(m, section.email)" />
                </button>
              </li>
            </ul>
          </section>
        </div>
      </div>

      <!-- One card per Profile: each is one person's addresses and everything they hold. -->
      <div v-for="g in home?.groups ?? []" :key="g.profileId" class="card bg-base-200" data-testid="home-group">
        <div class="card-body space-y-3">
          <section v-for="section in g.summary.emails" :key="section.email" class="space-y-1">
            <h2 class="text-sm font-semibold text-base-content/70">{{ section.email }}</h2>

            <template v-for="list in rowLists(section)" :key="list.heading">
              <h3 v-if="list.heading" class="pl-4 pt-2 font-semibold" data-testid="home-heading">{{ list.heading }}</h3>

              <p v-if="list.rows.length === 0" class="pl-4 text-base-content/70">Nothing here yet.</p>

              <ul v-else class="space-y-1">
                <li v-for="m in list.rows" :key="m.scope" data-testid="home-row" :data-scope="m.scope">
                  <div class="flex items-center gap-1">
                    <button
                      class="btn btn-ghost flex-1 justify-start"
                      :disabled="!actionOf(m, section.email)"
                      @click="press(m, section.email)"
                    >
                      <span class="font-mono">{{ nameOf(m.scope) }}</span>
                      <RowBadge :action="actionOf(m, section.email)" :count="countOf(m)" />
                    </button>
                    <!-- An app's Studio deletes it; Home only links there. -->
                    <button v-if="offersAppDelete(m)" class="btn btn-ghost btn-sm btn-square" title="Delete this app"
                      data-testid="home-app-delete" @click="leaveTo(scopeUrl(m.scope, { dialog: 'app' }))">
                      <Trash2 class="size-4" />
                    </button>
                    <!-- An account's own page does both; Home only links there. -->
                    <template v-if="offersAccountActions(m)">
                      <button class="btn btn-ghost btn-sm gap-1" title="Add an app" data-testid="home-add-app"
                        @click="leaveTo(scopeUrl(m.scope, { dialog: 'create' }))">
                        <Plus class="size-4" /> App
                      </button>
                      <button class="btn btn-ghost btn-sm btn-square" title="Delete this account" data-testid="home-delete"
                        @click="leaveTo(scopeUrl(m.scope))">
                        <Trash2 class="size-4" />
                      </button>
                    </template>
                  </div>

                  <p v-if="noteOf(m)" class="pl-4 text-sm text-base-content/70" data-testid="home-row-note">{{ noteOf(m) }}</p>

                  <!-- Descendants, only for a membership that has been taken up (the server withholds
                       them otherwise), and only expanded while the level is small enough to read. -->
                  <ul v-if="m.children && rendersExpanded(m.children)" class="pl-6 space-y-1">
                    <li v-for="c in m.children" :key="c.scope" data-testid="home-row" :data-scope="c.scope" class="flex items-center gap-1">
                      <button
                        class="btn btn-ghost btn-sm flex-1 justify-start"
                        :disabled="!actionOf(c, section.email)"
                        @click="press(c, section.email)"
                      >
                        <span class="font-mono">{{ c.scope }}</span>
                        <RowBadge :action="actionOf(c, section.email)" :count="c.childCount" small />
                      </button>
                      <button v-if="offersAppDelete(c, m)" class="btn btn-ghost btn-xs btn-square" title="Delete this app"
                        data-testid="home-app-delete" @click="leaveTo(scopeUrl(c.scope, { dialog: 'app' }))">
                        <Trash2 class="size-3" />
                      </button>
                    </li>
                  </ul>
                  <details v-else-if="m.children" class="pl-6">
                    <summary class="cursor-pointer text-sm text-base-content/70">
                      {{ m.children.length }} inside
                    </summary>
                    <ul class="space-y-1 pt-1">
                      <li v-for="c in m.children" :key="c.scope" data-testid="home-row" :data-scope="c.scope" class="flex items-center gap-1">
                        <button
                          class="btn btn-ghost btn-sm flex-1 justify-start"
                          :disabled="!actionOf(c, section.email)"
                          @click="press(c, section.email)"
                        >
                          <span class="font-mono">{{ c.scope }}</span>
                          <RowBadge :action="actionOf(c, section.email)" small />
                        </button>
                        <button v-if="offersAppDelete(c, m)" class="btn btn-ghost btn-xs btn-square" title="Delete this app"
                          data-testid="home-app-delete" @click="leaveTo(scopeUrl(c.scope, { dialog: 'app' }))">
                          <Trash2 class="size-3" />
                        </button>
                      </li>
                    </ul>
                  </details>
                </li>
              </ul>
              <p v-if="list.cutShort" class="pl-4 text-sm text-base-content/70" data-testid="home-cut-short">Only the first {{ list.rows.length }} are listed.</p>
            </template>
          </section>
        </div>
      </div>
      <div class="flex items-center justify-between">
        <button type="button" class="btn btn-ghost btn-sm gap-1" :disabled="starting" data-testid="home-create-account" @click="startAccount">
          <Plus class="size-4" /> Create a new account
        </button>
        <a class="btn btn-ghost btn-sm gap-1" :href="platformUrl('logout')" data-testid="home-logout">
          <LogOut class="size-4" /> Log out
        </a>
      </div>
    </template>

    <ConsentModal v-if="consent" :consent="consent" :busy="accepting" @accept="accept" @decline="consent = undefined" />
  </div>
</template>
