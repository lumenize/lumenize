<script setup lang="ts">
/**
 * A chat's text box, which takes files: `<MessageInput :node-id="chatNodeId" @send="post" />`.
 * The `+` button picks files, and dropping files on it or pasting one into it does the same, such
 * as a screenshot from the clipboard. Each file shows as a chip with its name, and uploads at once
 * to the orgTree node `nodeId` names, so a person who may write a post there may attach to it.
 * `nodeId` may also be a function that answers the id, which is called when files are added, for a
 * chat whose node is made only once something is stored in it.
 *
 * It emits `send` with the text and each file's `_File` value once every file's bytes are stored,
 * and the caller writes the post. A chip that failed, such as a file over the 25 MiB a file may
 * hold, shows why, and nothing is sent until it is removed. Enter sends and Shift+Enter adds a line. The default slot is
 * the send button's content.
 *
 * A send leaves focus in the text box, and so does a `disabled` the page sets while it writes the
 * post: the box is then read-only, since a browser takes focus from a disabled one.
 *
 * It needs the page's store, which `createLumenizeUi` provides, as `FileImage` does, and is written
 * `<script setup>` with no `vapor` so each app's build compiles it as it compiles its own components.
 */
import { computed, inject, nextTick, reactive, ref } from 'vue';
import { MAX_FILE_BYTES, clientOf, type _File } from '@lumenize/resources/frontend';
import { LUMENIZE_STORE } from './store-key';

const props = defineProps<{ nodeId: string | (() => Promise<string>); placeholder?: string; disabled?: boolean }>();
const emit = defineEmits<{ send: [message: { text: string; attachments: _File[] }] }>();

const store = inject(LUMENIZE_STORE, undefined);
// Plain: only an app wired without `createLumenizeUi` gets here, and Vue logs it, since that app sets no handler.
if (!store) throw new Error('MessageInput needs the store createLumenizeUi provides; install it in main.ts');
const files = clientOf(store).resources.files;
const TOO_BIG = `over ${MAX_FILE_BYTES / (1024 * 1024)} MiB`;

interface Chip {
  key: string;
  name: string;
  uploading: boolean;
  /** Why the file was not stored, which the chip shows. */
  error?: string;
  /** The file's value once its bytes are stored, or `undefined` if they were not. */
  stored?: Promise<_File | undefined>;
}

const draft = ref('');
const chips = ref<Chip[]>([]);
const sending = ref(false);
const picker = ref<HTMLInputElement | null>(null);
const box = ref<HTMLTextAreaElement | null>(null);
const chipList = ref<HTMLUListElement | null>(null);

// While a send waits for its uploads, the chips it will clear stay as they are.
const locked = computed(() => props.disabled || sending.value);
const uploading = computed(() => chips.value.some((c) => c.uploading));
const canSend = computed(() => !locked.value && !chips.value.some((c) => c.error)
  && (draft.value.trim() !== '' || chips.value.length > 0));

function add(list: FileList | null | undefined): void {
  if (locked.value) return;
  let nodeId: Promise<string> | undefined;
  for (const given of Array.from(list ?? [])) {
    // One name for the chip, the stored value and the saved file; a pasted image may have none.
    const file = given.name ? given : new File([given], 'pasted file', { type: given.type });
    const chip = reactive<Chip>({ key: crypto.randomUUID(), name: file.name, uploading: false });
    if (file.size > MAX_FILE_BYTES) {
      chip.error = TOO_BIG;
    } else {
      chip.uploading = true;
      nodeId ??= typeof props.nodeId === 'string' ? Promise.resolve(props.nodeId) : props.nodeId();
      chip.stored = nodeId.then((id) => files.upload(file, { nodeId: id }))
        .catch((error: Error) => { chip.error = error.message; return undefined; })
        .finally(() => { chip.uploading = false; });
    }
    chips.value.push(chip);
  }
}

function onPick(event: Event): void {
  const input = event.target as HTMLInputElement;
  add(input.files);
  input.value = ''; // so picking the same file again adds it again
}

function onPaste(event: ClipboardEvent): void {
  if (!event.clipboardData?.files.length) return; // plain text pastes as text
  event.preventDefault();
  add(event.clipboardData.files);
}

/** Focus goes to the next file's button, or the last one's, or the text box once none is left. */
async function remove(chip: Chip): Promise<void> {
  if (locked.value) return;
  const at = chips.value.findIndex((c) => c.key === chip.key);
  chips.value = chips.value.filter((c) => c.key !== chip.key);
  await nextTick();
  const buttons = [...chipList.value?.querySelectorAll('button') ?? []];
  (buttons[at] ?? buttons.at(-1) ?? box.value)?.focus();
}

async function send(): Promise<void> {
  if (!canSend.value) return;
  box.value?.focus(); // the button that may have it is about to be disabled
  sending.value = true;
  try {
    const values = await Promise.all(chips.value.map((c) => c.stored));
    const attachments = values.filter((v): v is _File => v !== undefined);
    // A chip that failed while it uploaded stays, with its error, and nothing is sent.
    if (attachments.length < values.length) return;
    const text = draft.value.trim();
    draft.value = '';
    chips.value = [];
    emit('send', { text, attachments });
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <form class="flex flex-col gap-2" @submit.prevent="send" @dragover.prevent @drop.prevent="add($event.dataTransfer?.files)">
    <ul v-if="chips.length" ref="chipList" class="flex flex-wrap gap-2" data-testid="attachment-chips">
      <li
        v-for="chip in chips"
        :key="chip.key"
        :class="['badge gap-1', chip.error ? 'badge-error' : 'badge-ghost']"
        data-testid="attachment-chip"
        :data-name="chip.name"
        :data-error="chip.error"
      >
        <span class="truncate max-w-48">{{ chip.name }}</span>
        <span v-if="chip.error" role="alert" class="text-xs"><span class="sr-only">{{ chip.name }}: </span><span data-testid="attachment-error">{{ chip.error }}</span></span>
        <button type="button" class="btn btn-ghost btn-xs" :aria-label="`Remove ${chip.name}`" :disabled="locked" @click="remove(chip)">×</button>
      </li>
    </ul>
    <!-- One box around the buttons and the text, so it reads as a single control. -->
    <div class="flex items-end gap-1 rounded-box border border-base-300 bg-base-100 p-1.5 focus-within:outline-2 focus-within:outline-primary">
      <button type="button" class="btn btn-ghost btn-square text-lg" aria-label="Add files" data-testid="attach-button" :disabled="locked" @click="picker?.click()">+</button>
      <input ref="picker" type="file" multiple class="hidden" data-testid="attach-input" @change="onPick" />
      <textarea
        ref="box"
        v-model="draft"
        class="max-h-40 min-w-0 flex-1 resize-none self-center bg-transparent px-1 py-1.5 outline-none field-sizing-content"
        rows="1"
        aria-label="Message"
        :placeholder="placeholder"
        :readonly="locked"
        @keydown.enter.exact.prevent="send"
        @paste="onPaste"
      ></textarea>
      <button class="btn btn-primary" data-testid="send-button" :disabled="!canSend" :aria-busy="uploading || sending">
        <slot>Send</slot>
      </button>
    </div>
  </form>
</template>
