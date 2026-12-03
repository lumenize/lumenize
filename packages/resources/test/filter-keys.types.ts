/**
 * A type test, checked by `npm run type-check` and run by nothing: a filter's keys are the paths a
 * reader holds, `value.<field>` and `meta.<field>`, and any other key in an object literal does
 * not compile. Each refused filter sits beside a twin that compiles and differs only in its key,
 * so the `@ts-expect-error` cannot be satisfied by some other error in the line.
 *
 * Mutation: widen `Filter`'s keys to `string`, and each marker reds the type-check as an unused
 * `@ts-expect-error`.
 */
import type { Filter, QueryDescriptor } from '@lumenize/resources';

declare const nodeId: string;
declare const chat: string;
declare function subscribeQuery(query: QueryDescriptor): void;

const open: Filter = { 'value.stage': 'open' };
// @ts-expect-error — a bare key: a value's field is spelled `value.stage`
const bare: Filter = { stage: 'open' };

const since: Filter = { 'meta.validFrom': { $gt: '2026-12-01T00:00:00.000Z' } };
// @ts-expect-error — a query holds current resources, so `meta.deleted` says nothing
const deleted: Filter = { 'meta.deleted': false };
// @ts-expect-error — nor does `meta.validTo`
const closed: Filter = { 'meta.validTo': '9999-01-01T00:00:00.000Z' };

const writer: Filter = { 'meta.recordedClaims.act.sub': 'agent:lumenize', $or: [{ 'value.stage': 'open' }] };
// @ts-expect-error — a bare key inside a logical operator
const nested: Filter = { $or: [{ stage: 'open' }] };

subscribeQuery({ typeName: 'Message', nodeId, filter: { 'value.chat': chat } });
// @ts-expect-error — an inline filter with a shorthand bare key
subscribeQuery({ typeName: 'Message', nodeId, filter: { chat } });

void [open, bare, since, deleted, closed, writer, nested];
