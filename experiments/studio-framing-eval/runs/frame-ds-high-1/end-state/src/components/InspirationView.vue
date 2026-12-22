<script setup lang="ts">
import { computed } from 'vue';
import { store } from '../nebula';
import { SEASON_LABEL, SEASON_STYLE } from '../seasons';
import { FEELINGS, FEELING_HINT, FEELING_LABEL, type Feeling } from '../feelings';
import { TEMPLATES, carriesFeeling, type Template } from '../inspiration';
import { KIND_WORDS, type EntryRef } from '../kinds';
import EntryCard from './EntryCard.vue';

/**
 * Inspiration — a small shelf of starting points to be drawn to, and a way to
 * wander by feeling. Taking a starting point makes the person's own copy, which
 * quietly remembers which one it came from.
 */
const props = defineProps<{ entries: EntryRef[]; feeling: Feeling | null }>();
const emit = defineEmits<{
  open: [ref: EntryRef];
  take: [template: Template];
  wander: [feeling: Feeling | null];
}>();

const chosen = computed(() => props.feeling);

/** The starting points on the shelf, narrowed to the feeling being wandered through. */
const shelf = computed(() =>
  chosen.value
    ? TEMPLATES.filter((t) => carriesFeeling(t.feeling, t.supporting, chosen.value!))
    : TEMPLATES,
);

/** What is already in the almanac that carries the feeling being wandered through. */
const mine = computed(() => {
  if (!chosen.value) return [];
  return props.entries.filter((e) => {
    const v = store.resources[e.kind]?.[e.id]?.value;
    return v ? carriesFeeling(v.feeling, v.supporting, chosen.value!) : false;
  });
});
</script>

<template>
  <section class="flex flex-col gap-6">
    <div class="min-w-0">
      <h2 class="font-display text-2xl">Inspiration</h2>
      <p class="text-sm text-base-content/60">
        A few starting points, to be drawn to. Take one and it becomes your own to change however you like.
      </p>
    </div>

    <!-- Wandering by feeling -->
    <div class="flex flex-col gap-2">
      <span class="text-sm text-base-content/60">Wander by feeling</span>
      <div class="flex flex-wrap gap-2">
        <button
          type="button"
          class="btn btn-sm"
          :class="chosen === null ? 'btn-neutral' : 'btn-ghost'"
          @click="emit('wander', null)"
        >
          All
        </button>
        <button
          v-for="f in FEELINGS"
          :key="f"
          type="button"
          class="btn btn-sm"
          :class="chosen === f ? 'btn-neutral' : 'btn-ghost'"
          @click="emit('wander', f)"
        >
          {{ FEELING_LABEL[f] }}
        </button>
      </div>
      <p v-if="chosen" class="text-sm text-base-content/60">{{ FEELING_HINT[chosen] }}</p>
    </div>

    <!-- What is already in the almanac that carries this feeling -->
    <div v-if="chosen" class="flex flex-col gap-3">
      <h3 class="font-display text-lg">From your almanac</h3>
      <p v-if="mine.length === 0" class="rounded-box border border-dashed border-base-300 p-5 text-center text-sm text-base-content/60">
        Nothing of yours feels that way yet — and nothing needs to.
      </p>
      <div v-else class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <EntryCard v-for="e in mine" :key="`${e.kind}:${e.id}`" :kind="e.kind" :id="e.id" @open="emit('open', $event)" />
      </div>
    </div>

    <!-- The shelf -->
    <div class="flex flex-col gap-3">
      <h3 class="font-display text-lg">
        {{ chosen ? `On the shelf, feeling ${FEELING_LABEL[chosen].toLowerCase()}` : 'On the shelf' }}
      </h3>
      <p v-if="shelf.length === 0" class="text-sm text-base-content/50">
        Nothing on the shelf for that feeling just yet.
      </p>
      <div v-else class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <article
          v-for="t in shelf"
          :key="t.slug"
          class="card w-full min-w-0 border border-base-300 border-l-4 bg-base-100 shadow-sm"
          :class="SEASON_STYLE[t.season].edge"
        >
          <div class="card-body gap-2 p-4">
            <div class="flex flex-wrap items-center gap-2">
              <span class="badge badge-sm" :class="SEASON_STYLE[t.season].chip">{{ SEASON_LABEL[t.season] }}</span>
              <span class="text-xs text-base-content/50">{{ KIND_WORDS[t.kind].One }}</span>
            </div>
            <h4 class="font-display text-lg leading-snug break-words">{{ t.title }}</h4>
            <p class="text-sm text-base-content/60 break-words">{{ t.imagining }}</p>
            <p class="text-xs text-base-content/50">
              Feels {{ FEELING_LABEL[t.feeling].toLowerCase() }}<span v-for="s in t.supporting ?? []" :key="s">, {{ FEELING_LABEL[s].toLowerCase() }}</span>
            </p>
            <button type="button" class="btn btn-primary btn-sm mt-2 self-start" @click="emit('take', t)">
              Take it
            </button>
          </div>
        </article>
      </div>
    </div>
  </section>
</template>
