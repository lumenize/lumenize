<script setup lang="ts">
/** A membership's consent as a dialog over Home, whose list shows where the person was. */
import { Modal } from '@lumenize/ui';
import ConsentCard from './ConsentCard.vue';
import type { AcceptedAs, Consent } from './consent';

defineProps<{ consent: Consent; busy: boolean }>();
const emit = defineEmits<{ accept: [names: AcceptedAs]; decline: [] }>();
</script>

<template>
  <Modal aria-labelledby="consent-title" data-testid="consent-dialog" @close="emit('decline')">
    <ConsentCard class="modal-box" :consent="consent" :busy="busy" @accept="(names) => emit('accept', names)" @decline="emit('decline')" />
  </Modal>
</template>
