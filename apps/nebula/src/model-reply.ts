/**
 * A reply of the model's, and the round it is stored as, for the turns of any agent: how a reply is
 * read, what a round holds, and how a stored call goes back to the model.
 */
import type { RecordedClaims } from '@lumenize/mesh/auth';
import type { MessageSnapshot } from './chat-constants';
import { modelText } from './tool-output';

/** A picture as a turn keeps it, with its prompt and on its rounds, never its bytes: `fileId` names a
 *  file under the Galaxy's own prefix in R2, and `oid` a blob in the Workspace's git store, which
 *  holds a reference's picture as it was when it was read. `bytes` is its size, which counts
 *  toward what one turn is shown. */
export type StoredImagePart = { type: 'image'; mediaType: string; bytes: number } & ({ fileId: string } | { oid: string });

/** A picture as a model call sends it, its bytes in base64, read in just before the call. */
export interface SentImagePart { type: 'image'; mediaType: string; data: string }

/** The text of a user message that carries a picture. */
export interface TextPart { type: 'text'; text: string }

/** One part of a user message that carries a picture: text, or the picture. */
export type ContentPart = TextPart | StoredImagePart | SentImagePart;

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  /** Parts only on a user message, which is where a picture rides; text on every other. */
  content: string | ContentPart[];
  /** What the model thought before an assistant message, under the name its provider returned it. */
  reasoning_content?: string;
  /** OpenAI tool_calls echoed on an assistant turn (opaque — for protocol continuity). */
  tool_calls?: unknown;
  /** Correlates a `role: 'tool'` result to its call. */
  tool_call_id?: string;
}

/** A message as a model call sends it: every picture's bytes read in, so neither lane meets an id. */
export type SentMessage = Omit<ChatMessage, 'content'> & { content: string | (TextPart | SentImagePart)[] };

/** A message's text, its text parts joined where it has parts. */
export function contentText(content: ChatMessage['content']): string {
  return typeof content === 'string' ? content : content.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n');
}

export interface ParsedToolCall {
  id: string;
  name: string;
  /** Raw JSON arguments string from the model. */
  rawArgs: string;
  /** Parsed args, or `undefined` when `rawArgs` was not valid JSON (m2a). */
  args?: unknown;
  argsParseError?: string;
}

export interface ParsedModelTurn {
  toolCalls: ParsedToolCall[];
  /** The raw OpenAI tool_calls array (echoed back on the assistant message). */
  rawToolCalls: unknown;
  /** Assistant text content (chain-of-thought stripped into `reasoning`). */
  text: string;
  reasoning: string;
}

export interface ModelParams {
  temperature: number;
  max_tokens: number;
}

/**
 * What a call that writes the next step of a turn is sent. 32768, raised from 8192 on 2026-11-20:
 * reasoning counts against the budget, and GLM-5.3 spent all 8192 thinking before the round that
 * writes `App.vue`, which then ended `length` with no tool call. 8192 had been raised from 4096 on
 * 2026-11-16, when a 15 KB `App.vue` (about 4,000 tokens) was cut off mid-string. It is a cap, so a
 * round pays only for what it uses. The model since 2026-12-14 used about 20,000 in its largest
 * round, so the cap stays.
 */
export const STEP_PARAMS: ModelParams = { temperature: 0.7, max_tokens: 32768 };

/**
 * Extract tool_calls + text from a raw `env.AI.run` response, defensively (m2):
 * handles the OpenAI shape (`choices[0].message.tool_calls`), the `{ response }`
 * shape (no tool_calls → empty), and malformed per-call `arguments` JSON (the
 * call survives with `args: undefined` so the turn reports it rather than crashing).
 */
export function parseModelTurn(raw: unknown): ParsedModelTurn {
  const out = (raw ?? {}) as any;
  const msg = out?.choices?.[0]?.message ?? {};
  const text: string =
    typeof msg.content === 'string'
      ? msg.content
      : typeof out?.response === 'string'
        ? out.response
        : typeof out === 'string'
          ? out
          : '';
  const reasoning: string = typeof msg.reasoning_content === 'string' ? msg.reasoning_content : '';
  const rawToolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
  const toolCalls: ParsedToolCall[] = rawToolCalls.map((tc: any, i: number) => parseToolCall(tc, i));
  return { toolCalls, rawToolCalls, text, reasoning };
}

/** One stored call parsed as {@link parseModelTurn} parses a fresh one. */
export function parseToolCall(tc: any, i: number): ParsedToolCall {
  const fn = tc?.function ?? tc ?? {};
  const name = String(fn?.name ?? tc?.name ?? '');
  const rawArgs = typeof fn?.arguments === 'string'
    ? fn.arguments
    : fn?.arguments !== undefined
      ? JSON.stringify(fn.arguments)
      : '{}';
  let args: unknown;
  let argsParseError: string | undefined;
  try {
    args = JSON.parse(rawArgs);
  } catch (e) {
    argsParseError = e instanceof Error ? e.message : String(e);
  }
  return { id: String(tc?.id ?? `call_${i}`), name, rawArgs, args, argsParseError };
}

/** One tool call as a round stores it: the provider's call whole, and once it is over, what it came
 *  to. `messageSnapshot` and `claims` stay absent on a call refused before its tool ran, on one that a
 *  restart cut off, and on each in a turn where the agent speaks first, which is for nobody's post. */
export interface StoredCall {
  /** The call as the provider returned it, `{ id, type, function: { name, arguments } }`, with
   *  the argument text as the model wrote it. The arguments are stored here once and parsed when read. */
  raw: unknown;
  /** The person's post the call acted for, by its whole key. */
  messageSnapshot?: MessageSnapshot;
  /** The claims the call ran under, whole, as a snapshot's `meta.recordedClaims` holds them (ADR-016).
   *  Every subscriber of the chat reads them. */
  claims?: RecordedClaims;
  result?: unknown;
  error?: string;
}

/** One round of a turn as it is stored: what the model returned, and what each call came to. */
export interface StoredRound {
  /** 1 for the turn's first model call, one more for each after it. */
  index: number;
  text: string;
  reasoning?: string;
  calls: StoredCall[];
  /** Each post the model was first shown just before it. */
  posts?: MessageSnapshot[];
}

/** The round a reply is stored as, before any of its calls has run. */
export function roundOf(index: number, turn: ParsedModelTurn): StoredRound {
  return {
    index, text: turn.text,
    ...(turn.reasoning.trim().length > 0 ? { reasoning: turn.reasoning } : {}),
    calls: (turn.rawToolCalls as unknown[]).map((raw) => ({ raw })),
  };
}

/** What the model reads for a call that a restart cut off. */
export const CUT_OFF = 'The app restarted while this ran, so it may have taken effect or not. Read what it would have changed before you send it again.';

/** Whether a call's outcome is on record. */
export const ran = (call: StoredCall): boolean => call.result !== undefined || call.error !== undefined;

/**
 * A stored call as the model is sent it again. One whose arguments did not parse goes back with `{}`
 * in their place: the provider parses every tool call in the history it is sent, and refuses the
 * whole next request with a 400 over one it cannot. The tool message that answers the call still
 * quotes what the model wrote.
 */
export function sentBack(raw: unknown, parsed: ParsedToolCall): unknown {
  if (parsed.args !== undefined) return raw;
  const call = raw as { function?: object } | undefined;
  return { ...call, function: { ...call?.function, arguments: '{}' } };
}

/** What the tool call `id` came to, as the model is sent it. */
export function toolResultMessage(id: string, payload: unknown): ChatMessage {
  return { role: 'tool', tool_call_id: id, content: modelText(payload) };
}
