/**
 * The check on the arguments a model sends with a tool call, for the agent of any mesh node. They
 * are untrusted, so nothing runs until this answers that they fit.
 */
import type { ParserValidator } from '@lumenize/ts-runtime-parser-validator/runtime';

/** The keys of `args` that `properties`, a tool's declared ones, does not hold. Sorted. */
export function unknownKeys(properties: object, args: unknown): string[] {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return [];
  return Object.keys(args).filter((key) => !Object.hasOwn(properties, key)).sort();
}

/**
 * What is wrong with a call's arguments, as the model reads it, or `undefined` when they fit.
 * `argsType` names the TypeScript type they are checked against, in the module `validator` runs.
 * That check ignores a key the type does not have, so such a key is refused here by name: one from
 * an older form of the tool would otherwise be dropped with nobody told.
 */
export async function toolArgsError(
  validator: ParserValidator, tool: { name: string; argsType: string; properties: object }, args: unknown,
): Promise<string | undefined> {
  const res = await validator.parse(args, tool.argsType);
  if (!res.valid) return `invalid ${tool.name} args — ${res.errors.map((e) => `${e.path}: expected ${e.expected}`).join('; ')}`;
  const unknown = unknownKeys(tool.properties, args);
  if (unknown.length === 0) return undefined;
  return `unknown key${unknown.length > 1 ? 's' : ''} on ${tool.name} args: ${unknown.map((k) => `'${k}'`).join(', ')}`;
}
