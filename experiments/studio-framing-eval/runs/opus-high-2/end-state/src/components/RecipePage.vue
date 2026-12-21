<script setup lang="ts">
import { computed, ref } from 'vue';
import { client, store } from '../nebula';
import { route, go, hrefFor } from '../route';
import { SEASONS, STAGES, gentleWhen, isStage, seasonLabel, stageLabel, type Stage } from '../almanac';
import SeasonIcon from './SeasonIcon.vue';
import Repeat from '~icons/lucide/repeat';
import BookOpen from '~icons/lucide/book-open';
import StageIcon from './StageIcon.vue';
import ArrowLeft from '~icons/lucide/arrow-left';
import Bookmark from '~icons/lucide/bookmark';
import Plus from '~icons/lucide/plus';
import X from '~icons/lucide/x';
import Undo from '~icons/lucide/undo-2';

const props = defineProps<{ id: string; canWrite: boolean }>();

const entry = computed(() => store.resources.Recipe[props.id]);

/** The page being read: the one the URL names, or else the page the recipe is on. */
const page = computed<Stage>(() =>
  isStage(route.page) ? route.page : entry.value?.value?.stage ?? 'imagining',
);
const pageInfo = computed(() => STAGES.find((s) => s.key === page.value)!);
const stageIndex = computed(() => STAGES.findIndex((s) => s.key === entry.value?.value?.stage));
const nextStage = computed(() => STAGES[stageIndex.value + 1]);
const prevStage = computed(() => (stageIndex.value > 0 ? STAGES[stageIndex.value - 1] : undefined));

function openPage(stage: Stage) {
  go({ page: stage === entry.value?.value?.stage ? null : stage });
}

function turnTo(stage: Stage) {
  const value = store.resources.Recipe[props.id]?.value;
  if (!value) return;
  const back = STAGES.findIndex((s) => s.key === stage) < STAGES.findIndex((s) => s.key === value.stage);
  const earlier = JSON.parse(JSON.stringify(value.turns ?? [])) as NonNullable<typeof value.turns>;
  value.turns = [...earlier, back ? { stage, at: new Date().toISOString(), back } : { stage, at: new Date().toISOString() }];
  value.stage = stage;
  go({ page: null });
}

/** The recipe's story so far, as gentle sentences, oldest first. */
const story = computed(() =>
  (entry.value?.value?.turns ?? []).map((t, i) => {
    const label = stageLabel(t.stage).toLowerCase();
    const when = gentleWhen(t.at);
    const what = t.again
      ? 'Came round again to imagining'
      : i === 0 && t.stage === 'imagining' && !t.back
        ? 'Began imagining'
        : t.back ? `Turned back to ${label}` : `Turned to ${label}`;
    return { stage: t.stage, again: !!t.again, text: when ? `${what} in ${when}` : what };
  }),
);

/** The rounds folded underneath, newest first, each with the key the URL names it by. */
const earlierRounds = computed(() =>
  (entry.value?.value?.rounds ?? [])
    .map((r, index) => ({ ...r, index, key: `${r.year}-${r.season}`, title: `${seasonLabel(r.season)} ${r.year}` }))
    .reverse(),
);
/** The earlier round laid beside this one, if the URL names one. */
const openRound = computed(() => earlierRounds.value.find((r) => r.key === route.round));
const openRoundPages = computed(() =>
  openRound.value ? STAGES.filter((s) => (openRound.value!.pages[s.key] ?? '').trim()) : [],
);

/** From the reflecting page: fold this round underneath and come round again to imagining. */
function beginAgain() {
  const value = store.resources.Recipe[props.id]?.value;
  if (!value) return;
  const now = new Date();
  // Plain copies only: an element read from the store is a reactive proxy, which the store cannot clone.
  const plain = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
  const folded = plain({
    year: value.year,
    season: value.season,
    ingredients: value.ingredients,
    pages: value.pages,
  });
  value.stage = 'imagining';
  value.rounds = [...plain(value.rounds ?? []), folded];
  value.year = Math.max(value.year + 1, now.getFullYear());
  value.pages = { imagining: '', learning: '', preparing: '', remembering: '', reflecting: '' };
  value.turns = [...plain(value.turns ?? []), { stage: 'imagining', at: now.toISOString(), again: true }];
  go({ page: null, round: `${folded.year}-${folded.season}` });
}

function setYear(event: Event) {
  const n = Number((event.target as HTMLInputElement).value);
  const value = store.resources.Recipe[props.id]?.value;
  if (value && Number.isInteger(n) && n > 0) value.year = n;
}

function addIngredient() {
  const value = store.resources.Recipe[props.id]?.value;
  if (value) value.ingredients = [...JSON.parse(JSON.stringify(value.ingredients)), { amount: '', item: '' }];
}

function removeIngredient(index: number) {
  const value = store.resources.Recipe[props.id]?.value;
  if (value) value.ingredients = JSON.parse(JSON.stringify(value.ingredients.filter((_, i) => i !== index)));
}

const confirmingRemove = ref(false);
async function remove() {
  try {
    await client.resources.transaction({ [props.id]: { op: 'delete', typeName: 'Recipe' } });
    go({ recipe: null, page: null, round: null });
  } catch (err) {
    store.lmz.toasts.push({ message: `It could not be removed: ${(err as Error).message}`, color: 'error' });
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <a :href="hrefFor({ recipe: null, page: null, round: null })" class="btn btn-ghost btn-sm self-start" @click.prevent="go({ recipe: null, page: null, round: null })">
      <ArrowLeft class="size-4" />
      Back to the almanac
    </a>

    <div v-if="entry?.readError" role="alert" class="alert alert-warning">
      This recipe is not open to you. Ask its keeper to share it with you.
    </div>
    <div v-else-if="entry === null" class="alert">This recipe isn't in the almanac.</div>
    <div v-else-if="entry?.meta?.deleted" class="alert">This recipe was taken out of the almanac.</div>
    <div v-else-if="!entry?.value" class="flex flex-col gap-3">
      <div class="skeleton h-10 w-2/3"></div>
      <div class="skeleton h-48 w-full"></div>
    </div>

    <article v-else class="flex flex-col gap-6">
      <!-- Name, season, year -->
      <header class="flex flex-col gap-3">
        <input
          v-model="store.resources.Recipe[id].value.name"
          class="input input-ghost font-display text-2xl sm:text-3xl h-auto py-1 px-2 w-full"
          aria-label="Recipe name"
          :readonly="!canWrite"
        />
        <div class="flex flex-wrap items-center gap-2 px-2">
          <select
            v-model="store.resources.Recipe[id].value.season"
            class="select select-sm w-32"
            aria-label="Season"
            :disabled="!canWrite"
          >
            <option v-for="s in SEASONS" :key="s.key" :value="s.key">{{ s.label }}</option>
          </select>
          <input
            type="number"
            class="input input-sm w-24"
            aria-label="Year"
            :value="store.resources.Recipe[id].value.year"
            :readonly="!canWrite"
            @change="setYear"
          />
          <span class="badge badge-primary badge-outline gap-1">
            <Bookmark class="size-3" />
            On its {{ stageLabel(store.resources.Recipe[id].value.stage).toLowerCase() }} page
          </span>
        </div>
      </header>

      <div class="grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <!-- About and ingredients -->
        <div class="flex flex-col gap-4 min-w-0">
          <section class="card bg-base-200 border border-base-300">
            <div class="card-body gap-3 p-4">
              <h2 class="font-display text-lg">Where it comes from</h2>
              <label class="flex flex-col gap-1">
                <span class="text-sm text-base-content/70">Written by</span>
                <input
                  v-model="store.resources.Recipe[id].value.author.name"
                  class="input input-sm w-full"
                  placeholder="Who wrote it"
                  :readonly="!canWrite"
                />
              </label>
              <label class="flex flex-col gap-1">
                <span class="text-sm text-base-content/70">Came from</span>
                <input
                  v-model="store.resources.Recipe[id].value.source"
                  class="input input-sm w-full"
                  placeholder="A card in Grandma's tin, a favourite cookbook…"
                  :readonly="!canWrite"
                />
              </label>
              <p v-if="store.resources.Recipe[id].value.handedDownFrom" class="text-sm italic text-base-content/70">
                Handed down from another almanac.
              </p>
            </div>
          </section>

          <section class="card bg-base-200 border border-base-300">
            <div class="card-body gap-3 p-4">
              <h2 class="font-display text-lg">Its story so far</h2>
              <p v-if="story.length === 0" class="text-sm italic text-base-content/60">
                Its page turns will be remembered here.
              </p>
              <ul v-else class="flex flex-col gap-2">
                <li
                  v-for="(t, i) in story"
                  :key="i"
                  class="flex items-start gap-2 text-sm"
                  :class="{ 'border-t border-dashed border-base-300 pt-2': t.again }"
                >
                  <Repeat v-if="t.again" class="size-4 mt-0.5 shrink-0 text-primary" />
                  <StageIcon v-else :stage="t.stage" class="size-4 mt-0.5 shrink-0 text-secondary" />
                  <span class="italic">{{ t.text }}</span>
                </li>
              </ul>
            </div>
          </section>

          <section class="card bg-base-200 border border-base-300">
            <div class="card-body gap-3 p-4">
              <h2 class="font-display text-lg">Ingredients</h2>
              <p v-if="store.resources.Recipe[id].value.ingredients.length === 0" class="text-sm italic text-base-content/60">
                None written down yet.
              </p>
              <ul class="flex flex-col gap-2">
                <li
                  v-for="(ingredient, i) in store.resources.Recipe[id].value.ingredients"
                  :key="i"
                  class="flex gap-2 items-center"
                >
                  <input
                    v-model="store.resources.Recipe[id].value.ingredients[i].amount"
                    class="input input-sm w-20 shrink-0"
                    placeholder="200 g"
                    aria-label="Amount"
                    :readonly="!canWrite"
                  />
                  <input
                    v-model="store.resources.Recipe[id].value.ingredients[i].item"
                    class="input input-sm flex-1 min-w-0"
                    placeholder="plums"
                    aria-label="Ingredient"
                    :readonly="!canWrite"
                  />
                  <button
                    v-if="canWrite"
                    type="button"
                    class="btn btn-ghost btn-sm btn-square"
                    :aria-label="`Take out ${ingredient.item || 'this ingredient'}`"
                    @click="removeIngredient(i)"
                  >
                    <X class="size-4" />
                  </button>
                </li>
              </ul>
              <button v-if="canWrite" type="button" class="btn btn-ghost btn-sm self-start" @click="addIngredient">
                <Plus class="size-4" />
                Add an ingredient
              </button>
            </div>
          </section>
        </div>

        <!-- The pages of the cycle -->
        <section class="flex flex-col gap-3 min-w-0">
          <div class="overflow-x-auto">
            <div role="tablist" class="tabs tabs-border flex-nowrap">
              <a
                v-for="s in STAGES"
                :key="s.key"
                role="tab"
                :href="hrefFor({ page: s.key === store.resources.Recipe[id].value.stage ? null : s.key })"
                class="tab gap-1 whitespace-nowrap"
                :class="{ 'tab-active': s.key === page }"
                @click.prevent="openPage(s.key)"
              >
                <StageIcon :stage="s.key" class="size-4" />
                {{ s.label }}
                <Bookmark v-if="s.key === store.resources.Recipe[id].value.stage" class="size-3 text-primary" />
              </a>
            </div>
          </div>

          <div class="card bg-base-100 border border-base-300 shadow-sm">
            <div class="card-body gap-3 p-4 sm:p-6">
              <h2 class="font-display text-xl flex items-center gap-2">
                <StageIcon :stage="page" class="size-5 text-primary" />
                {{ pageInfo.label }}
              </h2>
              <p class="italic text-base-content/70">{{ pageInfo.prompt }}</p>
              <textarea
                v-model="store.resources.Recipe[id].value.pages[page]"
                class="textarea w-full min-h-60 leading-relaxed"
                :placeholder="`Write your ${pageInfo.label.toLowerCase()} here…`"
                :aria-label="`${pageInfo.label} page`"
                :readonly="!canWrite"
              ></textarea>

              <div v-if="canWrite" class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between pt-2">
                <template v-if="page === store.resources.Recipe[id].value.stage">
                  <button v-if="prevStage" type="button" class="btn btn-ghost btn-sm" @click="turnTo(prevStage.key)">
                    <Undo class="size-4" />
                    Turn back to {{ prevStage.label.toLowerCase() }}
                  </button>
                  <span v-else></span>
                  <button v-if="nextStage" type="button" class="btn btn-primary" @click="turnTo(nextStage.key)">
                    Turn the page to {{ nextStage.label.toLowerCase() }}
                    <StageIcon :stage="nextStage.key" class="size-4" />
                  </button>
                  <button v-else type="button" class="btn btn-primary" @click="beginAgain">
                    <Repeat class="size-4" />
                    Begin again next {{ seasonLabel(store.resources.Recipe[id].value.season).toLowerCase() }}
                  </button>
                </template>
                <template v-else>
                  <p class="text-sm italic text-base-content/70">
                    You're reading its {{ pageInfo.label.toLowerCase() }} page. It rests on its
                    {{ stageLabel(store.resources.Recipe[id].value.stage).toLowerCase() }} page.
                  </p>
                  <button type="button" class="btn btn-ghost btn-sm" @click="go({ page: null })">
                    <Bookmark class="size-4" />
                    Back to where it rests
                  </button>
                </template>
              </div>
            </div>
          </div>

          <!-- Earlier rounds, folded underneath -->
          <div v-if="earlierRounds.length" class="flex flex-col gap-3">
            <h2 class="font-display text-lg flex items-center gap-2 text-secondary">
              <BookOpen class="size-5" />
              Earlier rounds, folded underneath
            </h2>
            <div class="flex flex-wrap gap-2">
              <a
                v-for="r in earlierRounds"
                :key="r.index"
                :href="hrefFor({ round: openRound?.key === r.key ? null : r.key })"
                class="btn btn-sm"
                :class="openRound?.key === r.key ? 'btn-secondary' : 'btn-ghost border border-base-300'"
                @click.prevent="go({ round: openRound?.key === r.key ? null : r.key })"
              >
                <SeasonIcon :season="r.season" class="size-4" />
                {{ r.title }}
              </a>
            </div>

            <div v-if="openRound" class="card bg-base-200 border border-base-300 border-dashed">
              <div class="card-body gap-4 p-4 sm:p-6">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <h3 class="font-display text-xl flex items-center gap-2">
                    <SeasonIcon :season="openRound.season" class="size-5 text-secondary" />
                    {{ openRound.title }}
                  </h3>
                  <a
                    :href="hrefFor({ round: null })"
                    class="btn btn-ghost btn-sm"
                    @click.prevent="go({ round: null })"
                  >Fold it away</a>
                </div>
                <p v-if="openRoundPages.length === 0" class="italic text-base-content/60 text-sm">
                  Nothing was written in that round.
                </p>
                <section
                  v-for="s in openRoundPages"
                  :key="s.key"
                  class="flex flex-col gap-1"
                  :class="{ 'bg-base-100 rounded-box p-3 border border-base-300': s.key === page }"
                >
                  <h4 class="font-display flex items-center gap-2 text-primary">
                    <StageIcon :stage="s.key" class="size-4" />
                    {{ s.label }}
                  </h4>
                  <p class="whitespace-pre-line leading-relaxed break-words">{{ openRound.pages[s.key] }}</p>
                </section>
                <div v-if="openRound.ingredients.length" class="flex flex-col gap-1">
                  <h4 class="font-display text-primary">What went into it</h4>
                  <ul class="text-sm flex flex-col gap-0.5">
                    <li v-for="(g, gi) in openRound.ingredients" :key="gi" class="break-words">
                      <span v-if="g.amount" class="text-base-content/70">{{ g.amount }}</span>
                      {{ g.item }}
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      <footer v-if="canWrite" class="flex flex-wrap items-center gap-2 border-t border-base-300 pt-4">
        <template v-if="!confirmingRemove">
          <button type="button" class="btn btn-ghost btn-sm text-base-content/60" @click="confirmingRemove = true">
            Take this recipe out of the almanac
          </button>
        </template>
        <template v-else>
          <span class="text-sm">Take it out for good? Its pages go with it.</span>
          <button type="button" class="btn btn-error btn-sm" @click="remove">Take it out</button>
          <button type="button" class="btn btn-ghost btn-sm" @click="confirmingRemove = false">Keep it</button>
        </template>
      </footer>
    </article>
  </div>
</template>
