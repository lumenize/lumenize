// One small picture for each step of the cycle, used instead of numbers.
import type { Component } from 'vue';
import Sparkles from '~icons/lucide/sparkles';
import BookOpenText from '~icons/lucide/book-open-text';
import CookingPot from '~icons/lucide/cooking-pot';
import Heart from '~icons/lucide/heart';
import Moon from '~icons/lucide/moon';
import type { Stage } from './almanac';

export const STAGE_ICONS: Record<Stage, Component> = {
  imagining: Sparkles,
  learning: BookOpenText,
  preparing: CookingPot,
  remembering: Heart,
  reflecting: Moon,
};
