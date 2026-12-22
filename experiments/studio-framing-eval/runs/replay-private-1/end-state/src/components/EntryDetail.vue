<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage } from '@lumenize/ui';
import ArrowLeft from '~icons/lucide/arrow-left';
import { client, store } from '../nebula';
import {
  ARCHETYPES, ARCHETYPE_LABEL, SEASONS, SEASON_BAR, SEASON_LABEL, SEASON_TINT, STAGES,
  STAGE_INVITE, STAGE_LABEL, formatDay, type Archetype, type Season, type Stage,
} from '../almanac';
import PlanCard from './PlanCard.vue';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ back: [] }>();

const snap = computed(() => store.resources.Entry[props.id]);
const entry = computed(() => snap.value?.value);
const season = computed<Season>(() => (entry.value?.season ?? 'spring') as Season);
const stage = computed<Stage>(() => (entry.value?.stage ?? 'imagining') as Stage);

const planIds = computed(() => entry.value?.plans ?? []);
const moves = computed(() => entry.value?.moves ?? []);

const error = ref<string>();

async function moveTo(next: Stage) {
  const s = snap.value;
  if (!s?.value || s.value.stage === next) return;
  const at = new Date();
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Entry',
        value: { ...s.value, stage: next, moves: [...(s.value.moves ?? []), { stage: next, at }] },
      },
    });
  } catch (err) {
    error.value = (err as Error).message;
  }
}

async function toggleSupporting(a: Archetype) {
  const s = snap.value;
  if (!s?.value) return;
  const current = s.value.supporting ?? [];
  const next = current.includes(a) ? current.filter((x) => x !== a) : [...current, a];
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Entry', value: { ...s.value, supporting: next } },
    });
  } catch (err) {
    error.value = (err as Error).message;
  }
}

async function addPhotos(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  const s = snap.value;
  if (!files.length || !s?.value) return;
  try {
    const uploaded = await Promise.all(
      files.map((file) => client.resources.files.upload(file, { nodeId: s.meta.nodeId })),
    );
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Entry',
        value: { ...s.value, photos: [...(s.value.photos ?? []), ...uploaded] },
      },
    });
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    input.value = '';
  }
}

async function newPlan() {
  const s = snap.value;
  if (!s?.value) return;
  const planId = crypto.randomUUID();
  try {
    await client.resources.transaction({
      [planId]: {
        op: 'create',
        typeName: 'Plan',
        nodeId: s.meta.nodeId,
        value: {
          entry: props.id,
          title: `${s.value.title} — a plan`,
          recipe: s.value.recipe ?? '',
          shopping: [],
          guests: [],
        },
      },
      [props.id]: {
        op: 'update',
        typeName: 'Entry',
        value: { ...s.value, plans: [...(s.value.plans ?? []), planId] },
      },
    });
  } catch (err) {
    error.value = (err as Error).message;
  }
}
</script>

<template>
  <div v-if="snap?.readError" role="alert" class="alert alert-warning">
    <span>This entry cannot be read right now.</span>
  </div>

  <div v-else-if="!entry" class="flex flex-col gap-4">
    <div class="skeleton h-8 w-40"></div>
    <div class="skeleton h-40 w-full"></div>
  </div>

  <article v-else class="flex flex-col gap-8">
    <button class="btn btn-ghost btn-sm w-fit -ml-2" @click="emit('back')">
      <ArrowLeft class="size-4" />
      Back
    </button>

    <header class="flex flex-col gap-3">
      <div class="flex min-w-0 items-start gap-3">
        <span class="mt-1 h-8 w-1.5 shrink-0 rounded-full" :class="SEASON_BAR[season]"></span>
        <div class="min-w-0 flex-1">
          <h2 class="break-words text-2xl md:text-3xl">{{ entry.title }}</h2>
          <p v-if="entry.author || entry.source" class="mt-1 text-sm text-base-content/60">
            <span v-if="entry.author">{{ entry.author }}</span>
            <span v-if="entry.author && entry.source"> · </span>
            <span v-if="entry.source">{{ entry.source }}</span>
          </p>
        </div>
      </div>
    </header>

    <!-- The circle -->
    <section class="flex flex-col gap-3">
      <h3 class="text-base text-base-content/70">Where it sits on the circle</h3>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="s in STAGES"
          :key="s"
          class="btn btn-sm"
          :class="stage === s ? 'btn-primary' : 'btn-outline'"
          @click="moveTo(s)"
        >
          {{ STAGE_LABEL[s] }}
        </button>
      </div>
      <p class="text-sm text-base-content/60">{{ STAGE_INVITE[stage] }}</p>

      <details v-if="moves.length" class="collapse collapse-arrow border border-base-300 bg-base-200/40">
        <summary class="collapse-title text-sm">When it moved</summary>
        <div class="collapse-content">
          <ol class="flex flex-col gap-2 text-sm">
            <li v-for="(m, i) in moves" :key="i" class="flex flex-wrap items-baseline gap-2">
              <span class="badge badge-sm badge-ghost">{{ STAGE_LABEL[m.stage] }}</span>
              <span class="text-base-content/60">{{ formatDay(m.at) }}</span>
            </li>
          </ol>
        </div>
      </details>
    </section>

    <!-- Season and spirit -->
    <section class="flex flex-col gap-3">
      <h3 class="text-base text-base-content/70">Season and spirit</h3>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="s in SEASONS"
          :key="s"
          class="btn btn-sm border"
          :class="season === s ? SEASON_TINT[s] : 'btn-ghost'"
          @click="snap?.value && (snap.value.season = s)"
        >
          {{ SEASON_LABEL[s] }}
        </button>
      </div>
      <p class="text-xs text-base-content/50">
        Whichever season it belongs to — the one it is made in, or the one you think of it in.
      </p>

      <div class="flex flex-wrap gap-2">
        <button
          v-for="a in ARCHETYPES"
          :key="a"
          class="btn btn-sm"
          :class="entry.archetype === a ? 'btn-secondary' : 'btn-ghost'"
          @click="snap?.value && (snap.value.archetype = a)"
        >
          {{ ARCHETYPE_LABEL[a] }}
        </button>
      </div>
      <p class="text-xs text-base-content/50">Tap a spirit to make it the main one; tap the small ones below to add them alongside.</p>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="a in ARCHETYPES"
          :key="a"
          class="btn btn-xs"
          :class="(entry.supporting ?? []).includes(a) ? 'btn-accent' : 'btn-ghost'"
          @click="toggleSupporting(a)"
        >
          {{ ARCHETYPE_LABEL[a] }}
        </button>
      </div>
    </section>

    <!-- Photos -->
    <section class="flex flex-col gap-3">
      <h3 class="text-base text-base-content/70">Photos</h3>
      <div v-if="(entry.photos ?? []).length" class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FileImage
          v-for="photo in entry.photos"
          :key="photo.id"
          :resource="id"
          :valid-from="snap!.meta.validFrom"
          :file="photo"
          :alt="photo.name"
          class="h-56 w-full rounded-box object-cover"
        />
      </div>
      <p v-else class="text-sm text-base-content/50">No photos, and none needed.</p>
      <input type="file" accept="image/*" multiple class="file-input file-input-sm w-full sm:w-auto" @change="addPhotos" />
    </section>

    <!-- Notes for the stage -->
    <section class="flex flex-col gap-4">
      <label v-if="stage === 'imagining' || entry.dream" class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">The little dream</span>
        <textarea v-model="entry.dream" class="textarea w-full" rows="3" placeholder="What made you think of it?"></textarea>
      </label>

      <label v-if="stage !== 'imagining' || entry.recipe" class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">The recipe</span>
        <textarea v-model="entry.recipe" class="textarea w-full" rows="6" placeholder="Write it out the way you would tell someone."></textarea>
      </label>

      <label v-if="entry.notes !== undefined || stage === 'learning'" class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">Notes</span>
        <textarea v-model="entry.notes" class="textarea w-full" rows="3" placeholder="What you have picked up along the way."></textarea>
      </label>

      <label v-if="stage === 'remembering' || entry.differently" class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">What you'd do differently</span>
        <textarea v-model="entry.differently" class="textarea w-full" rows="3" placeholder="A little more lemon, a little less sugar…"></textarea>
      </label>

      <div v-if="stage === 'reflecting' || entry.carryForward" class="flex flex-col gap-3">
        <div v-if="planIds.length" class="rounded-box border border-base-300 bg-base-200/40 p-3">
          <p class="text-sm text-base-content/70">The years so far</p>
          <ol class="mt-2 flex flex-col gap-1 text-sm">
            <li v-for="(planId, i) in planIds" :key="planId" class="flex flex-wrap items-baseline gap-2">
              <span class="text-base-content/50">{{ i + 1 }}.</span>
              <span class="min-w-0 break-words">{{ store.resources.Plan[planId]?.value?.title ?? 'a plan' }}</span>
              <span v-if="store.resources.Plan[planId]?.meta?.validFrom" class="text-base-content/50">
                {{ formatDay(store.resources.Plan[planId]!.meta.validFrom) }}
              </span>
            </li>
          </ol>
        </div>

        <label class="flex flex-col gap-1">
          <span class="text-sm text-base-content/70">What it has come to mean</span>
          <textarea
            v-model="entry.carryForward"
            class="textarea w-full"
            rows="4"
            placeholder="A few quiet thoughts, looking back over the years."
          ></textarea>
        </label>
      </div>
    </section>

    <!-- Plans -->
    <section class="flex flex-col gap-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="text-base text-base-content/70">Plans</h3>
        <button class="btn btn-sm btn-outline" @click="newPlan">Make a plan</button>
      </div>

      <p v-if="!planIds.length" class="text-sm text-base-content/50">
        When you decide to make it for a gathering, a plan holds the recipe, the shopping list and
        who is coming. Next year you can copy it and tweak it.
      </p>

      <PlanCard v-for="planId in planIds" :key="planId" :id="planId" :entry-id="id" />
    </section>

    <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>
  </article>
</template>
