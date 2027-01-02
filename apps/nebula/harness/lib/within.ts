/**
 * `promise`, or a rejection naming `what` once `ms` pass. A wait that a broken Client would never
 * end then fails its limb, so a mutation that stops an answer reds with a `✗` line and no hang.
 */
export function within<T>(promise: Promise<T>, what: string, ms = 30_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} did not settle (after ${ms} ms)`)), ms); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}
