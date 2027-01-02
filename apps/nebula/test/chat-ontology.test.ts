/**
 * The Galaxy's own ontology, Studio's chat types — compile-level unit checks.
 *
 * The embed-guard *mechanism* (loud error for an object in a relationship field)
 * is owned + covered by `@lumenize/ts-runtime-parser-validator`
 * (`relationship-write-shape.test.ts`). Here we pin the things specific to THIS
 * ontology that don't need a composed Galaxy DO:
 *   1. `TurnSummary.message` is authored as a real to-one relationship to the
 *      platform's `_ChatMessage` (so the write-shape rewrite + ADR-006 embed-guard apply);
 *   2. `TurnSummary.build` EMBEDS as a value object — never rewritten to a by-id ref;
 *   3. it declares no type of its own for a post or a round, since those are the
 *      platform's, and none that names who wrote it.
 *
 * (The former hand-bumped `SESSION_MESSAGE_BUNDLE_ID` is DELETED: the loader
 * bundle id now derives from the INSTALLED version label — `{u}.{g}/chat/{label}`,
 * structurally disjoint from the one-slash app form — so staleness is solved by
 * derivation, not discipline; galaxy-resource-surface.test.ts covers the mount.)
 */
import { describe, it, expect } from 'vitest';
import { CHAT_MESSAGE_TYPES, CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula';
// The compile fn left the barrel with the Worker's compilers — imported from the leaf
// (a test lane may compile; the deployed Worker never does).
import { compileOntologyVersion } from '../src/ontology-compile';
import { PLATFORM_TYPES_DTS } from '../src/platform-types';
import { ontologyVersionOf } from '@lumenize/resources/ontology-version';
import { chatVersionFiles } from '../src/chat-constants';
import { chatOntologySeedRow } from '../src/chat-ontology';

// The chat version is generated with the seed row, over everything the row holds. Pure functions
// of their inputs, so these need no running system.
describe('the chat ontology\'s version', () => {
  const bundle = 'export const validators = {};';
  const versionOf = (platform: string, types: string, validator: string) => ontologyVersionOf(chatVersionFiles(platform, types, validator));

  // Mutation: regenerate the seed row and leave `src/chat-version.ts` as it was → the committed
  // version is not the tree id of the committed row's inputs.
  it('is the tree id over the platform\'s declarations, the chat types and the committed row\'s validator bundle', async () => {
    const seed = chatOntologySeedRow();
    expect(seed.version).toBe(CHAT_MESSAGE_ONTOLOGY_VERSION);
    expect(seed.files).toEqual({ 'types.d.ts': CHAT_MESSAGE_TYPES, '_platform.d.ts': PLATFORM_TYPES_DTS });
    expect(seed.indexBundle).toBeUndefined();
    expect(CHAT_MESSAGE_ONTOLOGY_VERSION).toBe(await versionOf(PLATFORM_TYPES_DTS, CHAT_MESSAGE_TYPES, seed.validatorBundle));
  });

  // Mutation: leave the bundle out of `chatVersionFiles` → a new bundle from the same
  // declarations keeps the old version, under which a warm Worker Loader serves the old bundle.
  it('differs for inputs that differ only in the validator bundle, or only in a declaration', async () => {
    const base = await versionOf(PLATFORM_TYPES_DTS, CHAT_MESSAGE_TYPES, bundle);
    expect(await versionOf(PLATFORM_TYPES_DTS, CHAT_MESSAGE_TYPES, `${bundle}\n`)).not.toBe(base);
    expect(await versionOf(`${PLATFORM_TYPES_DTS}\n`, CHAT_MESSAGE_TYPES, bundle)).not.toBe(base);
    expect(await versionOf(PLATFORM_TYPES_DTS, `${CHAT_MESSAGE_TYPES}\n`, bundle)).not.toBe(base);
  });
});

describe('the Galaxy\'s own chat types', () => {
  const row = compileOntologyVersion({
    version: CHAT_MESSAGE_ONTOLOGY_VERSION,
    types: CHAT_MESSAGE_TYPES,
  }, PLATFORM_TYPES_DTS);

  // Mutation: author `message` as a bare `string` → no relationship here, and the embed-guard
  // that `generateParseModule` builds from this map is silently gone.
  it('authors TurnSummary.message as a to-one relationship to the reply', () => {
    expect(row.relationships.TurnSummary?.message).toMatchObject({ target: '_ChatMessage', cardinality: 'one' });
  });

  // Mutation: author `build` as a named interface → the compiler takes it for an ontology type,
  // a relationship entry appears, and the write shape carries an id with nothing to name.
  it('embeds a turn\'s build check as a value', () => {
    expect(row.relationships.TurnSummary?.build).toBeUndefined();
    expect(CHAT_MESSAGE_TYPES).toContain('build?: {');
  });

  // Mutation: declare a type for posts here → the platform's post type has a second home.
  it('declares a chat, a served build and a turn\'s summary, and no type for a post or a round', () => {
    const declared = [...CHAT_MESSAGE_TYPES.matchAll(/^\s*(?:export )?interface (\w+)/gm)].map(([, name]) => name);
    expect(declared.sort()).toEqual(['Chat', 'ServedBuild', 'TurnSummary']);
  });

  // Mutation: give one of them an `author` → a page could show a name nobody checked, where who
  // wrote a post comes from the claims stored with it.
  it('names nowhere who wrote a thing', () => {
    expect(CHAT_MESSAGE_TYPES).not.toMatch(/\b(role|author)\??:/);
  });
});
