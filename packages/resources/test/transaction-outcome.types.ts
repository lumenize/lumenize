/**
 * A type test, checked by `npm run type-check` and run by nothing: what `transaction` resolves with
 * has exactly one kind, `committed`, since every other end rejects (ADR-026). A page that switches
 * on another kind does not compile, so the old `outcome.kind === 'rejected'` branch cannot survive
 * in an app's code. Each refused line sits beside a twin that compiles.
 *
 * Mutation: add a second kind to `TransactionOutcome`, and `onlyCommitted` fails to compile, and
 * the marker below it reds the type-check as an unused `@ts-expect-error`.
 */
import type { TransactionOutcome } from '@lumenize/resources';

type Exactly<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

const onlyCommitted: Exactly<TransactionOutcome['kind'], 'committed'> = true;

declare const outcome: TransactionOutcome;
const committed = outcome.kind === 'committed';
// @ts-expect-error — a refusal rejects; no resolved kind says so
const refused = outcome.kind === 'rejected';

void [onlyCommitted, committed, refused];
