<script setup lang="ts">
import { computed, ref } from 'vue';
import { client } from '../nebula';
import { ALMANAC_NODE_ID } from '../ontology';
import { SEASONS, SEASON_LABEL, SEASON_STYLE, type Season } from '../seasons';
import { KIND_WORDS, KINDS, type Kind } from '../kinds';
import { FEELINGS, FEELING_LABEL, type Feeling } from '../feelings';
import type { Template } from '../inspiration';

const props = defineProps<{ season: Season; kind: Kind; template?: Template }>();
const emit = defineEmits<{ close: []; created: [ref: { kind: Kind; id: string }] }>();

const kind = ref<Kind>(props.template?.kind ?? props.kind);
const words = computed(() => KIND_WORDS[kind.value]);

const title = ref(props.template?.title ?? '');
const season = ref<Season>(props.template?.season ?? props.season);
const imagining = ref(props.template?.imagining ?? '');
const feeling = ref<Feeling | undefined>(props.template?.feeling);
const supporting = ref<Feeling[]>(props.template?.supporting ?? []);
const error = ref<string>();
const saving = ref(false);

/** Taking a starting point: one main feeling, and up to two supporting ones. */
function pickMain(f: Feeling) {
  if (feeling.value === f) {
    feeling.value = undefined;
    return;
  }
  feeling.value = f;
  supporting.value = supporting.value.filter((s) => s !== f);
}

function toggleSupport(f: Feeling) {
  if (feeling.value === f) return;
  if (supporting.value.includes(f)) {
    supporting.value = supporting.value.filter((s) => s !== f);
    return;
  }
  if (supporting.value.length >= 2) return;
  supporting.value = [...supporting.value, f];
}

async function save() {
  const name = title.value.trim();
  if (!name) {
    error.value = 'Give it a name first — you can change it later.';
    return;
  }
  saving.value = true;
  error.value = undefined;
  const id = crypto.randomUUID();
  const t = props.template;
  const planField = KIND_WORDS[kind.value].planField;
  try {
    await client.resources.transaction({
      [id]: {
        op: 'create',
        typeName: kind.value,
        nodeId: ALMANAC_NODE_ID,
        value: {
          title: name,
          season: season.value,
          stage: 'imagining',
          imagining: imagining.value.trim() || undefined,
          learning: t?.learning,
          [planField]: t?.plan,
          preparing: t?.lists ? { lists: t.lists.map((l) => ({ title: l.title, items: [...l.items] })) } : undefined,
          history: [{ stage: 'imagining', at: new Date() }],
          writtenBy: client.claims.profileId,
          feeling: feeling.value,
          supporting: supporting.value.length > 0 ? supporting.value : undefined,
          fromTemplate: t?.slug,
        },
      },
    });
    emit('created', { kind: kind.value, id });
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <form class="flex flex-col gap-5" @submit.prevent="save">
    <p v-if="template" class="rounded-box border border-base-300 bg-base-200/50 p-3 text-sm text-base-content/70">
      Begins from “{{ template.title }}”. It is yours now — change anything you like.
    </p>

    <div class="flex flex-col gap-2">
      <span class="text-sm text-base-content/60">What kind of thing is it?</span>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="k in KINDS"
          :key="k"
          type="button"
          class="btn btn-sm"
          :class="kind === k ? 'btn-neutral' : 'btn-ghost'"
          @click="kind = k"
        >
          {{ KIND_WORDS[k].One }}
        </button>
      </div>
    </div>

    <div class="flex flex-col gap-2">
      <label class="text-sm text-base-content/60" for="new-title">What is it?</label>
      <input
        id="new-title"
        v-model="title"
        class="input input-bordered w-full"
        :placeholder="words.namePlaceholder"
        autocomplete="off"
      />
    </div>

    <div class="flex flex-col gap-2">
      <span class="text-sm text-base-content/60">Which season does it belong to?</span>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="s in SEASONS"
          :key="s"
          type="button"
          class="btn btn-sm"
          :class="season === s ? SEASON_STYLE[s].chip : 'btn-ghost'"
          @click="season = s"
        >
          {{ SEASON_LABEL[s] }}
        </button>
      </div>
    </div>

    <div class="flex flex-col gap-2">
      <span class="text-sm text-base-content/60">How it feels <span class="opacity-60">(one main, if you like)</span></span>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="f in FEELINGS"
          :key="f"
          type="button"
          class="btn btn-xs"
          :class="feeling === f ? 'btn-neutral' : 'btn-ghost'"
          @click="pickMain(f)"
        >
          {{ FEELING_LABEL[f] }}
        </button>
      </div>
      <div v-if="feeling" class="flex flex-wrap gap-2">
        <button
          v-for="f in FEELINGS"
          :key="f"
          type="button"
          class="btn btn-xs"
          :class="supporting.includes(f) ? 'btn-outline border-base-content/40' : 'btn-ghost'"
          :disabled="f === feeling || (!supporting.includes(f) && supporting.length >= 2)"
          @click="toggleSupport(f)"
        >
          {{ FEELING_LABEL[f] }}
        </button>
      </div>
    </div>

    <div class="flex flex-col gap-2">
      <label class="text-sm text-base-content/60" for="new-imagining">A few words, if you have them</label>
      <textarea
        id="new-imagining"
        v-model="imagining"
        class="textarea textarea-bordered w-full"
        rows="3"
        :placeholder="words.imaginingPlaceholder"
      ></textarea>
    </div>

    <p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>

    <div class="flex flex-wrap gap-2 justify-end">
      <button type="button" class="btn btn-ghost" @click="emit('close')">Not now</button>
      <button type="submit" class="btn btn-primary" :disabled="saving">
        {{ saving ? 'Keeping it…' : 'Keep it' }}
      </button>
    </div>
  </form>
</template>
