<script setup lang="ts">
import { computed, ref } from 'vue';
import { client, store } from '../nebula';
import Plus from '~icons/lucide/plus';
import X from '~icons/lucide/x';

const props = defineProps<{ id: string }>();

const entry = computed(() => store.resources.Entry[props.id]);
const lists = computed(() => entry.value?.value?.preparing?.lists ?? []);
const newItem = ref<Record<number, string>>({});

async function write(nextLists: { title: string; items: { text: string; done: boolean }[] }[]) {
  const value = entry.value?.value;
  if (!value) return;
  try {
    await client.resources.transaction({
      [props.id]: {
        op: 'update',
        typeName: 'Entry',
        value: { ...value, preparing: { ...value.preparing, lists: nextLists } },
      },
    });
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  }
}

const copy = () => lists.value.map((l) => ({ title: l.title, items: [...(l.items ?? [])] }));

async function addItem(index: number) {
  const text = (newItem.value[index] ?? '').trim();
  if (!text) return;
  const next = copy();
  next[index].items.push({ text, done: false });
  await write(next);
  newItem.value[index] = '';
}

async function removeItem(index: number, itemIndex: number) {
  const next = copy();
  next[index].items = next[index].items.filter((_, i) => i !== itemIndex);
  await write(next);
}

async function addList() {
  const next = copy();
  next.push({ title: '', items: [] });
  await write(next);
}

async function removeList(index: number) {
  const next = copy();
  next.splice(index, 1);
  await write(next);
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="grid grid-cols-1 gap-5 sm:grid-cols-3">
      <section v-for="(list, li) in lists" :key="li" class="flex flex-col gap-2 min-w-0">
        <div class="flex items-center gap-1 min-w-0">
          <input
            v-if="entry?.value"
            v-model="store.resources.Entry[id].value.preparing.lists[li].title"
            class="input input-sm input-ghost px-0 font-semibold uppercase tracking-wide text-base-content/60 min-w-0 flex-1"
            placeholder="A list"
          />
          <button
            class="btn btn-ghost btn-xs"
            aria-label="Remove this list"
            @click="removeList(li)"
          >
            <X class="size-4" />
          </button>
        </div>

        <ul v-if="(list.items ?? []).length" class="flex flex-col gap-1">
          <li v-for="(item, ii) in list.items" :key="ii" class="flex items-center gap-2 min-w-0">
            <template v-if="entry?.value">
              <input
                type="checkbox"
                class="checkbox checkbox-sm"
                v-model="store.resources.Entry[id].value.preparing.lists[li].items[ii].done"
              />
              <input
                class="input input-sm input-ghost flex-1 min-w-0"
                :class="{ 'line-through text-base-content/50': item.done }"
                v-model="store.resources.Entry[id].value.preparing.lists[li].items[ii].text"
              />
            </template>
            <button class="btn btn-ghost btn-xs" aria-label="Remove" @click="removeItem(li, ii)">
              <X class="size-4" />
            </button>
          </li>
        </ul>

        <form class="flex gap-2" @submit.prevent="addItem(li)">
          <input
            class="input input-sm flex-1 min-w-0"
            :value="newItem[li] ?? ''"
            :placeholder="list.title ? `Add to ${list.title.toLowerCase()}…` : 'Add an item…'"
            @input="newItem[li] = ($event.target as HTMLInputElement).value"
          />
          <button
            type="submit"
            class="btn btn-sm btn-ghost"
            :disabled="!(newItem[li] ?? '').trim()"
            aria-label="Add"
          >
            <Plus class="size-4" />
          </button>
        </form>
      </section>
    </div>

    <button class="btn btn-ghost btn-sm self-start gap-1" @click="addList">
      <Plus class="size-4" /> Another list
    </button>
  </div>
</template>
