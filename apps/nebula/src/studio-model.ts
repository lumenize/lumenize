/**
 * The codegen model id — the ONE place a vendor id appears. Swappable: Studio is model-agnostic,
 * and the model's name is never shown in the UI or to the model. A leaf, so a Node harness that
 * sends a request to the same model imports it with nothing else.
 *
 * DeepSeek V4.1 Flash 1214 since 2026-12-14. On the `shared-lists-turn` request it landed a clean
 * build in five turns of five, where GLM-5.3, the model from 2026-11-20, had stopped finishing
 * one. Its replies and streamed deltas carry the keys the loop reads: `content`,
 * `reasoning_content` and `tool_calls`. The id names a dated release, so Workers AI's alias of an
 * older release to a newer one never moves it.
 */
export const STUDIO_MODEL = '@cf/deepseek-ai/deepseek-v4.1-flash-1214';

/**
 * What every request to {@link STUDIO_MODEL} sends beside the conversation, kept here with the id
 * because it is the model's own knob. `high` is this model's default, stated so a change of the
 * default changes nothing here. It accepts `none`, `low`, `high` and `max`. At `high` its largest
 * round on those five turns used about 20,000 completion tokens, under the loop's cap.
 */
export const STUDIO_MODEL_OPTIONS = { reasoning_effort: 'high' } as const;

/**
 * A second model a local boot may choose, to compare its cost per finished turn against
 * {@link STUDIO_MODEL}. A boot that sets `STUDIO_ALT_MODEL_EFFORT` to an effort (`low`, `medium`,
 * `high`, `xhigh`, `max`) sends every model call here at that effort instead, over the Messages API
 * with `ANTHROPIC_API_KEY`, or through AI Gateway when that is unset (`messages-api.ts` maps the
 * loop's shapes). Unset, nothing reads it.
 */
export const STUDIO_ALT_MODEL = 'claude-opus-5-5';

/**
 * {@link STUDIO_ALT_MODEL} by the name Cloudflare's model catalog gives it, which a call through
 * AI Gateway's REST API names instead (`Galaxy`'s Messages call takes that route when the boot has
 * no `ANTHROPIC_API_KEY`).
 */
export const STUDIO_ALT_MODEL_GATEWAY = 'anthropic/claude-opus-5.5';

/**
 * EXPERIMENT (experiments/freehand-studio): an OpenAI model a local boot may choose, by the name
 * Cloudflare's model catalog gives it. A boot that sets `STUDIO_OPENAI_EFFORT` sends every model call
 * here at that reasoning effort, through AI Gateway's chat-completions route, which the loop already
 * speaks. It wins over `STUDIO_ALT_MODEL_EFFORT` when both are set. Unset, nothing reads it.
 */
export const STUDIO_OPENAI_MODEL = 'openai/gpt-6.3-astra';

/**
 * EXPERIMENT (experiments/freehand-studio): Claude Fable 5.2, which a local boot may choose by setting
 * `STUDIO_FABLE_EFFORT` to an effort. Every model call then goes over the Messages API as
 * {@link STUDIO_ALT_MODEL}'s do, naming this model. It asks for no server-side fallback, so a refusal
 * ends its round as `content_filter` instead of switching models in the middle of a measurement. It
 * wins over `STUDIO_ALT_MODEL_EFFORT`, and `STUDIO_OPENAI_EFFORT` wins over it. Unset, nothing reads it.
 */
export const STUDIO_FABLE_MODEL = 'claude-fable-5-2';

/** {@link STUDIO_FABLE_MODEL} by the name Cloudflare's model catalog gives it, for a call through AI Gateway. */
export const STUDIO_FABLE_MODEL_GATEWAY = 'anthropic/claude-fable-5.2';
