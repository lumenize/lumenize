/**
 * The platform Chat/Message ontology — compile-level unit checks.
 *
 * The embed-guard *mechanism* (loud error for an object in a relationship field)
 * is owned + covered by `@lumenize/ts-runtime-parser-validator`
 * (`relationship-write-shape.test.ts`). Here we pin the things specific to THIS
 * ontology that don't need a composed Galaxy DO:
 *   1. `Message.chat` and `Message.replyTo` are authored as real to-one
 *      relationships (so the write-shape rewrite + ADR-006 embed-guard apply);
 *   2. `codegen` EMBEDS as a value object — never rewritten to a by-id ref (the
 *      inline-literal vehicle the collapse task's build-check demanded confirming);
 *   3. the deleted identity fields stay deleted — the type declares no `role` and
 *      no `author`, so display can only derive from the stamped `recordedClaims`.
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

describe('platform Chat/Message ontology', () => {
  const row = compileOntologyVersion({
    version: CHAT_MESSAGE_ONTOLOGY_VERSION,
    types: CHAT_MESSAGE_TYPES,
  }, PLATFORM_TYPES_DTS);

  it('authors Message.chat as a to-one relationship to Chat (write-shape + ADR-006 embed-guard apply)', () => {
    // The relationships map is what threads into generateParseModule → the loud
    // embed-guard. If `chat` were authored as a bare `string` (not `Chat`),
    // there'd be no relationship here and the embed-guard would silently vanish.
    expect(row.relationships.Message?.chat).toMatchObject({
      target: 'Chat',
      cardinality: 'one',
    });
  });

  it('authors Message.replyTo as an optional to-one self-relationship (the corpus prompt→reply link)', () => {
    expect(row.relationships.Message?.replyTo).toMatchObject({
      target: 'Message',
      cardinality: 'one',
      optional: true,
    });
  });

  it('codegen EMBEDS as a value object — no relationship entry, and the write shape keeps the literal', () => {
    // Capable-of-failing: if `codegen` were authored as a named interface, the compiler
    // would treat it as an ontology type — a relationship entry would appear here and the
    // write shape would carry `codegen?: string`, flattening the corpus to a ref with
    // nothing to reference.
    expect(row.relationships.Message?.codegen).toBeUndefined();
    const md = CHAT_MESSAGE_TYPES;
    expect(md).toContain('codegen?: {');
    expect(md).toContain('appliedPaths: string[]');
  });

  it('declares NO role and NO author — display derives only from the stamped recordedClaims', () => {
    // The discriminator: the OLD type carried `role: string` and `author?: string`; the
    // bare words appear nowhere in the new source (`; role:` / `author?:` shapes).
    expect(CHAT_MESSAGE_TYPES).not.toMatch(/\brole\??:/);
    expect(CHAT_MESSAGE_TYPES).not.toMatch(/\bauthor\??:/);
  });
});
