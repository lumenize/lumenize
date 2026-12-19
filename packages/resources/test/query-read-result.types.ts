/**
 * A type test, checked by `npm run type-check` and run by nothing: neither a one-time read's result
 * nor a subscription's handle holds anything that means "you may not read this" beside its data,
 * since such a read rejects and such a subscription rejects or ends with the Error (ADR-026). A page
 * reading `deniedNodes` off either does not compile; a handle's `error` is the Error it ended with.
 *
 * Mutation: put `deniedNodes?: string[]` back on `QueryReadResult` or `QuerySubscription`, and its
 * marker reds the type-check as an unused `@ts-expect-error`.
 */
import type { QueryReadResult, QuerySubscription } from '@lumenize/resources';

declare const read: QueryReadResult;
declare const live: QuerySubscription;

const snapshots = read.snapshots;
const ended: Error | undefined = live.readError;
// @ts-expect-error — a one-time read that cannot be made rejects; it carries no denial
const deniedOnce = read.deniedNodes;
// @ts-expect-error — a subscription that cannot be made rejects, and one that loses `read` ends
const deniedLive = live.deniedNodes;

void [snapshots, ended, deniedOnce, deniedLive];
