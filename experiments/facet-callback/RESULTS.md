# experiment-facet-callback — results

**Run 2026-11-24, deployed, compatibility date 2026-10-01.** It measures the claim C3 in `tasks/archive/nebula-app-creates-its-nodes.md`: whether a Star can hand code loaded through the Worker Loader an object to call back on, and what those calls cost.

One Durable Object, `Probe`, stands in for a Star. It loads a module through `env.LOADER` with `globalOutbound: null`, and hands its `run` method an `RpcTarget` whose `createNode(id)` is one synchronous SQLite write. `run` calls `createNode` N times. The module is loaded two ways: as a facet (`ctx.facets.get`, the way the validator is loaded) and as a plain entrypoint (`worker.getEntrypoint`).

## What it found

Every answer below held for both the facet and the entrypoint.

| Question | Answer |
|---|---|
| Can the loaded code call back on an `RpcTarget` it was handed? | Yes. Three calls made three rows, and a second run answered `exists` three times |
| Are the calls back delivered while the object is inside `blockConcurrencyWhile`, in a request? | Yes |
| And inside the constructor's `blockConcurrencyWhile`, where a Mesh node's `onStart` runs? | Yes. The object was armed and aborted, and the request that constructed it again found four rows already written |
| Do other requests run between the calls back when the run is handed to `ctx.waitUntil`? | Yes. With ten calls 300 ms apart, requests 700 ms apart read 3, 6, 9 and 10 rows |
| What does the caller see when the loaded code throws? | An Error with the code's own `name` and `message`, and `remote: true`. The two writes made before the throw stayed |
| Can the loaded code reach the network? | No. `fetch` threw *"This worker is not permitted to access the internet via global functions like fetch()"* |

## What the calls cost

**A call back that writes costs about 20 ms when the loaded code awaits each one, and about 1 ms when it sends them together.** Round trips were timed from this Mac, on a fresh object per rep, warmed first, with the median of 7 reps less the median of a run of no calls (`scripts/time.mjs`, raw output in `results/time.txt`).

| Run | 10 calls | 100 calls |
|---|---|---|
| Each call awaited, every call writes (facet) | +207 ms | +2,048 ms |
| The same inside `blockConcurrencyWhile` | +153 ms | +2,063 ms |
| The same as an entrypoint | +165 ms | +1,703 ms |
| Each call awaited, every call only reads | +4 ms | +7 ms |
| All calls sent before any is awaited, every call writes | +20 ms | +108 ms |

- **The cost is in waiting for each write, not in the call.** A run whose calls only read costs under 0.1 ms a call. The likely cause is the output gate, which holds a call's answer until its write is confirmed, though this experiment did not isolate it.
- **A one-call run measured within the noise of the baseline,** which moved by tens of milliseconds between reps.
- **A first request to a new object, loading the module cold, took 380 to 530 ms** in all, over three objects.
- An earlier run of 1,000 awaited writes passed the probe's own 8 s limit with about 500 written, which is the same 16 to 20 ms a call.

## Called directly, 2026-11-25

**The same install code called in-process, on the same `RpcTarget`, costs about 0.2 ms a write, against about 17 ms through the facet.** A third arm, `kind=direct`, calls the very function the loaded module runs: HOOK_SOURCE is written from `run`'s own source. The same script timed it, and the facet again for comparison, in one session (`results/time-direct.txt`).

| Run | Facet, 100 calls | Direct, 100 calls |
|---|---|---|
| Each call awaited, every call writes | +1,701 ms | +25 ms |
| All calls sent before any is awaited, every call writes | +96 ms | +18 ms |
| Each call awaited, every call only reads | +13 ms | +2 ms |

- **Below about 10 calls, both arms measure within the baseline's noise.**
- **The facet's cost is the boundary, not the write.** Each answer the Star sends back to the facet waits for its write to be confirmed, while writes made in-process are confirmed once, with the response.
- **A throw arrives differently.** Called directly, the caller catches the original `TypeError` with no `remote` field. Through the facet it catches a copy carrying `remote: true`.

## What it means for the task

- C3 holds, for an install handed to `ctx.waitUntil` and for an app's `onStart` inside the constructor's block.
- Install code that awaits each `createNode` spends about 20 ms a node, so 100 nodes is 2 s, the span of a Client's `checking` retries. Sent together, or as one call that carries every node, the same 100 take about 0.1 s.

## A facet that spins, 2026-12-03

**A facet stuck in a synchronous loop holds the object that loaded it until the facet's CPU limit kills it.** This arm asks the question D26 left open in `tasks/archive/nebula-app-creates-its-nodes.md`: whether a hook that spins holds the Star. `mode=spin` loads a facet whose `spin()` is `for (;;) {}`, with `limits.cpuMs` or without, hands the call to `ctx.waitUntil` and races it against a 10 s `setTimeout`, as the Star runs a hook. `scripts/spin.mjs` then pings the object every 250 ms. Raw output is in `results/spin-*.txt`.

| `limits.cpuMs` | Reps | The object answered nothing for | How the spin ended |
|---|---|---|---|
| 1000 | 8 | 3.2 to 3.7 s | `Error: Worker exceeded CPU time limit.` |
| 200 | 6 | 2.3 to 2.5 s | the same |
| none | 2 | 34 to 35 s | the same |

- **Every rep held the object.** The request that started the spin, or the first ping after it, waited for the spin to end, and every ping after it answered in under 250 ms.
- **A third rep with no limit was still held when its 15 s window closed**, in `results/spin-none.txt`; the table counts the two with a 40 s window.
- **The 10 s `setTimeout` never fired.** With no limit the race settled on the CPU error at 34 s, so a timer in the object cannot end a spin, and only `limits.cpuMs` does.
- **The object was never reset.** An id set in its constructor was the same in every ping of a rep.
- **The error has `name: 'Error'` and no `remote` field.**
- **The time held is about 2.2 s more than the limit.** This arm did not find where the 2.2 s goes.

## Housekeeping

- The Worker `experiment-facet-callback` is deployed and waits for Larry's sweep of `experiment-*` Workers.
- It has no dependencies and is not in the root `workspaces` list: a `/live` sweep was running, so no root install was possible. It was deployed with `experiments/do-alarm-retry`'s wrangler, which `npm run deploy` here names.
