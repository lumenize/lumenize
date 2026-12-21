// The cycle every entry moves through, with the gentle words the app uses for each stage.
export type Stage = 'imagining' | 'learning' | 'preparing' | 'remembering' | 'reflecting';

export const STAGES: Stage[] = ['imagining', 'learning', 'preparing', 'remembering', 'reflecting'];

export const STAGE_INFO: Record<Stage, { label: string; blurb: string; prompt: string; moveTo: string }> = {
  imagining: {
    label: 'Imagining',
    blurb: 'Dishes you are dreaming of.',
    prompt: 'What draws you to this dish? Who would you make it for?',
    moveTo: 'Start learning about it',
  },
  learning: {
    label: 'Learning',
    blurb: 'Finding out how they are made.',
    prompt: 'What are you discovering — a technique, a tip, a story behind it?',
    moveTo: 'Start preparing',
  },
  preparing: {
    label: 'Preparing',
    blurb: 'Gathering what you need.',
    prompt: 'What will you gather? Anything to set aside the night before?',
    moveTo: 'Remember how it went',
  },
  remembering: {
    label: 'Remembering',
    blurb: 'How it turned out, and who was at the table.',
    prompt: 'How did it turn out? Who was at the table, and what did they say?',
    moveTo: 'Reflect on it',
  },
  reflecting: {
    label: 'Reflecting',
    blurb: 'What you would keep or change.',
    prompt: 'What would you keep, and what would you change next time round?',
    moveTo: 'Begin again — imagine it anew',
  },
};

export function nextStage(stage: Stage): Stage {
  return STAGES[(STAGES.indexOf(stage) + 1) % STAGES.length];
}

/** A date as a person would write it in a notebook, or null for anything unusable. */
export function niceDate(value: unknown): string | null {
  const d = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}
