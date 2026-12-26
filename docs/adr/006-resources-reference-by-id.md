# ADR-006: Resources Reference Each Other by Id (Relationships Are Separate Ops, Never Embedded)

**Date**: 2026-06-15
**Status**: Accepted
**Deciders**: Larry
**Evidence**: `packages/ts-runtime-parser-validator/src/extract-type-metadata.ts` (`writeShapeTypeDefinitions` — relationship refs rewritten to `string` / `string[]`), `apps/nebula/src/ontology-compile.ts` (`compileOntologyVersion`), `packages/ts-runtime-parser-validator/src/generate-parse-module.ts` (`__enrichRelationshipErrors` — the loud warning), `packages/resources/src/snapshots.ts` (`transaction` = atomic multi-op), ADR-010 (random opaque keys — client-minted UUIDs), ADR-004 (per-resource snapshot sequences)

## Context

The ontology lets a field's declared type be another ontology type — `owner: User`, `self?: RichResource`, `members: User[]`. At the value level that admits two readings: **embed** the referenced resource as a nested object, or **reference** it by id.

A fresh contributor — or a fresh LLM session — reaches for embedding, because the JSON-document mental model says "nest the child inside the parent." That is exactly what happened: a test embedded a cyclic object into a relationship field and the validator's by-id rejection looked like a structured-clone / typia bug. It was neither.

Three existing commitments constrain the answer:

- **No server-generated ids.** Entity ids are client-supplied UUIDs, never minted by the server.
- **ADR-004 — each resource is its own independently-versioned snapshot sequence.** A nested sub-object is not a resource; it has no history of its own.
- **References can cross Stars.** A relationship target may live in a different Resources DO entirely.

## Decision

**A field typed as a reference to another ontology type is a *relationship*, expressed by id (foreign key). Resources are never embedded inside one another. Related resources are created and updated as separate ops within one atomic transaction; the client supplies every id and wires the foreign keys.**

- The ontology **write shape** rewrites relationship refs to `string` / `string[]` — the id form the wire and storage use. Validation enforces it: a reference field accepts an id string (or array of id strings), not an object.
- **A reference names the id alone when it means the resource as it is now, and the id with `validFrom` when it means the version something was done on.** `{ id, validFrom }` is a snapshot's whole key (ADR-004). `Message.chat` names its chat by id, since a message belongs to its chat whatever happens to either. A turn's tool call names the person's message it acted for as `messageSnapshot: { id, validFrom }`, so an edit to that message afterwards cannot change which version the call says it acted on. A reference meaning the version current at some moment names neither: it finds that version from the snapshots' `validFrom` and `validTo`.
- **Nesting is reserved for composition *within* a single resource.** Inline object/array fields (`address: { city: string }`) are part of that one resource's value and its single snapshot. A resource's value round-trips the full structured-clone space — `Map`, `Date`, cycles, aliased sub-objects (ADR-002) — but that richness lives *inside* one value; it does not reach *across* resource references, which are always ids.
- **A transaction is a map of independent ops that commit atomically** (one `validFrom`, and a repeat is recognized — ADR-005). "Create a parent and its children together" is N ops in one `transaction(...)` call, each with a client-supplied UUID and reference fields pointing at sibling ids.
- **Embedding an object where an id belongs is a loud, actionable error** — the generated validator names the field and target type and says "reference by id," rather than emitting a bare `expected "(string | undefined)"`.

## Alternatives considered

| Approach | Why rejected |
|---|---|
| Server decomposes a nested parent-child object into resources + FKs | Forces server-generated child ids (banned); reintroduces the embed-vs-reference ambiguity we now reject loudly; and it would only fan out into the same per-resource snapshot sequences the client can address explicitly. Convenience bought with three violations. |
| Embed related resources as nested values (document-DB style) | Breaks ADR-004 independent historization — a sub-object isn't its own snapshot sequence; can't span Stars; and duplicates a shared resource at every reference site. |
| Keep it implicit (no contract, no warning) | Relitigation-by-default: every fresh session re-proposes embedding. The bare typia error gives no hint why. |

## Consequences

### Positive
- **One model across wire, storage, and client.** Each resource is a row / snapshot sequence; relationships are FK columns; the client's mental model matches storage exactly.
- Respects ADR-010 (random opaque keys) and ADR-004 independent historization, and composes with ADR-005 atomic+idempotent transactions.
- **Cross-Star references work** — an id is just a string, eventually-consistent, never an embedded object.
- The loud warning teaches the contract at the point of violation, so the footgun self-corrects (Nebula "no foot-guns" principle).

### Negative / open
- **More work for the client** — generate ids, wire FKs, send N ops. Mitigated: the client supplies ids regardless, and explicit structure is easier for an LLM to reason about and inspect than server-side magic.
- **Referential integrity is NOT enforced today.** Validation checks only that a reference is a well-formed id string; a dangling / nonexistent id is accepted. Whether to enforce "the referenced resource exists, or is created in the same transaction" is a **deferred decision, scoped to intra-Star same-transaction FKs** — cross-Star references are ids that can't be checked at write time and stay eventually-consistent. Tracked in `tasks/roadmap-backlog.md`.
- **A whole-key reference is an inline object today, not a typed relationship.** The validator checks its shape, `{ id: string; validFrom: string }`, and not what it names, as it does for an id.
