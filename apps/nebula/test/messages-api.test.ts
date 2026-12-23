/**
 * The Messages-API mapping — pure, so this is its tier: a request built from the loop's messages,
 * and a stream folded into the completion `parseModelTurn` reads. The stream sample is the event
 * shape the Messages API streamed on 2026-12-07, trimmed. The live runs of the build scenarios on
 * the second model are what show the lane works end to end; this pins the cases a run reaches only
 * sometimes, such as a tool call with no arguments, whose stream carries no JSON at all.
 */
import { describe, it, expect } from 'vitest';
import { assembleStream, type ModelPiece } from '../src/model-stream';
import { chatUsageOf, toMessagesRequest, type MessagesUsage } from '../src/messages-api';
import { reduceMessagesEvent } from '../src/messages-api';
import { pendingLine } from '@lumenize/resources/turn-liveness';
import { HISTORY_HEADER } from '../src/codegen-loop';

const ev = (type: string, body: Record<string, unknown>) => `event: ${type}\ndata: ${JSON.stringify({ type, ...body })}\n\n`;

const SAMPLE = [
  ev('message_start', { message: { usage: { input_tokens: 4, cache_creation_input_tokens: 2165, cache_read_input_tokens: 8288, output_tokens: 1 } } }),
  ev('content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '' } }),
  ev('content_block_delta', { index: 0, delta: { type: 'thinking_delta', thinking: 'Read the file first.' } }),
  ev('content_block_delta', { index: 0, delta: { type: 'signature_delta', signature: 'sig' } }),
  ev('content_block_stop', { index: 0 }),
  ev('content_block_start', { index: 1, content_block: { type: 'text', text: '' } }),
  ev('content_block_delta', { index: 1, delta: { type: 'text_delta', text: 'Reading it.' } }),
  ev('content_block_stop', { index: 1 }),
  ev('content_block_start', { index: 2, content_block: { type: 'tool_use', id: 'toolu_1', name: 'read_file', input: {} } }),
  ev('content_block_delta', { index: 2, delta: { type: 'input_json_delta', partial_json: '' } }),
  ev('content_block_delta', { index: 2, delta: { type: 'input_json_delta', partial_json: '{"path"' } }),
  ev('content_block_delta', { index: 2, delta: { type: 'input_json_delta', partial_json: ': "src/App.vue"}' } }),
  ev('content_block_stop', { index: 2 }),
  // A call with no arguments streams no JSON: its arguments must still parse.
  ev('content_block_start', { index: 3, content_block: { type: 'tool_use', id: 'toolu_2', name: 'mark_complete', input: {} } }),
  ev('content_block_stop', { index: 3 }),
  ev('message_delta', { delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 170 } }),
  ev('message_stop', {}),
].join('');

function streamOf(text: string, pieces = 9): ReadableStream<Uint8Array> {
  // Cut at arbitrary byte offsets so an event straddles reads.
  const bytes = new TextEncoder().encode(text);
  const size = Math.ceil(bytes.length / pieces);
  let i = 0;
  return new ReadableStream({ pull(c) { if (i >= bytes.length) { c.close(); return; } c.enqueue(bytes.slice(i, i + size)); i += size; } });
}

describe('a Messages stream folded into a completion', () => {
  it('keeps the thinking, the text, each tool call whole, the finish and the usage', async () => {
    const shown: string[] = [];
    const out = await assembleStream(streamOf(SAMPLE), (t) => shown.push(t), reduceMessagesEvent);
    const choice = out.choices[0]!;
    expect(choice.finish_reason).toBe('tool_calls');
    expect(choice.message.reasoning_content).toBe('Read the file first.');
    expect(choice.message.content).toBe('Reading it.');
    expect(choice.message.tool_calls).toEqual([
      { id: 'toolu_1', type: 'function', function: { name: 'read_file', arguments: '{"path": "src/App.vue"}' } },
      { id: 'toolu_2', type: 'function', function: { name: 'mark_complete', arguments: '{}' } },
    ]);
    expect(out.usage).toEqual({ input_tokens: 4, cache_creation_input_tokens: 2165, cache_read_input_tokens: 8288, output_tokens: 170 });
    expect(shown.join('')).toContain(pendingLine('read_file'));
    expect(shown.join('')).toContain('Read the file first.Reading it.');
  });

  it('says which piece is reasoning, which is the reply\'s text, and which is part of a tool call', async () => {
    const pieces: ModelPiece[] = [];
    await assembleStream(streamOf(SAMPLE), undefined, reduceMessagesEvent, { onPiece: (p) => pieces.push(p) });
    expect(pieces).toEqual([
      { kind: 'reasoning', text: 'Read the file first.' },
      { kind: 'text', text: 'Reading it.' },
      { kind: 'tool', text: '' },
      { kind: 'tool', text: '{"path"' },
      { kind: 'tool', text: ': "src/App.vue"}' },
      { kind: 'tool', text: '' },
    ]);
  });

  it('fails the call on an error event', async () => {
    const text = ev('message_start', { message: { usage: {} } }) + ev('error', { error: { type: 'overloaded_error', message: 'Overloaded' } });
    await expect(assembleStream(streamOf(text, 2), undefined, reduceMessagesEvent)).rejects.toThrow('overloaded_error: Overloaded');
  });

  it('reports usage in the chat-completions names, keeping the cache split', () => {
    const u: MessagesUsage = { input_tokens: 4, cache_creation_input_tokens: 2165, cache_read_input_tokens: 8288, output_tokens: 170 };
    expect(chatUsageOf(u)).toEqual({
      prompt_tokens: 10457, completion_tokens: 170, prompt_tokens_details: { cached_tokens: 8288 }, cache_creation_input_tokens: 2165,
    });
  });
});

describe('the loop\'s messages as a Messages request', () => {
  const tools = [{ type: 'function', function: { name: 'read_file', description: 'Read one file.', parameters: { type: 'object', properties: { path: { type: 'string' } } } } }];

  it('lifts the system layer, merges a tool result with the feedback after it, and drops an empty text', () => {
    const req = toMessagesRequest([
      { role: 'system', content: 'You are Studio.' },
      { role: 'system', content: 'The platform layer.' },
      { role: 'user', content: 'Build a list app.' },
      { role: 'assistant', content: '', tool_calls: [{ id: 'toolu_1', type: 'function', function: { name: 'read_file', arguments: '{"path":"src/App.vue"}' } }] },
      { role: 'tool', tool_call_id: 'toolu_1', content: '<template/>' },
      { role: 'user', content: 'The build failed. Fix and call build again.' },
      { role: 'assistant', content: 'Done.', tool_calls: [{ id: 'toolu_2', type: 'function', function: { name: 'mark_complete', arguments: '' } }] },
      { role: 'tool', tool_call_id: 'toolu_2', content: 'ok' },
    ], tools);
    expect(req.system).toEqual([
      { type: 'text', text: 'You are Studio.' },
      { type: 'text', text: 'The platform layer.', cache_control: { type: 'ephemeral' } },
    ]);
    expect(req.messages).toEqual([
      { role: 'user', content: [{ type: 'text', text: 'Build a list app.' }] },
      { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_1', name: 'read_file', input: { path: 'src/App.vue' } }] },
      { role: 'user', content: [
        { type: 'tool_result', tool_use_id: 'toolu_1', content: '<template/>' },
        { type: 'text', text: 'The build failed. Fix and call build again.' },
      ] },
      { role: 'assistant', content: [{ type: 'text', text: 'Done.' }, { type: 'tool_use', id: 'toolu_2', name: 'mark_complete', input: {} }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_2', content: 'ok' }] },
    ]);
    expect(req.tools).toEqual([{ name: 'read_file', description: 'Read one file.', input_schema: tools[0]!.function.parameters }]);
  });

  it('marks the layer before the chat history, so the next turn reads what this one wrote', () => {
    const layer = 'The tool contract.\n\nThe platform layer.\n\nThe app\'s AGENTS.md.';
    const history = `${HISTORY_HEADER}\n- human 1 (post p1): Build a list app.\n- agent (answers p1): Built it.`;
    const first = toMessagesRequest([{ role: 'system', content: `${layer}\n` }, { role: 'user', content: 'Build a list app.' }], []);
    const next = toMessagesRequest([{ role: 'system', content: `${layer}\n\n${history}` }, { role: 'user', content: 'Add a due date.' }], []);
    // The cache matches only where an earlier request put its mark, so both turns must mark the same text.
    expect(first.system).toEqual([{ type: 'text', text: layer, cache_control: { type: 'ephemeral' } }]);
    expect(next.system).toEqual([{ type: 'text', text: layer, cache_control: { type: 'ephemeral' } }, { type: 'text', text: history }]);
  });

  it('sends no system and no tools when the step has none', () => {
    const req = toMessagesRequest([{ role: 'user', content: 'Which post should I answer?' }], []);
    expect(req).toEqual({ messages: [{ role: 'user', content: [{ type: 'text', text: 'Which post should I answer?' }] }] });
  });
});
