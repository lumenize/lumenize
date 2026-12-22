/**
 * Studio's second model, which speaks the Messages API rather than chat completions. The loop, its
 * stored rounds and its tools all stay in the chat-completions shape: this module turns the loop's
 * messages into a Messages request, and folds the Messages stream into the completion
 * `parseModelTurn` already reads, so nothing outside the Galaxy's model call knows there are two.
 *
 * Measured 2026-12-07 against the model `STUDIO_ALT_MODEL` names: a round may drop the model's
 * earlier thinking blocks and is still accepted, and a closing step may offer fewer tools than its
 * history called. So a replay sends text and tool calls only, and every round's request is a prefix
 * of the next one's, which is what the cache reads.
 */
import { HISTORY_HEADER, contentText, type SentMessage } from './codegen-loop';
import { DELTA_BATCH_CHARS, type StreamAccumulator } from './model-stream';
import { pendingLine } from './turn-liveness';

type Block = Record<string, unknown>;
interface Turn { role: 'user' | 'assistant'; content: Block[] }

/** A tool as the loop declares it, in the chat-completions shape. */
export interface DeclaredTool { function: { name: string; description?: string; parameters?: unknown } }

/**
 * The loop's conversation as a Messages request body, less the model and its knobs. Every leading
 * `system` message joins the top-level `system`, whose last block before the chat history carries
 * the request's one explicit cache breakpoint; consecutive turns of one role merge, since a
 * `tool` result and the feedback after it are both the user's turn there; an empty text is dropped,
 * which the API refuses.
 */
export function toMessagesRequest(messages: SentMessage[], tools: ReadonlyArray<DeclaredTool>): {
  system?: Block[]; messages: Turn[]; tools?: Block[];
} {
  const system: Block[] = [];
  const turns: Turn[] = [];
  const push = (role: Turn['role'], blocks: Block[]) => {
    if (blocks.length === 0) return;
    const last = turns.at(-1);
    if (last?.role === role) last.content.push(...blocks);
    else turns.push({ role, content: blocks });
  };
  const text = (s: string): Block[] => (s.trim() ? [{ type: 'text', text: s }] : []);
  for (const m of messages) {
    if (m.role === 'system' && turns.length === 0) { system.push(...systemBlocks(contentText(m.content))); continue; }
    if (m.role === 'system' || m.role === 'user') { push('user', userBlocks(m.content, text)); continue; }
    if (m.role === 'tool') {
      push('user', [{ type: 'tool_result', tool_use_id: m.tool_call_id, content: contentText(m.content) }]);
      continue;
    }
    const calls = Array.isArray(m.tool_calls) ? m.tool_calls as Array<{ id?: string; function?: { name?: string; arguments?: string } }> : [];
    push('assistant', [...text(contentText(m.content)), ...calls.map((c) => ({
      type: 'tool_use', id: c.id, name: c.function?.name, input: parseInput(c.function?.arguments),
    }))]);
  }
  markStableSystem(system);
  return {
    ...(system.length > 0 ? { system } : {}),
    messages: turns,
    ...(tools.length > 0 ? {
      tools: tools.map((t) => ({ name: t.function.name, description: t.function.description, input_schema: t.function.parameters })),
    } : {}),
  };
}

/** A user message as blocks: its text, and each picture as an image block holding its bytes. */
function userBlocks(content: SentMessage['content'], text: (s: string) => Block[]): Block[] {
  if (typeof content === 'string') return text(content);
  return content.flatMap((p): Block[] => p.type === 'text'
    ? text(p.text)
    : [{ type: 'image', source: { type: 'base64', media_type: p.mediaType, data: p.data } }]);
}

/**
 * A system message as blocks, with the chat history in a block of its own. See
 * {@link markStableSystem} for why.
 */
function systemBlocks(s: string): Block[] {
  const at = s.indexOf(HISTORY_HEADER);
  const cut = at === -1 ? s.length : at;
  const stable = s.slice(0, cut).trimEnd();
  const history = s.slice(cut);
  return [
    ...(stable ? [{ type: 'text', text: stable }] : []),
    ...(history.trim() ? [{ type: 'text', text: history }] : []),
  ];
}

/**
 * Put one cache breakpoint on the last system block before the chat history. The history grows
 * at every turn, and the cache matches a prefix only where an earlier request put a breakpoint,
 * so without one a new turn missed from its first token and wrote the whole layer again: about
 * 8k tokens per turn at the write price, measured 2026-12-07. A turn with no history marks its
 * last block, which is the next turn's stable part. One mark, since the API allows four in all.
 */
function markStableSystem(system: Block[]): void {
  const h = system.findIndex((b) => typeof b.text === 'string' && b.text.startsWith(HISTORY_HEADER));
  const at = h === -1 ? system.length - 1 : h - 1;
  if (at >= 0) system[at] = { ...system[at], cache_control: { type: 'ephemeral' } };
}

/** A call's arguments as an object: the API takes `input` parsed, and refuses anything else. */
function parseInput(args: string | undefined): unknown {
  try {
    const v = JSON.parse(args || '{}');
    return v !== null && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}

const FINISH: Record<string, string> = {
  tool_use: 'tool_calls', end_turn: 'stop', stop_sequence: 'stop', max_tokens: 'length', refusal: 'content_filter',
};

const USAGE_KEYS = ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens', 'output_tokens'] as const;

/** The token counts a Messages stream reports, in its own field names. */
export type MessagesUsage = Partial<Record<typeof USAGE_KEYS[number], number>>;

/** Copy each count `u` reports onto the accumulator's: a stream reports input at its start and
 *  output at its end, each in an event of its own. */
function takeUsage(acc: StreamAccumulator, u: MessagesUsage | undefined): void {
  if (!u) return;
  const usage = (acc.usage ??= {}) as MessagesUsage;
  for (const k of USAGE_KEYS) if (typeof u[k] === 'number') usage[k] = u[k];
}

/**
 * Fold ONE Messages stream event into the accumulator `model-stream.ts` keeps, returning text ready
 * to show. A thinking summary and the reply's text both reach the live view, as a chat-completions
 * stream's reasoning and content do. A tool call is keyed by its block's index, and its JSON arrives
 * in pieces. An `error` event throws, which fails the call as a refused one would.
 */
export function reduceMessagesEvent(acc: StreamAccumulator, payload: unknown): string | undefined {
  const p = payload as {
    type?: string; index?: number; message?: { usage?: MessagesUsage };
    content_block?: { type?: string; id?: string; name?: string };
    delta?: { type?: string; text?: string; thinking?: string; partial_json?: string; stop_reason?: string | null };
    usage?: MessagesUsage; error?: { type?: string; message?: string };
  } | null;
  if (!p || typeof p !== 'object') return undefined;
  const i = p.index ?? 0;
  switch (p.type) {
    case 'message_start': takeUsage(acc, p.message?.usage); break;
    case 'content_block_start':
      if (p.content_block?.type === 'tool_use') {
        acc.toolCalls.set(i, { id: p.content_block.id, type: 'function', function: { name: p.content_block.name, arguments: '' } });
        // A call's arguments stream in silence, a whole file sometimes, so say which call has begun.
        acc.pendingDelta += pendingLine(p.content_block.name ?? 'a tool');
      }
      break;
    case 'content_block_delta': {
      const d = p.delta ?? {};
      if (d.type === 'text_delta' && d.text) { acc.content += d.text; acc.pendingDelta += d.text; }
      else if (d.type === 'thinking_delta' && d.thinking) { acc.reasoning += d.thinking; acc.pendingDelta += d.thinking; }
      else if (d.type === 'input_json_delta' && d.partial_json) {
        const call = acc.toolCalls.get(i);
        if (call) call.function.arguments += d.partial_json;
      }
      break;
    }
    case 'content_block_stop': {
      // A call with no arguments streams no JSON at all, and the loop parses '' as malformed.
      const call = acc.toolCalls.get(i);
      if (call && call.function.arguments === '') call.function.arguments = '{}';
      break;
    }
    case 'message_delta':
      if (p.delta?.stop_reason) acc.finishReason = FINISH[p.delta.stop_reason] ?? p.delta.stop_reason;
      takeUsage(acc, p.usage);
      break;
    case 'error':
      throw new Error(`model stream error: ${p.error?.type ?? 'unknown'}: ${p.error?.message ?? ''}`);
  }
  if (acc.pendingDelta.length >= DELTA_BATCH_CHARS || acc.pendingDelta.includes('\n')) {
    const out = acc.pendingDelta; acc.pendingDelta = ''; return out;
  }
  return undefined;
}

/**
 * A Messages usage in the chat-completions names the loop's log reads, keeping the cache split:
 * `prompt_tokens` counts every input token however it was billed, `cached_tokens` the ones read
 * from the cache, and `cache_creation_input_tokens` the ones written to it.
 */
export function chatUsageOf(u: MessagesUsage | undefined): Record<string, unknown> | undefined {
  if (!u) return undefined;
  const input = u.input_tokens ?? 0, write = u.cache_creation_input_tokens ?? 0, read = u.cache_read_input_tokens ?? 0;
  return {
    prompt_tokens: input + write + read,
    completion_tokens: u.output_tokens ?? 0,
    prompt_tokens_details: { cached_tokens: read },
    cache_creation_input_tokens: write,
  };
}
