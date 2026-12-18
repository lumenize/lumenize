/**
 * The server's copies, for an engine harness over a scripted server. A host's `conflict` or
 * `deleted` refusal names the resource alone, and the engine asks its `serverCopies` hook for the copy.
 * A script still writes that copy beside the refusal, `snapshot` on a conflict and `tombstone` on a
 * deleted, so one line shows what the server held. `split` takes each copy off the answer, since
 * the host sends none, and `serverCopies` hands it to the engine, as the Client's batch would.
 */
import type {
  RefusedResource,
  ServerBatchResponse,
  ServerCopy,
} from '../../../../packages/resources/src/frontend/conflict-outcome';

export function scriptedCopies() {
  const copies = new Map<string, ServerCopy>();
  const asked: RefusedResource[][] = [];
  return {
    /** The batch's answer with each copy taken off, positionally against `rids`. */
    split(response: ServerBatchResponse, rids: string[]): ServerBatchResponse {
      if (!('resources' in response)) return response;
      return {
        resources: response.resources.map((r, i) => {
          const { snapshot, tombstone, ...rest } = r as typeof r & { snapshot?: ServerCopy; tombstone?: ServerCopy };
          const copy = snapshot ?? tombstone;
          if (copy) copies.set(rids[i]!, copy);
          return rest as typeof r;
        }),
      };
    },
    /** The engine's hook: the copy the script wrote for each refused resource, and none for a
     *  resource it wrote none for. */
    serverCopies: async (refused: RefusedResource[]): Promise<Map<string, ServerCopy>> => {
      asked.push(refused);
      const answer = new Map<string, ServerCopy>();
      for (const { rid } of refused) {
        const copy = copies.get(rid);
        if (copy) answer.set(rid, copy);
      }
      return answer;
    },
    /** What the engine asked the hook for, one list per call. */
    asked,
  };
}
