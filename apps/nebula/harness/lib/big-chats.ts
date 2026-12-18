/**
 * A big Chat, for a scenario whose batch has to take more than one page. Its title fills three
 * eighths of `SYNC_PAGE_BYTES`, so two big Chats fit one page and a batch that brings three takes two.
 */
import assert from 'node:assert/strict';
import { SYNC_PAGE_BYTES } from '@lumenize/resources/client';

/** A big Chat's title, in characters. */
export const BIG = Math.floor((SYNC_PAGE_BYTES * 3) / 8);
assert.ok(2 * BIG < SYNC_PAGE_BYTES && 3 * BIG > SYNC_PAGE_BYTES, 'fixture guard: two big Chats must fit a page, and three must not');
assert.ok(BIG < 1_900_000, 'fixture guard: a big Chat must stay under a Durable Object\'s 2 MB row');

/** A title of `BIG` characters after its label, so a failure prints the label alone. */
export const bigTitle = (label: string): string => `${label}:${'x'.repeat(BIG)}`;
