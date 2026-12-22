import type { Archetype, Season } from './ontology';

/** A picture held in a field of a resource, as the platform's `_File` value is shaped. */
export interface Photo {
  id: string;
  name: string;
  type: string;
  size: number;
  display?: { id: string; type: string; size: number };
}

/** The shape of one plan, as `Recipe.plans` holds it. */
export interface Plan {
  /** The plan's own id, so a copy can point back at the plan it came from. */
  id?: string;
  occasion?: string;
  occasionDate?: Date;
  recipeText?: string;
  shopping?: { text: string; done?: boolean }[];
  guests?: string[];
  notes?: string;
  /** How that occasion went, and what I would do differently that time. */
  remembering?: string;
  /** Photos of that occasion. */
  photos?: Photo[];
  copiedFrom?: { occasion?: string; occasionDate?: Date; planId?: string };
}

/** What the new-recipe form hands back. */
export interface NewRecipe {
  name: string;
  season: Season;
  archetype: Archetype;
  supporting: Archetype[];
  author?: string;
  source?: string;
  dream?: string;
}
