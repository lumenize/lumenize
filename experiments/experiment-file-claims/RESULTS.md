# experiment-file-claims — RESULTS

Claim C5 of `tasks/archive/rm1-rm359-rm363-an-app-stores-files-and-studio-takes-them.md`: Studio's default model answers a question about a picture sent through our transport.

Run 2026-12-21 against the deployed Worker `experiment-file-claims`. `src/index.ts` sends one user message whose `content` is a text part and an OpenAI-style `image_url` part holding a `data:` URL. It goes over the `env.AI` binding with `stream: true` and `STUDIO_MODEL_OPTIONS`, and `assembleStream` from `apps/nebula/src/model-stream.ts` rebuilds the reply, as a deployed Galaxy's `runModel` does.

| Picture | Asked | Answer (each run) | Prompt tokens |
|---|---|---|---|
| PNG, 480×200, "PELICAN" in black Arial | the word drawn, or NONE | `PELICAN`, four runs of four | 254 |
| JPEG, 640×300, "QUOKKA" on a tan ground | same | `QUOKKA`, three runs of three | 236 |
| PNG, 480×200, white | same | `NONE` | 254 |

**C5 holds.** The binding takes the `image_url` part for `@cf/deepseek-ai/deepseek-v4.1-flash-1214`, streams the reply in the keys `reduceChunk` reads, and the reply names the word. The blank picture rules out a model that answers from the prompt alone.

The prompt-token count is about 200 tokens above the text alone at these sizes, and a repeat request read 192 of them from the cache. A picture's cost to the context is small at these sizes; a display copy of 1600 pixels was not measured.

Each answer took 1.1–1.8 s. The first two requests after the deploy answered `error code: 1042`, a workers.dev route still propagating.

Delete the Worker from the dashboard, never with `wrangler delete`.
