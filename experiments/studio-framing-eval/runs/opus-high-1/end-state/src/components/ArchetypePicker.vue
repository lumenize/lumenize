<script setup lang="ts">
import { ARCHETYPES, ARCHETYPE_LABEL, type Archetype } from '../almanac';
import ArchetypeIcon from './ArchetypeIcon.vue';

const props = defineProps<{ main: Archetype | undefined; supporting: Archetype[] | undefined; showSupporting?: boolean }>();
const emit = defineEmits<{ main: [Archetype]; supporting: [Archetype[]] }>();

function pickMain(a: Archetype) {
  emit('main', a);
  const sup = props.supporting ?? [];
  if (sup.includes(a)) emit('supporting', sup.filter((s) => s !== a));
}

function toggleSupporting(a: Archetype) {
  const sup = props.supporting ?? [];
  emit('supporting', sup.includes(a) ? sup.filter((s) => s !== a) : [...sup, a]);
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex flex-col gap-2">
      <span class="text-sm text-base-content/70">Mostly</span>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="a in ARCHETYPES" :key="a" type="button"
          class="btn btn-sm" :class="main === a ? 'btn-primary' : 'btn-ghost border-base-300'"
          :aria-pressed="main === a"
          @click="pickMain(a)"
        >
          <ArchetypeIcon :archetype="a" icon-class="size-4" /> {{ ARCHETYPE_LABEL[a] }}
        </button>
      </div>
    </div>
    <div v-if="showSupporting && main" class="flex flex-col gap-2">
      <span class="text-sm text-base-content/70">With a little of (as many as you like, or none)</span>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="a in ARCHETYPES.filter((x) => x !== main)" :key="a" type="button"
          class="btn btn-xs" :class="(supporting ?? []).includes(a) ? 'btn-secondary' : 'btn-ghost border-base-300'"
          :aria-pressed="(supporting ?? []).includes(a)"
          @click="toggleSupporting(a)"
        >
          <ArchetypeIcon :archetype="a" icon-class="size-3" /> {{ ARCHETYPE_LABEL[a] }}
        </button>
      </div>
    </div>
  </div>
</template>
