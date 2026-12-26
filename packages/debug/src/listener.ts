/**
 * A listener that hears every log entry a logger outputs, beside the console.
 *
 * It is the opposite of the test sink in both respects. An entry reaches it only when the `DEBUG`
 * filter lets it through, as an error-level entry always does, and the console output stays. A page
 * uses it to keep its recent entries where something other than the console can read them.
 *
 * One slot for each isolate or page, as the sink has. While a test sink is installed the listener
 * hears nothing, since the sink replaces the output the listener is added to.
 */
import type { DebugLogOutput } from './types';

/** Receives each entry a logger outputs. */
export type DebugListener = (entry: DebugLogOutput) => void;

let currentListener: DebugListener | null = null;

/** Install the listener, or remove it with `null`. A throw from the listener is swallowed, so
 *  logging never fails the code that logs. */
export function setDebugListener(fn: DebugListener | null): void {
  currentListener = fn;
}

/** @internal The logger's read of the slot. */
export function notifyDebugListener(entry: DebugLogOutput): void {
  if (!currentListener) return;
  try {
    currentListener(entry);
  } catch {
    // A listener's failure is not the logging code's.
  }
}
