import { roundName, type Move } from './seasons';

/**
 * One time round already put to rest: the notes it held, its little lists, and
 * the dates it moved. The cycle is a circle, so a round that is done is kept
 * rather than overwritten.
 */
export interface PastRound {
  imagining?: string;
  learning?: string;
  remembering?: string;
  reflecting?: string;
  recipe?: string;
  growing?: string;
  plan?: string;
  keeping?: string;
  lists: { title: string; items: string[] }[];
  moves: Move[];
}

/** A round as the notebook shows it: its name, the dates it moved, and whether it is the one going on now. */
export interface Round {
  name: string;
  moves: Move[];
  current: boolean;
}

/**
 * Every time round the entry has had, oldest first: the ones put to rest, then
 * the one going on now — everything in `history` since its last imagining.
 */
export function allRounds(history: Move[] | undefined, past: PastRound[] | undefined): Round[] {
  const out: Round[] = (past ?? []).map((r, i) => ({
    name: roundName(i + 1),
    moves: r.moves ?? [],
    current: false,
  }));

  const groups: Move[][] = [];
  let current: Move[] = [];
  for (const move of history ?? []) {
    if (move.stage === 'imagining' && current.length > 0) {
      groups.push(current);
      current = [];
    }
    current.push(move);
  }
  if (current.length > 0) groups.push(current);

  groups.forEach((moves, i) =>
    out.push({ name: roundName(out.length + 1), moves, current: i === groups.length - 1 }),
  );
  return out;
}

/**
 * Begin another round of the same entry. This round's notes and its little lists
 * are copied in to change, and this round itself is put to rest in `rounds`, so
 * last year's plan stays there to look back on.
 */
export function withNewRound<T extends Record<string, any>>(value: T, planField: string): T {
  const lists = ((value.preparing?.lists ?? []) as { title: string; items: string[] }[]).map((l) => ({
    title: l.title,
    items: [...l.items],
  }));

  const past: Record<string, any> = { lists, moves: value.history ?? [] };
  for (const field of ['imagining', 'learning', 'remembering', 'reflecting', planField]) {
    const text = value[field];
    if (typeof text === 'string' && text.trim() !== '') past[field] = text;
  }

  return {
    ...value,
    stage: 'imagining',
    preparing: { lists: lists.map((l) => ({ title: l.title, items: [...l.items] })) },
    history: [{ stage: 'imagining', at: new Date() }],
    rounds: { past: [...(value.rounds?.past ?? []), past] },
  } as T;
}
