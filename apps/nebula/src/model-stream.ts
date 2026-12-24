/**
 * Streamed model completions — the SSE chunks reassembled into the whole-response shape the
 * codegen loop already parses, with the text deltas handed out live along the way.
 *
 * Why reassemble rather than teach the loop to stream: the loop needs the COMPLETE `tool_calls`
 * to act (an argument string is JSON only once every fragment has arrived), so streaming buys
 * display, not decisions. `parseModelTurn` stays untouched; this module produces exactly what the
 * non-streaming call returned, from a stream. Shape measured 2026-09-03 against
 * `@cf/moonshotai/kimi-k2.7-code` over Workers AI REST: OpenAI-style chunks where
 * `delta.reasoning_content` streams token by token first, then `delta.tool_calls[]` fragments
 * keyed by `index` (name/id on the first, `arguments` pieces after), `finish_reason` on the last
 * content chunk, a usage-only chunk with `choices: []`, a Workers-AI `{response: ""}` trailer, then
 * `[DONE]`. The `env.AI` binding streams the same bytes. GLM-5.3, Studio's model from
 * 2026-11-20, streamed deltas with the same keys plus a `reasoning` beside `reasoning_content`.
 * The model since 2026-12-14 (`studio-model.ts`) streams the keys this reducer reads.
 *
 * Deltas are BATCHED by size (never by timer — the reducer is pure), so a 50-token-per-second
 * thought reaches the transient channel a few times a second instead of fifty.
 */
import { pendingLine } from '@lumenize/resources/turn-liveness';

export interface StreamedToolCall { id?: string; type?: string; function: { name?: string; arguments: string } }

export interface AssembledCompletion {
  choices: Array<{
    index: number;
    finish_reason: string | null;
    message: { role: 'assistant'; content: string | null; reasoning_content?: string; tool_calls?: StreamedToolCall[] };
  }>;
  usage?: unknown;
}

/** One piece of a reply as the model sends it: its reasoning, the reply's own text, or part of a
 *  tool call, whose `text` is a fragment of the arguments and empty where the call only begins. */
export interface ModelPiece { kind: 'reasoning' | 'text' | 'tool'; text: string }

/** What a caller watches while a stream is read. */
export interface StreamReading {
  /** Called with each piece, as it arrives and unbatched. */
  onPiece?: (piece: ModelPiece) => void;
  /** Aborted once the caller gives up on the stream, which frees the connection behind it. */
  signal?: AbortSignal;
}

/** What a model call throws when the service refused the request itself, such as one past its size
 *  limit, so the same request would be refused again. Any other throw means the service did not
 *  answer, which may pass. */
export class ModelRefusedError extends Error {
  override name = 'ModelRefusedError';
}

/** The reducer's state — exported so a test can drive it chunk by chunk. */
export interface StreamAccumulator {
  content: string;
  reasoning: string;
  toolCalls: Map<number, StreamedToolCall>;
  finishReason: string | null;
  usage?: unknown;
  /** Text since the last emission — batched by {@link DELTA_BATCH_CHARS} or a newline. */
  pendingDelta: string;
  onPiece?: (piece: ModelPiece) => void;
}

/** Emit once this much text (or a newline) has accumulated — a few pushes a second at token pace. */
export const DELTA_BATCH_CHARS = 32;

export function newAccumulator(onPiece?: (piece: ModelPiece) => void): StreamAccumulator {
  return { content: '', reasoning: '', toolCalls: new Map(), finishReason: null, pendingDelta: '', onPiece };
}

/** Take in one piece of the model's reasoning or of the reply's text. Both lanes' reducers call it. */
export function takeText(acc: StreamAccumulator, kind: 'reasoning' | 'text', text: string): void {
  acc[kind === 'text' ? 'content' : 'reasoning'] += text;
  acc.pendingDelta += text;
  acc.onPiece?.({ kind, text });
}

/** Take in one part of the tool call at `index`: what names it as it begins, then its arguments,
 *  piece by piece. Both lanes' reducers call it. */
export function takeCall(acc: StreamAccumulator, index: number, part: { id?: string | null; type?: string | null; name?: string | null; text?: string | null }): void {
  const call = acc.toolCalls.get(index) ?? { function: { arguments: '' } };
  if (part.id) call.id = part.id;
  if (part.type) call.type = part.type;
  if (part.name) {
    // A call's arguments stream in silence, a whole file sometimes, so say which call has begun.
    if (!call.function.name) acc.pendingDelta += pendingLine(part.name);
    call.function.name = part.name;
  }
  call.function.arguments += part.text ?? '';
  acc.toolCalls.set(index, call);
  acc.onPiece?.({ kind: 'tool', text: part.text ?? '' });
}

/** Fold ONE parsed SSE payload into the accumulator. */
export function reduceChunk(acc: StreamAccumulator, payload: unknown): void {
  const p = payload as {
    choices?: Array<{ delta?: { content?: string | null; reasoning_content?: string | null;
      tool_calls?: Array<{ index?: number; id?: string | null; type?: string | null; function?: { name?: string | null; arguments?: string | null } }> };
      finish_reason?: string | null }>;
    usage?: unknown;
  } | null;
  if (!p || typeof p !== 'object') return;
  if (p.usage !== undefined) acc.usage = p.usage;
  const choice = p.choices?.[0];
  if (!choice) return;
  const d = choice.delta ?? {};
  if (typeof d.reasoning_content === 'string' && d.reasoning_content) takeText(acc, 'reasoning', d.reasoning_content);
  if (typeof d.content === 'string' && d.content) takeText(acc, 'text', d.content);
  for (const tc of d.tool_calls ?? []) {
    takeCall(acc, tc.index ?? 0, { id: tc.id, type: tc.type, name: tc.function?.name, text: tc.function?.arguments });
  }
  if (choice.finish_reason) acc.finishReason = choice.finish_reason;
}

/** What the non-streaming call would have returned. */
export function finishAccumulator(acc: StreamAccumulator): AssembledCompletion {
  const toolCalls = [...acc.toolCalls.entries()].sort(([a], [b]) => a - b).map(([, tc]) => tc);
  return {
    choices: [{
      index: 0,
      finish_reason: acc.finishReason,
      message: {
        role: 'assistant',
        content: acc.content.length > 0 ? acc.content : null,
        ...(acc.reasoning.length > 0 ? { reasoning_content: acc.reasoning } : {}),
        ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
      },
    }],
    ...(acc.usage !== undefined ? { usage: acc.usage } : {}),
  };
}

/** Parse the `data:` payloads out of an SSE text, tolerating a chunk boundary mid-line. */
export function* sseEvents(text: string): Generator<unknown> {
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) continue;
    const data = line.slice('data:'.length).trim();
    if (data === '[DONE]' || data.length === 0) continue;
    try { yield JSON.parse(data); } catch { /* a partial line — the caller re-feeds the remainder */ }
  }
}

/**
 * Drain an SSE byte stream into a completion, calling `onDelta` with batched text along the way.
 * A line split across two reads is kept back until its remainder arrives. `reduce` folds one
 * event; a Messages stream passes `reduceMessagesEvent` (`messages-api.ts`). `onDelta` hears what
 * Studio's live view shows, reasoning and text alike. A caller that must tell them apart, or hear of
 * a tool call's arguments, listens to `reading.onPiece`.
 */
export async function assembleStream(
  body: ReadableStream<Uint8Array>,
  onDelta?: (text: string) => void,
  reduce: (acc: StreamAccumulator, payload: unknown) => void = reduceChunk,
  reading: StreamReading = {},
): Promise<AssembledCompletion> {
  const acc = newAccumulator(reading.onPiece);
  const decoder = new TextDecoder();
  const reader = body.getReader();
  const giveUp = (reason: unknown) => { reader.cancel(reason).catch(() => { /* already gone */ }); };
  // A call may be answered after it was given up on, and then the signal has nothing more to say.
  if (reading.signal?.aborted) giveUp(reading.signal.reason);
  reading.signal?.addEventListener('abort', () => giveUp(reading.signal!.reason));
  let carry = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      const text = carry + (value ? decoder.decode(value, { stream: !done }) : '');
      const cut = done ? text.length : text.lastIndexOf('\n') + 1;
      carry = text.slice(cut);
      for (const payload of sseEvents(text.slice(0, cut))) {
        reduce(acc, payload);
        if (acc.pendingDelta.length >= DELTA_BATCH_CHARS || acc.pendingDelta.includes('\n')) {
          onDelta?.(acc.pendingDelta); acc.pendingDelta = '';
        }
      }
      if (done) break;
    }
  } catch (error) {
    giveUp(error);
    throw error;
  }
  if (acc.pendingDelta.length > 0) { onDelta?.(acc.pendingDelta); acc.pendingDelta = ''; }
  return finishAccumulator(acc);
}
