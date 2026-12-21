<script setup lang="ts">
import { computed, ref } from 'vue';
import { Modal } from '@lumenize/ui';
import { client, store } from '../nebula';
import { isPermissionDeniedError } from '@lumenize/resources/frontend';
import {
  HEMISPHERE_LABEL, SEASON_LABEL, hemisphereOf, seasonOrder, seasonMonths, settingsIdOf, settingsQuery, type Hemisphere,
} from '../almanac';
import SeasonIcon from './SeasonIcon.vue';

const props = defineProps<{ almanacId: string; label: string; canChange: boolean }>();
const emit = defineEmits<{ close: [] }>();

const HEMISPHERES: Hemisphere[] = ['northern', 'southern'];
const current = computed(() => hemisphereOf(props.almanacId));
const settings = computed(() => settingsQuery(props.almanacId));
const saving = ref(false);
const error = ref('');

async function choose(h: Hemisphere) {
  error.value = '';
  if (settings.value.ids === undefined) return; // still arriving
  const id = settingsIdOf(props.almanacId);
  const v = id ? store.resources.AlmanacSettings[id]?.value : undefined;
  if (v) { v.hemisphere = h; return; }
  saving.value = true;
  try {
    await client.resources.transaction({
      [crypto.randomUUID()]: { op: 'create', typeName: 'AlmanacSettings', nodeId: props.almanacId, value: { hemisphere: h } },
    });
  } catch (err) {
    error.value = `That couldn't be saved just now. ${(err as Error).message}`;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Modal @close="emit('close')">
    <div class="modal-box flex flex-col gap-4">
      <h3 class="text-2xl">Seasons</h3>
      <p class="text-sm text-base-content/70">
        Where in the world is {{ label }} kept? Its seasons follow the calendar of that half of the world.
      </p>

      <div v-if="isPermissionDeniedError(settings.readError)" role="alert" class="alert alert-warning text-sm">
        The settings of {{ label }} can't be opened. Ask the person who looks after this app to let you in.
      </div>
      <div v-else-if="settings.readError" role="alert" class="alert alert-warning text-sm">{{ settings.readError.message }}</div>
      <div v-else-if="settings.ids === undefined" class="skeleton h-32"></div>
      <div v-else class="flex flex-col gap-3">
        <button
          v-for="h in HEMISPHERES" :key="h" type="button"
          class="card border text-left transition"
          :class="current === h ? 'border-primary bg-base-200' : 'border-base-300 hover:border-primary'"
          :aria-pressed="current === h" :disabled="!canChange || saving"
          @click="choose(h)"
        >
          <div class="card-body gap-2 p-4">
            <div class="flex items-center justify-between gap-2">
              <span class="font-display text-lg">{{ HEMISPHERE_LABEL[h] }}</span>
              <span v-if="current === h" class="badge badge-primary badge-sm">chosen</span>
            </div>
            <ul class="grid grid-cols-1 gap-1 text-sm text-base-content/70 sm:grid-cols-2">
              <li v-for="s in seasonOrder(h)" :key="s" class="flex items-center gap-2">
                <SeasonIcon :season="s" icon-class="size-4 shrink-0" />
                <span>{{ SEASON_LABEL[s] }}: {{ seasonMonths(s, h) }}</span>
              </li>
            </ul>
          </div>
        </button>
        <p v-if="!canChange" class="text-sm italic text-base-content/60">Only the keeper of this almanac can change this.</p>
      </div>

      <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>
      <div class="modal-action">
        <button type="button" class="btn" @click="emit('close')">Done</button>
      </div>
    </div>
  </Modal>
</template>
