/**
 * The scripted model of a Galaxy in this lane: one reply a test wrote, streamed as the service streams
 * a reply. Nothing here may import `cloudflare:test` or `vitest`, since the test Worker loads it.
 */
type ScriptedCall = { id?: string; type?: string; function: { name: string; arguments: string } };

/** A whole reply, as chat completions gives one that does not stream. */
export interface ScriptedReply {
  choices: Array<{ message: { content?: string | null; reasoning_content?: string; tool_calls?: ScriptedCall[] }; finish_reason?: string }>;
  usage?: object;
}

/** A round that calls these tools, with `content` beside the calls. */
export const calls = (made: ReadonlyArray<readonly [name: string, args: object]>, content = ''): ScriptedReply => ({
  choices: [{ message: { content, reasoning_content: '', tool_calls: made.map(([name, args]) => (
    { id: crypto.randomUUID(), type: 'function', function: { name, arguments: JSON.stringify(args) } }
  )) } }],
});
/** A round that calls one tool. */
export const call = (name: string, args: object, content = ''): ScriptedReply => calls([[name, args]], content);
/** A round of text alone, which ends a turn. */
export const say = (content: string): ScriptedReply => calls([], content);

/** What the model is sent, as far as a script reads it. */
export interface ScriptedRequest {
  messages: Array<{ role: string; content: string | Array<{ type: string; text?: string }> | null }>;
  tools?: Array<{ function: { name: string; parameters: { properties: object } } }>;
}

/**
 * The bytes the service answers with. A call whose tool takes a `post` and names none names the post to
 * answer, where the request names one alone. `postSaying` in a call's arguments becomes the `post` whose
 * first line holds that text, for a script written before the posts are.
 */
export function streamedReply({ choices: [choice], usage }: ScriptedReply, { messages, tools = [] }: ScriptedRequest): Response {
  const { content, reasoning_content, tool_calls = [] } = choice!.message;
  const sent = messages.map(({ content: said }) => (typeof said === 'string' ? said : (said ?? []).map(({ text }) => text ?? '').join('\n'))).join('\n');
  const toAnswer = [...sent.matchAll(/^Answer these posts(?: too)?: (.*)$/gm)].flatMap(([, ids]) => ids!.split(', '));
  const postSaying = (text: string): string => {
    const [, id] = [...sent.matchAll(/\(post ([^)]+)\): (.*)/g)].filter(([, , said]) => said!.includes(text)).at(-1) ?? [];
    if (id === undefined) throw new Error(`the script names the post saying "${text}", and the model was sent none`);
    return id;
  };
  const named = ({ name, arguments: text }: ScriptedCall['function']): string => {
    let args: unknown;
    try { args = JSON.parse(text); } catch { return text; }
    if (args === null || typeof args !== 'object' || Array.isArray(args)) return text;
    const { postSaying: saying, ...rest } = args as { postSaying?: string; post?: string };
    if (saying !== undefined) return JSON.stringify({ post: postSaying(saying), ...rest });
    const takesPost = tools.some((tool) => tool.function.name === name && 'post' in tool.function.parameters.properties);
    return takesPost && rest.post === undefined && toAnswer.length === 1 ? JSON.stringify({ post: toAnswer[0], ...rest }) : text;
  };
  const events: object[] = [
    ...(reasoning_content ? [{ reasoning_content }] : []),
    ...(content ? [{ content }] : []),
    ...tool_calls.map((call, index) => ({ tool_calls: [{ index, id: call.id ?? `call-${crypto.randomUUID()}`, type: 'function', function: { name: call.function.name, arguments: named(call.function) } }] })),
  ].map((delta) => ({ choices: [{ index: 0, delta, finish_reason: null }] }));
  events.push({ choices: [{ index: 0, delta: {}, finish_reason: choice!.finish_reason ?? (tool_calls.length > 0 ? 'tool_calls' : 'stop') }], ...(usage ? { usage } : {}) });
  return new Response([...events.map((event) => JSON.stringify(event)), '[DONE]'].map((data) => `data: ${data}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
}
