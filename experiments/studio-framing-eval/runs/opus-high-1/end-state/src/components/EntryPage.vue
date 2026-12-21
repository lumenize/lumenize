<script setup lang="ts">
import { computed, ref } from 'vue';
import { client, store } from '../nebula';
import { navigate } from '../url';
import {
  STAGES, STAGE_LABEL, STAGE_HINT, STAGE_PROMPT, KINDS, KIND_LABEL, SEASON_LABEL,
  hemisphereOf, parseYear, seasonOrder, seasonKey as seasonKeyIn, seasonTitle as seasonTitleIn,
  useMyName, spiritLine, type Archetype, type Season, type Stage,
} from '../almanac';
import KindIcon from './KindIcon.vue';
import ArchetypeIcon from './ArchetypeIcon.vue';
import ArchetypePicker from './ArchetypePicker.vue';
import RecipeDetails from './RecipeDetails.vue';
import ArrowLeft from '~icons/lucide/arrow-left';
import ArrowRight from '~icons/lucide/arrow-right';
import Repeat from '~icons/lucide/repeat';

const props = defineProps<{ id: string; ids: string[]; almanacId: string }>();
const myName = useMyName();

// Seasons follow the almanac's hemisphere: their order, and which one spans two years.
const hemi = computed(() => hemisphereOf(props.almanacId));
const SEASONS = computed(() => seasonOrder(hemi.value));
const seasonTitle = (s: Season, y: number) => seasonTitleIn(s, y, hemi.value);
const seasonKey = (s: Season, y: number) => seasonKeyIn(s, y, hemi.value);

const snap = computed(() => store.resources.Entry[props.id]);
const status = computed(() => {
  const s = snap.value;
  if (s === null) return 'missing';
  if (s?.readError) return 'refused';
  if (s?.meta?.deleted) return 'deleted';
  if (!s?.value) return 'loading';
  return 'ready';
});
const entry = computed(() => (status.value === 'ready' ? snap.value?.value : undefined));
const entryOf = (id: string) => {
  const s = store.resources.Entry[id];
  return s?.meta?.deleted ? undefined : s?.value;
};

const nextStage = computed<Stage | null>(() => {
  const e = entry.value;
  if (!e) return null;
  return STAGES[STAGES.indexOf(e.stage) + 1] ?? null;
});

function setStage(stage: Stage) {
  const v = store.resources.Entry[props.id]?.value;
  if (v) v.stage = stage;
}

const editingSpirit = ref(false);
function setMain(a: Archetype) {
  const v = store.resources.Entry[props.id]?.value;
  if (v) v.archetype = a;
}
function setSupporting(list: Archetype[]) {
  const v = store.resources.Entry[props.id]?.value;
  if (v) v.supporting = list;
}

function setYear(ev: Event) {
  const n = parseYear((ev.target as HTMLInputElement).value);
  const v = store.resources.Entry[props.id]?.value;
  if (n !== null && v) v.year = n;
}

function backToSeason() {
  const e = entry.value;
  navigate(e ? { entry: null, season: e.season, year: String(e.year) } : { entry: null });
}

/** The earlier page this one grew from: its title and season, or null. */
const grewFrom = computed(() => {
  const from = entry.value?.grewFrom;
  if (!from) return null;
  const earlier = entryOf(from);
  return { id: from, title: earlier ? seasonTitle(earlier.season, earlier.year) : null };
});

/** Every page on this page's thread, earliest first: what it grew from, and what grew from it. */
const thread = computed(() => {
  let root = props.id;
  const seen = new Set([root]);
  for (;;) {
    const from = entryOf(root)?.grewFrom;
    if (!from || seen.has(from) || !entryOf(from)) break;
    seen.add(from);
    root = from;
  }
  const children = new Map<string, string[]>();
  for (const id of props.ids) {
    const from = entryOf(id)?.grewFrom;
    if (from) children.set(from, [...(children.get(from) ?? []), id]);
  }
  const out: string[] = [];
  const visited = new Set<string>();
  const stack = [root];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    out.push(id);
    stack.push(...(children.get(id) ?? []));
  }
  const key = (id: string) => {
    const e = entryOf(id);
    return e ? seasonKey(e.season, e.year) : 0;
  };
  return out.sort((a, b) => key(a) - key(b));
});

// Bringing it round again: a new page for another season, with the plan copied in.
const roundSeasonPick = ref<Season | null>(null);
const roundSeason = computed<Season>({
  get: () => roundSeasonPick.value ?? entry.value?.season ?? 'spring',
  set: (s) => { roundSeasonPick.value = s; },
});
const roundYearText = ref<string | null>(null);
const roundYearShown = computed({
  get: () => roundYearText.value ?? String((entry.value?.year ?? new Date().getFullYear()) + 1),
  set: (t: string) => { roundYearText.value = t; },
});
const bringing = ref(false);
const error = ref('');

async function bringRound() {
  const e = entry.value;
  const year = parseYear(roundYearShown.value);
  if (!e) return;
  if (year === null) { error.value = 'The year should be four digits, like 2026.'; return; }
  bringing.value = true;
  error.value = '';
  const notes: Record<string, string> = {};
  for (const s of ['imagining', 'learning', 'preparing'] as const) {
    const text = e.notes?.[s];
    if (text) notes[s] = text;
  }
  // The recipe comes along too, all but the photo, which belongs to its own year.
  const { photo: _photo, ...recipeCarried } = e.recipe ?? {};
  const id = crypto.randomUUID();
  try {
    await client.resources.transaction({
      [id]: {
        op: 'create', typeName: 'Entry', nodeId: props.almanacId,
        value: {
          kind: e.kind, title: e.title, archetype: e.archetype ?? 'dream',
          ...(e.supporting && e.supporting.length > 0 ? { supporting: [...e.supporting] } : {}),
          ...(Object.keys(recipeCarried).length > 0 ? { recipe: { ...recipeCarried } } : {}),
          stage: 'imagining', season: roundSeason.value, year, notes,
          writtenBy: myName.value, origin: 'brought-round', grewFrom: props.id,
        },
      },
    });
    navigate({ entry: id, season: roundSeason.value, year: String(year) });
  } catch (err) {
    error.value = `The new page couldn't be made just now. ${(err as Error).message}`;
  } finally {
    bringing.value = false;
  }
}

const confirmingRemove = ref(false);
async function remove() {
  try {
    const e = entry.value;
    await client.resources.transaction({ [props.id]: { op: 'delete', typeName: 'Entry' } });
    navigate(e ? { entry: null, season: e.season, year: String(e.year) } : { entry: null });
  } catch (err) {
    error.value = `This page couldn't be removed just now. ${(err as Error).message}`;
  }
}
void SEASON_LABEL;
</script>

<template>
  <div class="flex flex-col gap-6">
    <button class="btn btn-ghost btn-sm self-start" @click="backToSeason">
      <ArrowLeft class="size-4" />
      {{ entry ? seasonTitle(entry.season, entry.year) : 'Back' }}
    </button>

    <div v-if="status === 'refused'" role="alert" class="alert alert-warning">
      You can't open this page. Ask the person who looks after this app to let you in.
    </div>
    <div v-else-if="status === 'missing'" class="alert bg-base-200 border-base-300">There's no page here.</div>
    <div v-else-if="status === 'deleted'" class="alert bg-base-200 border-base-300">This page was removed.</div>
    <div v-else-if="status === 'loading'" class="flex flex-col gap-4">
      <div class="skeleton h-10 w-2/3"></div>
      <div class="skeleton h-40"></div>
    </div>

    <template v-else-if="entry && store.resources.Entry[id]?.value">
      <article class="flex flex-col gap-4">
        <div class="flex items-start gap-3">
          <KindIcon :kind="entry.kind" icon-class="size-7 mt-2 shrink-0 text-secondary" />
          <input
            v-model="store.resources.Entry[id].value.title"
            class="input input-ghost h-auto w-full min-w-0 px-1 font-display text-3xl sm:text-4xl"
            aria-label="Title" placeholder="Untitled page"
          />
        </div>

        <div class="flex flex-wrap items-center gap-2 text-sm">
          <select v-model="store.resources.Entry[id].value.kind" class="select select-sm w-36" aria-label="Kind">
            <option v-for="k in KINDS" :key="k" :value="k">{{ KIND_LABEL[k] }}</option>
          </select>
          <select v-model="store.resources.Entry[id].value.season" class="select select-sm w-32" aria-label="Season">
            <option v-for="s in SEASONS" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
          </select>
          <input
            :value="entry.year" class="input input-sm w-24" inputmode="numeric" aria-label="Year"
            @change="setYear"
          />
        </div>

        <div class="flex flex-col gap-2 rounded-box border border-base-300 bg-base-200 p-3">
          <div class="flex flex-wrap items-center gap-2">
            <ArchetypeIcon v-if="entry.archetype" :archetype="entry.archetype" icon-class="size-5 text-primary" />
            <span class="font-display text-lg">{{ spiritLine(entry.archetype, entry.supporting) ?? 'No spirit chosen yet' }}</span>
            <button class="btn btn-ghost btn-xs ml-auto" @click="editingSpirit = !editingSpirit">
              {{ editingSpirit ? 'Done' : 'Change its spirit' }}
            </button>
          </div>
          <ArchetypePicker
            v-if="editingSpirit"
            :main="entry.archetype" :supporting="entry.supporting" show-supporting
            @main="setMain" @supporting="setSupporting"
          />
        </div>

        <p class="text-sm italic text-base-content/70">
          Written by {{ entry.writtenBy }} ·
          <template v-if="entry.origin === 'brought-round' && grewFrom">
            brought round from
            <button v-if="grewFrom.title" class="link link-primary" @click="navigate({ entry: grewFrom.id })">{{ grewFrom.title }}</button>
            <span v-else>an earlier page that has since been removed</span>
          </template>
          <template v-else>started fresh</template>
        </p>
      </article>

      <RecipeDetails v-if="entry.kind === 'recipe'" :id="id" />

      <section class="flex flex-col gap-3">
        <div class="flex flex-wrap gap-2">
          <button
            v-for="s in STAGES" :key="s"
            class="btn btn-sm" :class="entry.stage === s ? 'btn-primary' : 'btn-ghost border-base-300'"
            :aria-pressed="entry.stage === s"
            @click="setStage(s)"
          >{{ STAGE_LABEL[s] }}</button>
        </div>
        <p class="text-sm text-base-content/70">
          <span class="italic">{{ STAGE_HINT[entry.stage] }}.</span>
          <button v-if="nextStage" class="btn btn-link btn-sm px-1" @click="setStage(nextStage)">
            Move on to {{ STAGE_LABEL[nextStage].toLowerCase() }} <ArrowRight class="size-3" />
          </button>
          <span v-else> This page has come full circle. It can be brought round again whenever you're ready.</span>
        </p>
      </section>

      <section class="flex flex-col gap-2">
        <details
          v-for="s in STAGES" :key="s"
          class="collapse collapse-arrow border border-base-300 bg-base-200"
          :open="s === entry.stage || !!entry.notes?.[s]"
        >
          <summary class="collapse-title font-display text-lg">
            {{ STAGE_LABEL[s] }}
            <span v-if="s === entry.stage" class="badge badge-sm badge-primary ml-2 align-middle">now</span>
          </summary>
          <div class="collapse-content">
            <textarea
              v-model="store.resources.Entry[id].value.notes[s]"
              class="textarea min-h-32 w-full bg-base-100 leading-relaxed"
              :placeholder="STAGE_PROMPT[s]"
            ></textarea>
          </div>
        </details>
      </section>

      <section class="card border border-base-300 bg-base-200">
        <div class="card-body gap-3 p-4 sm:p-6">
          <h2 class="flex items-center gap-2 text-xl"><Repeat class="size-5 text-primary" /> Bring it round again</h2>
          <p class="text-sm text-base-content/70">
            Makes a new page with this one's imagining, learning and preparing notes{{ entry.kind === 'recipe' ? ', and the recipe itself (all but the photo),' : '' }} already filled in, ready to tweak.
            This page stays exactly as it is.
          </p>
          <div class="flex flex-wrap items-center gap-2">
            <select v-model="roundSeason" class="select select-sm w-32" aria-label="Season to bring it round for">
              <option v-for="s in SEASONS" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
            </select>
            <input v-model="roundYearShown" class="input input-sm w-24" inputmode="numeric" aria-label="Year to bring it round for" />
            <button class="btn btn-primary btn-sm" :disabled="bringing" @click="bringRound">Bring it round</button>
          </div>
        </div>
      </section>

      <section v-if="thread.length > 1" class="flex flex-col gap-2">
        <h2 class="text-xl">The thread</h2>
        <ul class="flex flex-col border-l-2 border-base-300 pl-4">
          <li v-for="t in thread" :key="t" class="py-1">
            <span v-if="t === id" class="font-semibold">
              {{ entryOf(t) ? seasonTitle(entryOf(t)!.season, entryOf(t)!.year) : '' }} · {{ STAGE_LABEL[entryOf(t)?.stage ?? 'imagining'] }} (this page)
            </span>
            <button v-else class="link link-hover text-left" @click="navigate({ entry: t })">
              {{ entryOf(t) ? seasonTitle(entryOf(t)!.season, entryOf(t)!.year) : '' }} · {{ STAGE_LABEL[entryOf(t)?.stage ?? 'imagining'] }}
            </button>
          </li>
        </ul>
      </section>

      <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>

      <div class="flex flex-wrap items-center justify-end gap-2 border-t border-base-300 pt-4">
        <template v-if="confirmingRemove">
          <span class="text-sm text-base-content/70">Remove this page for good?</span>
          <button class="btn btn-ghost btn-sm" @click="confirmingRemove = false">Keep it</button>
          <button class="btn btn-neutral btn-sm" @click="remove">Remove</button>
        </template>
        <button v-else class="btn btn-ghost btn-sm text-base-content/60" @click="confirmingRemove = true">Remove this page</button>
      </div>
    </template>
  </div>
</template>
