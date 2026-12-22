<script setup lang="ts">
import { computed, ref } from 'vue';
import Copy from '~icons/lucide/copy';
import { client, store } from '../nebula';
import { formatDay } from '../almanac';

const props = defineProps<{ id: string; entryId: string }>();

const snap = computed(() => store.resources.Plan[props.id]);
const plan = computed(() => snap.value?.value);

const newItem = ref('');
const newGuest = ref('');
const error = ref<string>();
const busy = ref(false);

const shopping = computed(() => plan.value?.shopping ?? []);
const guests = computed(() => plan.value?.guests ?? []);

/** The plans this one was copied from, oldest first, so the years can be traced back. */
const lineage = computed(() => {
  const chain: { id: string; title: string; at?: string }[] = [];
  let current = plan.value?.copiedFrom;
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    seen.add(current);
    const s = store.resources.Plan[current];
    chain.unshift({ id: current, title: s?.value?.title ?? 'a plan', at: s?.meta?.validFrom });
    current = s?.value?.copiedFrom;
  }
  return chain;
});

async function update(patch: Record<string, unknown>) {
  const s = snap.value;
  if (!s?.value) return;
  try {
    await client.resources.transaction({
      [props.id]: { op: 'update', typeName: 'Plan', value: { ...s.value, ...patch } },
    });
  } catch (err) {
    error.value = (err as Error).message;
  }
}

async function addItem() {
  const text = newItem.value.trim();
  if (!text) return;
  newItem.value = '';
  await update({ shopping: [...shopping.value, { text, done: false }] });
}

async function toggleItem(i: number) {
  const next = shopping.value.map((it, idx) => (idx === i ? { ...it, done: !it.done } : it));
  await update({ shopping: next });
}

async function removeItem(i: number) {
  await update({ shopping: shopping.value.filter((_, idx) => idx !== i) });
}

async function addGuest() {
  const name = newGuest.value.trim();
  if (!name) return;
  newGuest.value = '';
  await update({ guests: [...guests.value, name] });
}

async function removeGuest(i: number) {
  await update({ guests: guests.value.filter((_, idx) => idx !== i) });
}

/** Copy this plan for a new year, keeping this one exactly as it was. */
async function copyPlan() {
  const s = snap.value;
  const entrySnap = store.resources.Entry[props.entryId];
  if (!s?.value || !entrySnap?.value) return;
  busy.value = true;
  error.value = undefined;
  const planId = crypto.randomUUID();
  try {
    await client.resources.transaction({
      [planId]: {
        op: 'create',
        typeName: 'Plan',
        nodeId: s.meta.nodeId,
        value: {
          entry: props.entryId,
          title: s.value.title,
          recipe: s.value.recipe ?? '',
          shopping: (s.value.shopping ?? []).map((it) => ({ text: it.text, done: false })),
          guests: [...(s.value.guests ?? [])],
          notes: '',
          copiedFrom: props.id,
        },
      },
      [props.entryId]: {
        op: 'update',
        typeName: 'Entry',
        value: { ...entrySnap.value, plans: [...(entrySnap.value.plans ?? []), planId] },
      },
    });
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function removePlan() {
  const entrySnap = store.resources.Entry[props.entryId];
  if (!entrySnap?.value) return;
  busy.value = true;
  try {
    await client.resources.transaction({
      [props.id]: { op: 'delete', typeName: 'Plan' },
      [props.entryId]: {
        op: 'update',
        typeName: 'Entry',
        value: { ...entrySnap.value, plans: (entrySnap.value.plans ?? []).filter((p) => p !== props.id) },
      },
    });
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div v-if="snap?.readError" role="alert" class="alert alert-warning">
    <span>This plan cannot be read right now.</span>
  </div>

  <div v-else-if="!plan" class="skeleton h-40 w-full"></div>

  <article v-else class="card border border-base-300 bg-base-200/30">
    <div class="card-body gap-4">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <input
          v-model="plan.title"
          class="input input-ghost input-sm min-w-0 flex-1 px-0 text-lg font-medium"
          aria-label="Plan title"
        />
        <span class="text-xs text-base-content/50">{{ formatDay(snap!.meta.validFrom) }}</span>
      </div>

      <p v-if="lineage.length" class="text-xs text-base-content/60">
        Copied from
        <template v-for="(p, i) in lineage" :key="p.id">
          <span v-if="i > 0"> → </span>
          <span class="font-medium">{{ p.title }}</span>
          <span v-if="p.at"> ({{ formatDay(p.at) }})</span>
        </template>
      </p>

      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">The recipe for this plan</span>
        <textarea v-model="plan.recipe" class="textarea w-full" rows="5"></textarea>
      </label>

      <div class="flex flex-col gap-2">
        <span class="text-sm text-base-content/70">Shopping list</span>
        <ul v-if="shopping.length" class="flex flex-col gap-1">
          <li v-for="(item, i) in shopping" :key="i" class="flex items-center gap-2">
            <input
              type="checkbox"
              class="checkbox checkbox-sm"
              :checked="item.done"
              @change="toggleItem(i)"
            />
            <span class="min-w-0 flex-1 break-words text-sm" :class="{ 'line-through opacity-50': item.done }">
              {{ item.text }}
            </span>
            <button class="btn btn-ghost btn-xs" @click="removeItem(i)">Remove</button>
          </li>
        </ul>
        <form class="flex gap-2" @submit.prevent="addItem">
          <input v-model="newItem" class="input input-sm min-w-0 flex-1" placeholder="Plums, almonds…" />
          <button type="submit" class="btn btn-sm">Add</button>
        </form>
      </div>

      <div class="flex flex-col gap-2">
        <span class="text-sm text-base-content/70">Who's coming</span>
        <div v-if="guests.length" class="flex flex-wrap gap-2">
          <span v-for="(g, i) in guests" :key="i" class="badge badge-outline gap-1">
            {{ g }}
            <button class="text-base-content/50" :aria-label="`Remove ${g}`" @click="removeGuest(i)">×</button>
          </span>
        </div>
        <form class="flex gap-2" @submit.prevent="addGuest">
          <input v-model="newGuest" class="input input-sm min-w-0 flex-1" placeholder="A name" />
          <button type="submit" class="btn btn-sm">Add</button>
        </form>
      </div>

      <label class="flex flex-col gap-1">
        <span class="text-sm text-base-content/70">Notes</span>
        <textarea v-model="plan.notes" class="textarea w-full" rows="2" placeholder="Anything to remember for the day."></textarea>
      </label>

      <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>

      <div class="flex flex-wrap gap-2">
        <button class="btn btn-sm btn-primary" :disabled="busy" @click="copyPlan">
          <Copy class="size-4" />
          Copy for next time
        </button>
        <button class="btn btn-sm btn-ghost" :disabled="busy" @click="removePlan">Remove this plan</button>
      </div>
      <p class="text-xs text-base-content/50">
        Copying leaves this plan exactly as it was, and the new one remembers it came from here.
      </p>
    </div>
  </article>
</template>
