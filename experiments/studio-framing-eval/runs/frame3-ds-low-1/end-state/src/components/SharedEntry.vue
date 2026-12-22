<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileImage } from '@lumenize/ui';
import { client, store } from '../nebula';
import { STAGE_DOT, STAGE_LABEL, STAGES, type Stage } from '../stages';
import { SEASON_CHIP, SEASON_DOT, SEASON_LABEL, SEASON_TINT, seasonChoice } from '../seasons';
import { KIND_BADGE, KIND_LABEL, KIND_LISTS, kindOf } from '../kinds';
import { findMyAlmanacNodeId } from '../almanac';
import ArrowLeft from '~icons/lucide/arrow-left';
import Gift from '~icons/lucide/gift';

const props = defineProps<{ id: string }>();

const entry = computed(() => store.resources.Entry[props.id]);
const value = computed(() => entry.value?.value);
const stage = computed<Stage>(() => (value.value?.stage ?? 'imagining') as Stage);
const kind = computed(() => kindOf(value.value?.kind));
const season = computed(() => seasonChoice(value.value?.season));

/** The almanac this entry belongs to, by the node it is attached to. */
const almanacLabel = computed(() => {
  const nodeId = entry.value?.meta?.nodeId;
  return (nodeId ? store.resources._OrgNode[nodeId]?.value?.label : undefined) ?? 'another almanac';
});

const myAlmanacNodeId = computed(() => findMyAlmanacNodeId());
const isMine = computed(() => !!myAlmanacNodeId.value && entry.value?.meta?.nodeId === myAlmanacNodeId.value);

const taking = ref(false);

/**
 * Take this entry into my own almanac: a new entry of my own, holding the recipe itself
 * (what was learned) and who wrote it, in Learning, with my kind's own empty lists.
 * The original stays where it is, untouched.
 */
async function takeIt() {
  const mine = myAlmanacNodeId.value;
  const v = value.value;
  if (!mine || !v) return;
  taking.value = true;
  try {
    const id = crypto.randomUUID();
    await client.resources.transaction({
      [id]: {
        op: 'create',
        typeName: 'Entry',
        nodeId: mine,
        value: {
          title: v.title,
          kind: v.kind,
          season: v.season,
          wroteBy: v.wroteBy,
          ...(v.cameFrom ? { cameFrom: v.cameFrom } : {}),
          from: props.id,
          handedDown: true,
          stage: 'learning',
          moves: [{ stage: 'learning', at: new Date() }],
          rememberPhotos: [],
          imagining: {},
          learning: { ...(v.learning?.notes ? { notes: v.learning.notes } : {}) },
          preparing: { lists: KIND_LISTS[kindOf(v.kind)].map((title) => ({ title, items: [] })) },
          remembering: {},
          reflecting: {},
        },
      },
    });
    const url = new URL(location.href);
    url.searchParams.delete('shared');
    url.searchParams.set('entry', id);
    history.pushState(null, '', url);
    dispatchEvent(new PopStateEvent('popstate'));
  } catch (err) {
    store.lmz.toasts.push({ message: (err as Error).message, color: 'error' });
  } finally {
    taking.value = false;
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <a href="?" class="btn btn-ghost btn-sm self-start gap-1">
      <ArrowLeft class="size-4" /> All entries
    </a>

    <!-- refused -->
    <div v-if="entry?.readError" role="alert" class="alert alert-warning">
      You can't see this entry. It may belong to someone else's almanac.
    </div>

    <!-- loading -->
    <div v-else-if="!value" class="flex flex-col gap-4">
      <div class="skeleton h-10 w-2/3"></div>
      <div class="skeleton h-6 w-1/3"></div>
      <div class="skeleton h-32 w-full"></div>
    </div>

    <template v-else>
      <div
        class="rounded-box border p-4 sm:p-5 flex flex-col gap-6"
        :class="season ? SEASON_TINT[season] : 'bg-base-100 border-base-300'"
      >
        <header class="flex flex-col gap-2">
          <h1 class="font-display text-2xl font-semibold break-words">{{ value.title || 'Untitled' }}</h1>
          <div class="flex flex-wrap gap-2 items-center text-sm text-base-content/70">
            <span class="badge badge-sm badge-outline" :class="KIND_BADGE[kind]">{{ KIND_LABEL[kind] }}</span>
            <span
              v-if="season"
              class="badge badge-sm gap-1 border"
              :class="SEASON_CHIP[season]"
            >
              <span class="size-1.5 rounded-full" :class="SEASON_DOT[season]"></span>
              {{ SEASON_LABEL[season] }}
            </span>
            <span v-if="value.wroteBy">written by {{ value.wroteBy }}</span>
            <span v-if="value.cameFrom" class="break-words">from {{ value.cameFrom }}</span>
          </div>
          <p class="text-sm text-base-content/60">in {{ almanacLabel }}</p>
        </header>

        <!-- where it is resting -->
        <section class="flex flex-col gap-3">
          <ol class="flex flex-wrap gap-2">
            <li v-for="s in STAGES" :key="s">
              <span
                class="btn btn-sm gap-2 pointer-events-none"
                :class="s === stage ? 'btn-primary' : 'btn-ghost border border-base-300'"
              >
                <span class="size-2 rounded-full" :class="s === stage ? 'bg-primary-content' : STAGE_DOT[s]"></span>
                {{ STAGE_LABEL[s] }}
              </span>
            </li>
          </ol>

          <!-- take it into my own almanac -->
          <div v-if="!isMine" class="flex flex-col gap-1">
            <button
              class="btn btn-primary btn-sm self-start gap-1"
              :disabled="taking || !myAlmanacNodeId"
              @click="takeIt"
            >
              <Gift class="size-4" />
              {{ taking ? 'Taking it…' : 'Take it into my almanac' }}
            </button>
            <p class="text-xs text-base-content/50">
              A copy of your own, with the recipe and who wrote it. This one stays as it is.
            </p>
          </div>
          <p v-else class="text-sm text-base-content/60">
            This one is already in your almanac.
            <a :href="`?entry=${id}`" class="link link-hover text-primary">Open it</a>
          </p>
        </section>

        <!-- imagining -->
        <section class="card bg-base-100 border border-base-300 p-4 flex flex-col gap-3">
          <h2 class="text-lg font-semibold">Imagining</h2>
          <FileImage
            v-if="value.ideaPhoto"
            :resource="id"
            :valid-from="entry!.meta.validFrom"
            :file="value.ideaPhoto"
            :alt="value.ideaPhoto.name"
            class="h-56 w-full object-cover rounded-box"
          />
          <p v-if="value.imagining?.note" class="whitespace-pre-wrap break-words">{{ value.imagining.note }}</p>
        </section>

        <!-- learning -->
        <section class="card bg-base-100 border border-base-300 p-4 flex flex-col gap-3">
          <h2 class="text-lg font-semibold">Learning</h2>
          <p v-if="value.learning?.notes" class="whitespace-pre-wrap break-words">{{ value.learning.notes }}</p>
        </section>

        <!-- preparing -->
        <section class="card bg-base-100 border border-base-300 p-4 flex flex-col gap-4">
          <h2 class="text-lg font-semibold">Preparing</h2>
          <p v-if="value.preparing?.plan" class="whitespace-pre-wrap break-words">{{ value.preparing.plan }}</p>
          <div v-if="(value.preparing?.lists ?? []).length" class="grid grid-cols-1 gap-5 sm:grid-cols-3">
            <div v-for="(list, li) in value.preparing.lists" :key="li" class="flex flex-col gap-1 min-w-0">
              <h3 class="text-xs font-semibold uppercase tracking-wide text-base-content/60 break-words">
                {{ list.title || 'A list' }}
              </h3>
              <ul class="flex flex-col gap-1">
                <li v-for="(item, ii) in list.items" :key="ii" class="flex items-start gap-2 min-w-0">
                  <span class="mt-1 size-2 rounded-full shrink-0" :class="item.done ? 'bg-primary' : 'bg-base-300'"></span>
                  <span class="break-words" :class="{ 'line-through text-base-content/50': item.done }">{{ item.text }}</span>
                </li>
              </ul>
            </div>
          </div>
        </section>

        <!-- remembering -->
        <section class="card bg-base-100 border border-base-300 p-4 flex flex-col gap-3">
          <h2 class="text-lg font-semibold">Remembering</h2>
          <div v-if="(value.rememberPhotos ?? []).length" class="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <FileImage
              v-for="photo in value.rememberPhotos"
              :key="photo.id"
              :resource="id"
              :valid-from="entry!.meta.validFrom"
              :file="photo"
              :alt="photo.name"
              class="h-40 w-full object-cover rounded-box"
            />
          </div>
          <p v-if="value.remembering?.notes" class="whitespace-pre-wrap break-words">{{ value.remembering.notes }}</p>
        </section>

        <!-- reflecting -->
        <section class="card bg-base-100 border border-base-300 p-4 flex flex-col gap-3">
          <h2 class="text-lg font-semibold">Reflecting</h2>
          <p v-if="value.reflecting?.notes" class="whitespace-pre-wrap break-words">{{ value.reflecting.notes }}</p>
        </section>
      </div>
    </template>
  </div>
</template>
