/**
 * A type test, checked by `npm run type-check` and run by nothing: a filter's keys are the paths a
 * reader holds, `value.<field>`, `meta.<field>` and `resourceId`, and any other key in an object
 * literal does not compile. Each refused filter sits beside a twin that compiles and differs only in its key,
 * so the `@ts-expect-error` cannot be satisfied by some other error in the line.
 *
 * Mutation: widen `Filter`'s keys to `string`, and each marker reds the type-check as an unused
 * `@ts-expect-error`.
 */
import type { Filter, QueryDescriptor } from '@lumenize/resources';

declare const nodeId: string;
declare const chat: string;
declare function subscribeCurrent(query: QueryDescriptor): void;

const open: Filter = { 'value.stage': 'open' };
// @ts-expect-error — a bare key: a value's field is spelled `value.stage`
const bare: Filter = { stage: 'open' };

const since: Filter = { 'meta.validFrom': { $gt: '2026-12-01T00:00:00.000Z' } };
// Every column of a row is a path, so `querySnapshots` can ask for a version an update closed.
const closed: Filter = { 'meta.latest': false, 'meta.deleted': false, 'meta.validTo': { $lt: '2026-12-01T00:00:00.000Z' } };
const one: Filter = { resourceId: 'deal-1' };
// @ts-expect-error — a snapshot's meta holds no `closedAt`
const unknown: Filter = { 'meta.closedAt': '2026-12-01T00:00:00.000Z' };

const writer: Filter = { 'meta.recordedClaims.act.sub': 'agent:lumenize', $or: [{ 'value.stage': 'open' }] };
// @ts-expect-error — a bare key inside a logical operator
const nested: Filter = { $or: [{ stage: 'open' }] };

subscribeCurrent({ typeName: 'Message', nodeId, filter: { 'value.chat': chat } });
// @ts-expect-error — an inline filter with a shorthand bare key
subscribeCurrent({ typeName: 'Message', nodeId, filter: { chat } });

void [open, bare, since, closed, one, unknown, writer, nested];
