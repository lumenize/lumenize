# A facet dropped while its object's container is being destroyed

Run on 2026-12-23, on a local `wrangler dev` with `workerd` 1.20261001.1 and Docker Desktop. The code it shows runs only on a local stack, so there was nothing to deploy.

**The question:** why did a Galaxy's turn sometimes end on `internal error; reference = …` with `durableObjectReset: true`, as it asked for the facet that checks a tool's arguments? It was seen three times, on 2026-12-18 and twice on 2026-12-23.

**The answer:** a local `workerd` breaks an object's container client for good when it drops one of the object's facets at the wrong moment. From then on the object starts no facet and no container until it restarts.

## What was run

An object starts its container, uses a facet once and leaves it idle. It destroys the container at `destroyAt`, asks for the facet again at 10.5 s and then starts another container.

| `destroyAt` | The facet began while the container ran | The container was gone at | The facet again | The next container |
|---|---|---|---|---|
| 6.0 s | yes | 6.6 s | ok | runs |
| 9.4 s | no | 10.0 s | ok | runs |
| 9.4 s | yes | 10.9 s | **`internal error`** | **`internal error`** |
| 9.7 s | yes | 11.7 s | **`internal error`** | **`internal error`** |
| 9.4 s | yes, and let go before the destroy | 10.1 s | ok | runs |
| 9.7 s | yes, and let go before the destroy | 11.7 s | ok | runs |

An earlier run kept asking for the facet for two seconds after the first failure, and every call failed. So asking again does not help.

## Why

Each step was read in `workerd`'s source at v1.20261001.1, and the runs above agree with it.

1. **A facet of an object with a container gets a container client too,** the one its object has. As the facet starts, it asks whether the container runs. If it does, the facet also waits for it to end, as `monitor()` does.
2. **The client's calls wait for one another** (`ContainerClient::getRpcTurn`). Each hands on its turn when it is done. A call that is cancelled while it waits for its turn never does, and every later call then fails.
3. **A container that is being destroyed has the turn.** Once it stops, the facet's `monitor()` queues behind it.
4. **`workerd` drops a facet after ten idle seconds,** which cancels its calls. When that falls between step 3 and the end of the `destroy`, the queue is broken.

`workerd` logs the reason: `broken.constructorFailed; … PromiseFulfiller was destroyed without fulfilling the promise.` `wrangler dev` shows none of it, not even in its debug log. To see it, point `MINIFLARE_WORKERD_PATH` at a script that runs the real binary and copies what it prints to a file.

## What we do about it

The Galaxy lets its validators' facets go just before it destroys the build box (`#releaseValidators` in `apps/nebula/src/galaxy.ts`). Each starts again at its next call. On a local stack that call waits for the `destroy` to end, which took up to 3.5 s here.

**When to delete that:** `workerd`'s `main` has a new container client, in Rust. After a toolchain bump, run this again:

```sh
cd experiments/facet-dropped-with-its-box && npx wrangler dev --port 8977
curl 'localhost:8977/?destroyAt=9400'            # broken: the last two lines say "internal error"
curl 'localhost:8977/?destroyAt=9400&letGo=1'    # what the Galaxy does
```

If the first prints `ok` and `running=true` on several runs, and at `destroyAt=9700` too, the workaround can go.
