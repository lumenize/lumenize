<script setup lang="ts">
// Cooking it: a recipe read from across the counter, one step at a time. Nothing here is
// editable and nothing is saved — it is just the card, held up close.
import { computed, ref } from 'vue';
import { store } from '../nebula';
import { seasonClass } from '../almanac';
import ArrowLeft from '~icons/lucide/arrow-left';
import ArrowRight from '~icons/lucide/arrow-right';

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ close: [] }>();

const entry = computed(() => store.resources.Entry[props.id]?.value);
const steps = computed(() => (entry.value?.steps ?? []).filter((s) => s.trim().length > 0));
const ingredients = computed(() => entry.value?.ingredients ?? []);

const at = ref(0);
const step = computed(() => steps.value[at.value] ?? '');
const isLast = computed(() => at.value >= steps.value.length - 1);

const back = () => {
  if (at.value > 0) at.value -= 1;
};
const onward = () => {
  if (!isLast.value) at.value += 1;
};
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
      <h2 class="font-display text-2xl sm:text-3xl leading-snug break-words mb-4">
        {{ entry.title || 'Untitled' }}
      </h2>

      <!-- what it needs, read at a glance -->
      <section v-if="ingredients.length" class="mb-6">
        <ul class="flex flex-col gap-1">
          <li
            v-for="(ing, i) in ingredients"
            :key="i"
            class="flex items-baseline gap-2 text-base sm:text-lg"
          >
            <span class="w-24 sm:w-32 shrink-0 text-right text-base-content/55 text-sm sm:text-base">
              {{ ing.amount }}
            </span>
            <span class="flex-1 min-w-0 text-base-content">{{ ing.name }}</span>
          </li>
        </ul>
      </section>

      <!-- one step, large, with the rest counted quietly beside it -->
      <section v-if="steps.length">
        <p class="text-sm text-base-content/45 mb-2">
          Step {{ at + 1 }} of {{ steps.length }}
        </p>
        <p class="font-display text-xl sm:text-2xl leading-relaxed text-base-content whitespace-pre-line">
          {{ step }}
        </p>
      </section>
      <p v-else class="text-base-content/50 italic">
        No steps written down yet — close this and add them to the card.
      </p>

      <div class="modal-action items-center justify-between gap-2">
        <div class="flex items-center gap-1">
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            :disabled="at === 0"
            @click="back"
          >
            <ArrowLeft class="size-4" /> back
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            :disabled="isLast"
            @click="onward"
          >
            onward <ArrowRight class="size-4" />
          </button>
        </div>
        <button type="button" class="btn btn-primary" @click="emit('close')">Close</button>
      </div>
    </template>
  </div>
</template>
