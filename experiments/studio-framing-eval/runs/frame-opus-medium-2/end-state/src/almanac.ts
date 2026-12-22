import { computed } from 'vue';
import { client, store } from './nebula';
import { seasonOf } from './season';

/** What every view of one almanac reads: its settings, its recipes, and who may write. */
export function useAlmanac(nodeId: () => string) {
  const almanacs = computed(() => store.queryCurrent({ typeName: 'Almanac', nodeId: nodeId() }));
  const recipes = computed(() => store.queryCurrent({ typeName: 'Recipe', nodeId: nodeId() }));
  const almanacId = computed(() => almanacs.value.ids?.[0]);
  const almanac = computed(() => (almanacId.value ? store.resources.Almanac[almanacId.value]?.value : undefined));
  const hemisphere = computed(() => almanac.value?.hemisphere ?? 'northern');
  const nowSeason = computed(() => seasonOf(new Date(), hemisphere.value));
  const canWrite = computed(() => {
    const p = client.resources.permissionAt(nodeId());
    return p === 'write' || p === 'admin';
  });

  /** The newest entry of each row of years: one that no later entry points back to. */
  const latest = computed(() => {
    const ids = recipes.value.ids ?? [];
    const pointedTo = new Set(ids.map((id) => store.resources.Recipe[id]?.value?.previousYear).filter(Boolean));
    return ids.filter((id) => !pointedTo.has(id) && store.resources.Recipe[id]?.value);
  });
  /** Entries from earlier years: ones a later entry points back to. */
  const pastYears = computed(() => {
    const ids = recipes.value.ids ?? [];
    const latestSet = new Set(latest.value);
    return ids.filter((id) => !latestSet.has(id) && store.resources.Recipe[id]?.value);
  });

  function yearsInRow(id: string): number {
    let n = 0;
    let cur: string | undefined = id;
    const seen = new Set<string>();
    while (cur && !seen.has(cur) && store.resources.Recipe[cur]?.value) {
      seen.add(cur);
      n++;
      cur = store.resources.Recipe[cur]?.value?.previousYear;
    }
    return n;
  }

  return { almanacs, recipes, almanacId, almanac, hemisphere, nowSeason, canWrite, latest, pastYears, yearsInRow };
}

export const byTitle = (a: string, b: string) =>
  (store.resources.Recipe[a]?.value?.title ?? '').localeCompare(store.resources.Recipe[b]?.value?.title ?? '');
