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
 * because it is the model's own knob. It accepts `none`, `low`, `high` and `max`, and `high` is
 * its default. `low` since 2026-12-20: with the tool contract's "Working efficiently" lines, 12
 * `shared-lists-turn` runs at `low` landed every app at under half the cost and time of 12 at
 * `high`, and a second turn that changed the app at a fifth. Neither change alone was clear of
 * the spread between runs. The runs are in `experiments/freehand-studio/RESULTS.md`.
 */
export const STUDIO_MODEL_OPTIONS = { reasoning_effort: 'low' } as const;

/**
 * A second model a local boot may choose, to compare its cost per finished turn against
 * {@link STUDIO_MODEL}. A boot that sets `STUDIO_ALT_MODEL_EFFORT` to an effort (`low`, `medium`,
 * `high`, `xhigh`, `max`) sends every model call here at that effort instead, through AI Gateway's
 * Messages endpoint (`messages-api.ts` maps the loop's shapes). Unset, nothing reads it. The id is
 * the AI Gateway catalog's spelling, with a dot; the reply names the model as Anthropic spells it,
 * `claude-opus-5-5`.
 */
export const STUDIO_ALT_MODEL = 'anthropic/claude-opus-5.5';

/** The model a boot's calls go to, as a turn's record and the logs name it. `altEffort` is the
 *  boot's `STUDIO_ALT_MODEL_EFFORT`, and the alternate model's name carries it. */
export const modelInUse = (altEffort: string | undefined): string =>
  altEffort ? `${STUDIO_ALT_MODEL}@${altEffort}` : STUDIO_MODEL;
