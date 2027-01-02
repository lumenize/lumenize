# What the deployed `AI` binding answers when the model service refuses a request

**The binding refuses a request past 20 MiB, as the REST API does, and its raw response carries the HTTP status that its thrown Error leaves out.** Measured deployed on 2026-12-22, in the Worker `experiment-ai-binding-errors`, on `@cf/deepseek-ai/deepseek-v4.1-flash-1214`.

## Why it was asked

A deployed Galaxy calls the model through the `AI` binding, since neither deployed Worker holds a `WORKERS_AI_TOKEN`. A local stack that sets one uses the REST API. The limit on a turn's pictures rested on a request size measured over REST only. The Galaxy also had to tell a request the service refuses from a service that did not answer, and nobody had seen what the binding gives for either.

## The setup

`src/index.ts` answers one case per request, and only to a request that carries the key given at deploy. A picture is a one-pixel PNG with zero bytes after its end, padded until the request has the size asked for. Each case ran once, and the refused size ran a second time with streaming on.

## The result

| Case | Request | Answer |
|---|---|---|
| a plain request | 90 bytes | 200, and the bare value with no envelope |
| the same, streamed | 90 bytes | 200, `text/event-stream` |
| a picture | 16.0 MB | answered |
| a picture | 20.8 MB (19.8 MiB) | answered |
| a picture | 21.1 MB (20.1 MiB) | 400, `internalCode` 8006, "must be readable and not exceed wrapper body size limit" |
| the same, streamed | 21.1 MB | the same 400, and no stream |
| a prompt past the model's window | 6.0 MB | 400, `internalCode` 8007, "maximum context length is 1048576 tokens" |
| a model that does not exist | 90 bytes | 400, `internalCode` 5007 |

Without `returnRawResponse`, `env.AI.run` throws an Error for each refusal. Its name is `AiError` and its message is `<internalCode>: <description>`. It has no other property, so the status is lost.

## What it shows

- **The two paths share the limit.** REST answered 200 up to 20.90 MB and refused 21.10 MB the same day.
- **`returnRawResponse: true` gives one shape to both paths,** so one handler can read the status, retry what may pass and log the whole body.
- **A tool call's arguments that were not JSON were answered,** though the same model service refused them on 2026-10-04 with 8007.

An outage was not measured, since nothing here can cause one. Cloudflare's docs give 429 for a model out of capacity and 408 for a time-out.
