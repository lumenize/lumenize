/**
 * A type test, checked by `npm run type-check` and run by nothing: a one-time read's result holds
 * the snapshots and nothing that means "you may not read this", since such a read rejects
 * (ADR-026). A page reading `deniedNodes` off it does not compile; a subscription's handle keeps it.
 *
 * Mutation: put `deniedNodes?: string[]` back on `QueryReadResult`, and the marker reds the
 * type-check as an unused `@ts-expect-error`.
 */
import type { QueryReadResult, QuerySubscription } from '@lumenize/resources';

declare const read: QueryReadResult;
declare const live: QuerySubscription;

const snapshots = read.snapshots;
const deniedLive = live.deniedNodes;
// @ts-expect-error — a one-time read that cannot be made rejects; it carries no denial
const deniedOnce = read.deniedNodes;

void [snapshots, deniedLive, deniedOnce];
