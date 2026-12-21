<script setup lang="ts">
// One entry, opened from the URL (`?entry=<id>`). It reads like a recipe card in a
// notebook: plain text you tap into to change. Everything writes straight through the
// store, so there is no Save button and nothing to lose.
import { computed, ref } from 'vue';
import { store, client } from '../nebula';
import { STAGES, SEASONS, KINDS, seasonClass, dayLabel, todayIso, moveStage, stageLabel } from '../almanac';
import EditableText from './EditableText.vue';
import QuietDate from './QuietDate.vue';
import Trash from '~icons/lucide/trash-2';
import Plus from '~icons/lucide/plus';
import X from '~icons/lucide/x';
import ArrowLeft from '~icons/lucide/arrow-left';
import ArrowRight from '~icons/lucide/arrow-right';

const props = defineProps<{ id: string; cooking?: boolean }>();
const emit = defineEmits<{ close: []; cook: []; stopCook: [] }>();

const confirming = ref(false);
const failed = ref<string | null>(null);

const entry = computed(() => store.resources.Entry[props.id]?.value);
const isRecipe = computed(() => entry.value?.kind === 'recipe');

// The real season is optional, so the empty choice takes the field out rather than
// writing a value the ontology doesn't hold.
function setSeason(e: Event) {
  const value = (e.target as HTMLSelectElement).value;
  const e2 = store.resources.Entry[props.id]?.value;
  if (!e2) return;
  if (value) e2.season = value as (typeof SEASONS)[number]['id'];
  else delete e2.season;
}

// Moving an entry round the cycle is always the person's own doing, and each move leaves
// a quiet dated mark in its journey.
function setStage(e: Event) {
  const e2 = store.resources.Entry[props.id]?.value;
  if (!e2) return;
  moveStage(e2, (e.target as HTMLSelectElement).value as (typeof STAGES)[number]['id']);
}

// The journey, oldest first — how it travelled round the cycle.
const journey = computed(() => entry.value?.journey ?? []);

function setTitle(v: string) {
  const e2 = store.resources.Entry[props.id]?.value;
  if (e2) e2.title = v;
}
function setNotes(v: string) {
  const e2 = store.resources.Entry[props.id]?.value;
  if (e2) e2.notes = v;
}
function setAmount(i: number, v: string) {
  const e2 = store.resources.Entry[props.id]?.value;
  if (e2?.ingredients?.[i]) e2.ingredients[i].amount = v;
}
function setName(i: number, v: string) {
  const e2 = store.resources.Entry[props.id]?.value;
  if (e2?.ingredients?.[i]) e2.ingredients[i].name = v;
}
function setStep(i: number, v: string) {
  const e2 = store.resources.Entry[props.id]?.value;
  if (e2?.steps) e2.steps[i] = v;
}

function addIngredient() {
  const e2 = store.resources.Entry[props.id]?.value;
  if (!e2) return;
  if (!e2.ingredients) e2.ingredients = [];
  e2.ingredients.push({ name: '', amount: '' });
}

function removeIngredient(i: number) {
  store.resources.Entry[props.id]?.value?.ingredients?.splice(i, 1);
}

function addStep() {
  const e2 = store.resources.Entry[props.id]?.value;
  if (!e2) return;
  if (!e2.steps) e2.steps = [];
  e2.steps.push('');
}

function removeStep(i: number) {
  store.resources.Entry[props.id]?.value?.steps?.splice(i, 1);
}

// ---- the makings: each time the recipe was made, and what you noticed ----------------
// Kept newest first, so the last time you made it sits at the top of the card.
const makings = computed(() => {
  const list = entry.value?.makings ?? [];
  return list
    .map((m, i) => ({ m, i }))
    .sort((a, b) => (b.m.date || '').localeCompare(a.m.date || ''));
});

function addMaking() {
  const e2 = store.resources.Entry[props.id]?.value;
  if (!e2) return;
  if (!e2.makings) e2.makings = [];
  e2.makings.push({ date: todayIso(), note: '' });
}

function setMakingDate(i: number, v: string) {
  const e2 = store.resources.Entry[props.id]?.value;
  if (e2?.makings?.[i]) e2.makings[i].date = v;
}

function setMakingNote(i: number, v: string) {
  const e2 = store.resources.Entry[props.id]?.value;
  if (e2?.makings?.[i]) e2.makings[i].note = v;
}

function removeMaking(i: number) {
  store.resources.Entry[props.id]?.value?.makings?.splice(i, 1);
}

async function remove() {
  try {
    await client.resources.transaction({
      [props.id]: { op: 'delete', typeName: 'Entry' },
    });
    emit('close');
  } catch (err) {
    failed.value = (err as Error).message;
    confirming.value = false;
  }
}

// The box that appears when a piece of prose is tapped — paper-coloured, so the card
// still reads as a card.
const quietArea =
  'textarea textarea-sm w-full bg-base-100/70 border-base-300 font-sans leading-relaxed';
</script>

<template>
  <div
    class="modal-box max-w-2xl border"
    :class="seasonClass(store.resources.Entry[id]?.value?.season)"
  >
    <div v-if="store.resources.Entry[id]?.readError" role="alert" class="alert alert-warning">
      You can't open this entry.
    </div>
    <div v-else-if="!entry" class="flex flex-col gap-3">
      <div class="skeleton h-8 w-2/3"></div>
      <div class="skeleton h-24 w-full"></div>
    </div>
    <template v-else>
      <div class="flex flex-col gap-5">
        <!-- the title, read as a title until tapped -->
        <EditableText
          :value="entry.title"
          placeholder="Untitled"
          label="Title"
          display-class="font-display text-2xl sm:text-3xl leading-snug break-words"
          field-class="input input-lg w-full font-display text-2xl bg-base-100/70 border-base-300"
          @update="setTitle"
        />

        <!-- where it sits, as a quiet line of words rather than a row of boxes -->
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <select
            v-model="entry.kind"
            class="quiet-select select select-xs select-ghost w-auto font-sans text-base-content/60"
            aria-label="Kind"
          >
            <option v-for="k in KINDS" :key="k.id" :value="k.id">{{ k.label }}</option>
          </select>
          <span class="text-base-content/25" aria-hidden="true">·</span>
          <select
            class="quiet-select select select-xs select-ghost w-auto font-sans text-base-content/60"
            :value="entry.stage"
            aria-label="Stage of the cycle"
            @change="setStage"
          >
            <option v-for="s in STAGES" :key="s.id" :value="s.id">{{ s.label }}</option>
          </select>
          <span class="text-base-content/25" aria-hidden="true">·</span>
          <select
            class="quiet-select select select-xs select-ghost w-auto font-sans text-base-content/60"
            :class="seasonClass(entry.season)"
            :value="entry.season ?? ''"
            aria-label="Season"
            @change="setSeason"
          >
            <option value="">no season</option>
            <option v-for="s in SEASONS" :key="s.id" :value="s.id">{{ s.label }}</option>
          </select>
        </div>

        <!-- a recipe's ingredients and steps, written as a card -->
        <template v-if="isRecipe">
          <section>
            <h3 class="font-display text-lg mb-2">Ingredients</h3>
            <ul v-if="entry.ingredients?.length" class="flex flex-col gap-1.5">
              <li
                v-for="(ing, i) in entry.ingredients"
                :key="i"
                class="group flex items-baseline gap-2"
              >
                <span class="w-24 sm:w-32 shrink-0 text-right text-base-content/55 text-sm">
                  <EditableText
                    :value="ing.amount"
                    placeholder="—"
                    label="Amount"
                    display-class="text-sm"
                    field-class="input input-xs w-full text-right bg-base-100/70 border-base-300"
                    @update="(v) => setAmount(i, v)"
                  />
                </span>
                <span class="flex-1 min-w-0">
                  <EditableText
                    :value="ing.name"
                    placeholder="what it is"
                    label="Ingredient"
                    display-class="text-base-content"
                    field-class="input input-sm w-full bg-base-100/70 border-base-300"
                    @update="(v) => setName(i, v)"
                  />
                </span>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs btn-square shrink-0 text-base-content/20 hover:text-error"
                  aria-label="Take this ingredient out"
                  @click="removeIngredient(i)"
                >
                  <X class="size-3.5" />
                </button>
              </li>
            </ul>
            <button type="button" class="btn btn-ghost btn-sm mt-1 -ml-2 text-base-content/60" @click="addIngredient">
              <Plus class="size-4" /> An ingredient
            </button>
          </section>

          <section>
            <h3 class="font-display text-lg mb-2">Steps</h3>
            <ol v-if="entry.steps?.length" class="flex flex-col gap-2">
              <li v-for="(step, i) in entry.steps" :key="i" class="flex items-baseline gap-3">
                <span class="font-display text-base-content/40 w-5 shrink-0 text-right">{{ i + 1 }}</span>
                <span class="flex-1 min-w-0">
                  <EditableText
                    :value="step"
                    placeholder="what you do"
                    :label="'Step ' + (i + 1)"
                    multiline
                    display-class="text-base-content/85 leading-relaxed whitespace-pre-line"
                    :field-class="quietArea"
                    @update="(v) => setStep(i, v)"
                  />
                </span>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs btn-square shrink-0 text-base-content/20 hover:text-error"
                  aria-label="Take this step out"
                  @click="removeStep(i)"
                >
                  <X class="size-3.5" />
                </button>
              </li>
            </ol>
            <button type="button" class="btn btn-ghost btn-sm mt-1 -ml-2 text-base-content/60" @click="addStep">
              <Plus class="size-4" /> A step
            </button>
          </section>
        </template>

        <!-- each time the recipe was made, and what you noticed that time -->
        <template v-if="isRecipe">
          <section>
            <h3 class="font-display text-lg mb-2">Makings</h3>
            <ul v-if="makings.length" class="flex flex-col gap-4">
              <li v-for="{ m, i } in makings" :key="i" class="flex items-start gap-3">
                <span class="flex-1 min-w-0">
                  <span class="block mb-1">
                    <QuietDate
                      :value="m.date"
                      label="The day this was made"
                      @update="(v) => setMakingDate(i, v)"
                    />
                  </span>
                  <EditableText
                    :value="m.note"
                    placeholder="What you noticed that time…"
                    :label="'What you noticed on ' + (dayLabel(m.date) ?? 'that day')"
                    multiline
                    display-class="text-base-content/80 leading-relaxed whitespace-pre-line"
                    :field-class="quietArea"
                    @update="(v) => setMakingNote(i, v)"
                  />
                </span>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs btn-square shrink-0 text-base-content/20 hover:text-error"
                  aria-label="Take this making out"
                  @click="removeMaking(i)"
                >
                  <X class="size-3.5" />
                </button>
              </li>
            </ul>
            <p v-else class="text-sm italic text-base-content/40">
              Nothing written here yet — each time you make it, note what you noticed.
            </p>
            <button
              type="button"
              class="btn btn-ghost btn-sm mt-1 -ml-2 text-base-content/60"
              @click="addMaking"
            >
              <Plus class="size-4" /> Made it today
            </button>
          </section>
        </template>

        <!-- the journey round the cycle: a quiet record of when it moved, and to where -->
        <section v-if="journey.length">
          <h3 class="font-display text-lg mb-2">Its journey</h3>
          <ol class="flex flex-col gap-1.5">
            <li
              v-for="(j, i) in journey"
              :key="i"
              class="flex items-baseline gap-3 text-sm"
            >
              <span class="text-base-content/55 w-32 sm:w-40 shrink-0">{{ dayLabel(j.date) ?? 'a day' }}</span>
              <span class="text-base-content/80">
                <span class="text-base-content/40">moved to</span> {{ stageLabel(j.stage) }}
              </span>
            </li>
          </ol>
        </section>

        <!-- notes, as prose -->
        <section>
          <h3 class="font-display text-lg mb-2">Notes</h3>
          <EditableText
            :value="entry.notes"
            placeholder="What you noticed, what you'd do again, what to remember…"
            label="Notes"
            multiline
            display-class="text-base-content/80 leading-relaxed whitespace-pre-line"
            :field-class="quietArea"
            @update="setNotes"
          />
        </section>

        <!-- a recipe can be held up close, one step at a time, from across the counter -->
        <div v-if="isRecipe && entry.steps?.some((s) => s.trim().length > 0)" class="flex justify-start">
          <button type="button" class="btn btn-outline btn-sm rounded-full" @click="emit('cook')">
            Cooking it
          </button>
        </div>

        <p v-if="store.resources.Entry[id]?.writeError" class="text-error text-sm">
          That change didn't save.
        </p>
        <p v-if="failed" role="alert" class="text-error text-sm">{{ failed }}</p>
      </div>

      <div class="modal-action items-center justify-between gap-2">
        <div>
          <button v-if="!confirming" type="button" class="btn btn-ghost btn-sm text-base-content/60" @click="confirming = true">
            <Trash class="size-4" /> Let it go
          </button>
          <span v-else class="flex flex-wrap items-center gap-2 text-sm">
            <span>Let this entry go?</span>
            <button type="button" class="btn btn-error btn-sm" @click="remove">Yes, let it go</button>
            <button type="button" class="btn btn-ghost btn-sm" @click="confirming = false">Keep it</button>
          </span>
        </div>
        <button type="button" class="btn btn-primary" @click="emit('close')">Close</button>
      </div>
    </template>
  </div>
</template>
