/**
 * What a call was refused with, for a limb that expects a refusal. It fails when the call resolves
 * instead, naming `what`, so a limb never reads a field of a refusal that did not come.
 */
import assert from 'node:assert/strict';

export async function rejectionOf<E extends Error = Error>(call: Promise<unknown>, what: string): Promise<E> {
  let answer: unknown;
  try { answer = await call; } catch (error) { return error as E; }
  return assert.fail(`${what} should have been refused, and answered ${JSON.stringify(answer)}`);
}
