<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage } from '@lumenize/ui';
import { client, store } from '../nebula';
import type { Archetype, Season, Stage } from '../ontology';
import type { Plan } from '../shapes';
import PlanCard from './PlanCard.vue';
import {
  ARCHETYPES,
  ARCHETYPE_LABEL,
  SEASONS,
  SEASON_LABEL,
  SEASON_TEXT,
  STAGES,
  STAGE_LABEL,
  clean,
  dayWords,
  stageHint,
} from '../seasons';
import type { Hemisphere } from '../seasons';

const props = defineProps<{ recipeId: string; hemisphere: Hemisphere }>();
const emit = defineEmits<{ close: [] }>();

const entry = computed(() => store.resources.Recipe[props.recipeId]);
const recipe = computed(() => entry.value?.value);

const busy = ref(false);

async function write(patch: Record<string, unknown>) {
  const snap = entry.value;
  if (!snap?.value) return;
  try {
    await client.resources.transaction({
      [props.recipeId]: {
        op: 'update',
        typeName: 'Recipe',
        value: clean({ ...snap.value, ...patch }),
      },
    });
  } catch (err) {
    store.lmz.toasts.push({ message: `That did not save: ${(err as Error).message}`, color: 'error' });
  }
}

function text(event: Event): string {
  return (event.target as HTMLInputElement | HTMLTextAreaElement).value;
}

function setField(field: string, event: Event) {
  const value = text(event);
  return write({ [field]: value || undefined });
}

function setSeason(event: Event) {
  return write({ season: text(event) as Season });
}

function setArchetype(event: Event) {
  return write({ archetype: text(event) as Archetype });
}

function toggleSupporting(a: Archetype) {
  const current = recipe.value?.supporting ?? [];
  const next = current.includes(a) ? current.filter((x) => x !== a) : [...current, a];
  return write({ supporting: next.length ? next : undefined });
}

/** Moving round the circle: the entry sits in one stage at a time, and remembers when it moved. */
function moveTo(stage: Stage) {
  if (recipe.value?.stage === stage) return;
  const moves = [...(recipe.value?.moves ?? []), { stage, at: new Date() }];
  return write({ stage, moves });
}

/** The history of when it moved, newest first, without the first arrival. */
const history = computed(() => {
  const moves = recipe.value?.moves ?? [];
  return [...moves].reverse().slice(0, 8);
});

// ── photos ────────────────────────────────────────────────────────────────
async function addPhotos(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  if (!files.length) return;
  const snap = entry.value;
  if (!snap?.value) return;
  busy.value = true;
  try {
    const nodeId = snap.meta.nodeId;
    const uploaded = await Promise.all(
      files.map((file) => client.resources.files.upload(file, { nodeId })),
    );
    await write({ photos: [...(snap.value.photos ?? []), ...uploaded] });
  } catch (err) {
    store.lmz.toasts.push({ message: `That photo did not upload: ${(err as Error).message}`, color: 'error' });
  } finally {
    busy.value = false;
    input.value = '';
  }
}

function removePhoto(id: string) {
  return write({ photos: (recipe.value?.photos ?? []).filter((p) => p.id !== id) });
}

// ── plans ─────────────────────────────────────────────────────────────────
const plans = computed<Plan[]>(() => recipe.value?.plans ?? []);

function addPlan() {
  const next: Plan = { id: crypto.randomUUID(), occasion: '', recipeText: recipe.value?.recipeText ?? '' };
  return write({ plans: [...plans.value, next] });
}

/**
 * Last season's plan stays exactly as it was; the new one is its own copy beside it,
 * and remembers which plan it came from. Remembering stays with the occasion it
 * belongs to, so the copy starts with a clean page and last time's lessons are
 * shown beside it instead.
 */
function copyPlan(index: number) {
  const source = plans.value[index];
  if (!source) return;
  const sourceId = source.id ?? crypto.randomUUID();
  const copy: Plan = clean({
    id: crypto.randomUUID(),
    occasion: source.occasion,
    occasionDate: undefined,
    recipeText: source.recipeText,
    shopping: (source.shopping ?? []).map((it) => ({ text: it.text, done: false })),
    guests: source.guests ? [...source.guests] : undefined,
    notes: undefined,
    remembering: undefined,
    photos: undefined,
    copiedFrom: clean({
      occasion: source.occasion,
      occasionDate: source.occasionDate,
      planId: sourceId,
    }),
  });
  const next = plans.value.map((p, i) => (i === index ? clean({ ...p, id: sourceId }) : p));
  return write({ plans: [...next, copy] });
}

// ── letting it go ─────────────────────────────────────────────────────────
const confirming = ref(false);

async function remove() {
  try {
    await client.resources.transaction({
      [props.recipeId]: { op: 'delete', typeName: 'Recipe' },
    });
    emit('close');
  } catch (err) {
    store.lmz.toasts.push({ message: `That did not go: ${(err as Error).message}`, color: 'error' });
  }
}
</script>

<template>
  <div v-if="entry?.readError" role="alert" class="alert alert-warning">
    {{ entry.readError.message }}
  </div>

  <div v-else-if="!recipe" class="flex flex-col gap-4">
    <div class="skeleton h-10 w-2/3"></div>
    <div class="skeleton h-32 w-full"></div>
    <div class="skeleton h-32 w-full"></div>
  </div>

  <article v-else class="flex flex-col gap-6">
    <!-- name and where it came from -->
    <header class="flex flex-col gap-2">
      <div class="flex items-start justify-between gap-2">
        <input
          class="input input-ghost px-0 text-2xl font-semibold flex-1 min-w-0"
          :class="SEASON_TEXT[recipe.season]"
          placeholder="A recipe with no name yet"
          :value="recipe.name"
          @change="setField('name', $event)"
        />
        <button type="button" class="btn btn-ghost btn-sm" @click="emit('close')">Back</button>
      </div>
      <p class="text-sm text-base-content/60">
        <span v-if="recipe.author">Kept by {{ recipe.author }}</span>
        <span v-if="recipe.author && recipe.source"> · </span>
        <span v-if="recipe.source">from {{ recipe.source }}</span>
      </p>
    </header>

    <!-- the circle -->
    <section class="flex flex-col gap-3">
      <div class="flex flex-wrap gap-2">
        <button
          v-for="s in STAGES"
          :key="s.key"
          type="button"
          class="btn btn-sm rounded-full"
          :class="recipe.stage === s.key ? 'btn-primary' : 'btn-ghost border border-base-300'"
          @click="moveTo(s.key)"
        >
          {{ s.label }}
        </button>
      </div>
      <p class="text-sm text-base-content/70">{{ stageHint(recipe.stage) }}</p>
      <p class="text-xs text-base-content/50">
        It comes round again — nothing here is a step to tick off.
      </p>
    </section>

    <!-- season and spirit -->
    <section class="card bg-base-200 border border-base-300">
      <div class="card-body gap-4">
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label class="flex flex-col gap-1">
            <span class="text-sm text-base-content/70">Season</span>
            <select class="select w-full" :value="recipe.season" @change="setSeason">
              <option v-for="s in SEASONS" :key="s" :value="s">{{ SEASON_LABEL[s] }}</option>
            </select>
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-sm text-base-content/70">Spirit</span>
            <select class="select w-full" :value="recipe.archetype" @change="setArchetype">
              <option v-for="a in ARCHETYPES" :key="a" :value="a">{{ ARCHETYPE_LABEL[a] }}</option>
            </select>
          </label>
        </div>
        <div class="flex flex-col gap-2">
          <span class="text-sm text-base-content/70">Also carried by</span>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="a in ARCHETYPES"
              :key="a"
              type="button"
              class="btn btn-sm rounded-full"
              :class="(recipe.supporting ?? []).includes(a) ? 'btn-secondary' : 'btn-ghost border border-base-300'"
              @click="toggleSupporting(a)"
            >
              {{ ARCHETYPE_LABEL[a] }}
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- the little dream -->
    <section class="flex flex-col gap-2">
      <h2 class="text-lg">The little dream</h2>
      <textarea
        class="textarea w-full"
        rows="3"
        placeholder="What made you think of it?"
        :value="recipe.dream ?? ''"
        @change="setField('dream', $event)"
      ></textarea>
    </section>

    <!-- photos -->
    <section class="flex flex-col gap-3">
      <h2 class="text-lg">Photos</h2>
      <p v-if="!(recipe.photos ?? []).length" class="text-sm text-base-content/60">
        A photo is always welcome, and never needed.
      </p>
      <div v-if="(recipe.photos ?? []).length" class="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div v-for="photo in recipe.photos ?? []" :key="photo.id" class="flex flex-col gap-1">
          <FileImage
            :resource="recipeId"
            :valid-from="entry.meta.validFrom"
            :file="photo"
            :alt="photo.name"
            class="h-32 w-full rounded-box object-cover"
          />
          <button type="button" class="btn btn-ghost btn-xs self-start" @click="removePhoto(photo.id)">
            Remove
          </button>
        </div>
      </div>
      <input
        type="file"
        accept="image/*"
        multiple
        class="file-input file-input-sm w-full"
        :disabled="busy"
        @change="addPhotos"
      />
    </section>

    <!-- learning -->
    <section class="flex flex-col gap-2">
      <h2 class="text-lg">Learning about it</h2>
      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">The recipe</span>
        <textarea
          class="textarea w-full"
          rows="6"
          placeholder="The ingredients and the way of it"
          :value="recipe.recipeText ?? ''"
          @change="setField('recipeText', $event)"
        ></textarea>
      </label>
      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">What I am finding out</span>
        <textarea
          class="textarea w-full"
          rows="3"
          placeholder="Where it came from, what to look for…"
          :value="recipe.learning ?? ''"
          @change="setField('learning', $event)"
        ></textarea>
      </label>
    </section>

    <!-- preparing and remembering: the plans, each remembered on its own -->
    <section class="flex flex-col gap-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-lg">Plans for the occasion</h2>
        <button type="button" class="btn btn-sm" @click="addPlan">A new plan</button>
      </div>
      <p v-if="!plans.length" class="text-sm text-base-content/60">
        When you decide to make it for an occasion, a plan holds the recipe, a shopping list and
        who is coming — and afterwards, how that day went.
      </p>
      <PlanCard
        v-for="(_, i) in plans"
        :key="plans[i]?.id ?? i"
        :recipe-id="recipeId"
        :index="i"
        :hemisphere="hemisphere"
        @copy="copyPlan"
      />
    </section>

    <!-- reflecting -->
    <section class="flex flex-col gap-2">
      <h2 class="text-lg">Reflecting on it</h2>
      <p class="text-sm text-base-content/60">
        Looking back over the years, and what it has come to mean.
      </p>
      <textarea
        class="textarea w-full"
        rows="4"
        placeholder="What it has come to mean"
        :value="recipe.reflection ?? ''"
        @change="setField('reflection', $event)"
      ></textarea>
    </section>

    <!-- how it has moved -->
    <section v-if="history.length" class="flex flex-col gap-2">
      <h2 class="text-lg">How it has moved</h2>
      <ul class="flex flex-col gap-1 text-sm text-base-content/60">
        <li v-for="(m, i) in history" :key="i">
          {{ STAGE_LABEL[m.stage] }} — {{ dayWords(m.at) }}
        </li>
      </ul>
    </section>

    <!-- letting it go -->
    <footer class="flex flex-col gap-2 border-t border-base-300 pt-4">
      <button v-if="!confirming" type="button" class="btn btn-ghost btn-sm self-start" @click="confirming = true">
        Let this recipe go
      </button>
      <div v-else class="flex flex-wrap items-center gap-2">
        <span class="text-sm text-base-content/70">Let it go for good?</span>
        <button type="button" class="btn btn-error btn-sm" @click="remove">Yes, let it go</button>
        <button type="button" class="btn btn-ghost btn-sm" @click="confirming = false">Keep it</button>
      </div>
    </footer>
  </article>
</template>
