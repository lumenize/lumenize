# A tenant Star runs the app its user-developer published

**Status:** a stub, written 2026-12-17 at Larry's request. It holds an objective and the references a Pass 1 starts from, and no design yet. It is rows RM4, RM5 and RM321 of [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md), which land together. Those sections stay the authority until `/write-task` writes this file's Pass 1. Jennifer needs it to show her app to anyone.

## Objective

**A user-developer publishes, and every tenant Star of the app then runs what the app's `.dev` Star runs.** That is the same build, its validator and its ontology version, with the files Studio took into its source.

Jennifer adds `dueDate?: string` to `Deal` in `.dev` and publishes. Her tenant Star at `tenant1.crm.acme.lumenize.dev` then serves the new build, and every `Deal` stored there still fits the new types.

| | Today | After a publish |
|---|---|---|
| A tenant Star's page | answers 404 | serves the build `.dev` serves, copied once to `/dist-prod/` for every tenant Star |
| A tenant Star's ontology | none: its tree holds only its root, stamped with no version | the published version, with that version's `onNewOntologyVersion` hook run |
| An image a user-developer gives Studio | has no way into the app | is a file under `src/assets/`, and ships with the build |
| A type change that stored data does not fit | nothing checks it | the publish refuses it, and Studio's agent offers an expand, or a backfill first |

## References

**The roadmap sections this file absorbs.** Each stays the authority until Pass 1:

- [roadmap-pre-alpha-fast-follow.md](roadmap-pre-alpha-fast-follow.md) § *RM4: The prod ontology install path* — expand and contract, the check at publish, what `publish()` records, and how a built app outlives a platform change.
- The same file, § *RM5: The published tier serves one `dist` to every tenant Star* — the copy to `/dist-prod/`, and how a page learns its build is stale.
- The same file, § *RM321: Studio takes files into an app's source* — Jennifer's curated templates and photos, shipped with the app.

**Commitments:**

- [ADR-024](../docs/adr/024-two-versions-keep-an-app-in-step.md) — an app has two versions, and a publish promotes the build whole.
- [ADR-001](../docs/adr/001-typescript-as-schema.md) — the types are the schema, so the check at publish can ask the type checker.
- [ADR-021](../docs/adr/021-every-scope-has-its-own-host.md) — a tenant Star's host. Custom domains are in its § *Deliberately open*.
- [ADR-005](../docs/adr/005-optimistic-concurrency.md) — a write carried across a reload names the moment it worked from, so a resend that already landed is told it committed.

**Built work it starts from:**

- [archive/nebula-build-reaches-every-studio.md](archive/nebula-build-reaches-every-studio.md) — `/dist-dev/` sits outside `/workspace`. RM5's stale-build check and RM4's reload carry moved out of this file.
- [archive/nebula-app-creates-its-nodes.md](archive/nebula-app-creates-its-nodes.md) — the `onNewOntologyVersion` hook, which `.dev` runs at each landing through `installOntologyVersion`.

**Code today:**

- `#serveBuiltApp` in `apps/nebula/src/galaxy.ts` answers a tenant Star's page with 404.
- `getCurrentOntology()` in the same file, and `onOntologyPulled` in `packages/resources/src/resources.ts`, carry a Star's lazy pull of the version it lacks.
- `apps/nebula/src/serve.ts` gives image files their content types, and answers a hashed file as immutable.
- `apps/nebula/src/profile-pictures.ts` holds the one upload path that checks an image's bytes. It writes to the `BLOBS` bucket, not to an app's source.

**Work beside it:**

- [roadmap-agent-generalization.md](roadmap-agent-generalization.md) § *RM30: The agent writes code that runs in a Dynamic Worker* — where a backfill script runs.
- [roadmap-after-agent-generalization.md](roadmap-after-agent-generalization.md) § *RM27: Retiring the code that writes an old platform shape* — the contract step for a platform type.
- [roadmap-mesh-1-alpha.md](roadmap-mesh-1-alpha.md) § *RM43: Durable calls* — the outbox that RM4's reload carry must not resend alongside.
- [on-hold/mesh-call-durable.md](on-hold/mesh-call-durable.md) § *Findings from the reload detour* — why the outbox alone cannot carry a reload.
- [reference/dev-flows.md](reference/dev-flows.md) § *Findings — Cloudflare Artifacts* — a git remote for an app's history, off this file's critical path.
- [icebox/ontology-history-file.md](icebox/ontology-history-file.md) — the history file RM4 replaced.
- [roadmap-backlog.md](roadmap-backlog.md) § *Other Nebula backlog*, row RM31 — migration by the user-developer's own code, which expand and contract replaced.
- [roadmap-pre-alpha.md](roadmap-pre-alpha.md) § *RM1: User-app media storage (photos/blobs)* — an end user's own photos, which are not this file's.
- [rm24-anonymous-visitors-read-what-anyone-may.md](rm24-anonymous-visitors-read-what-anyone-may.md) — what a visitor who never logs in reads on a published tenant Star.

**Jennifer's spec:** [the Gigi Kaizen folder](https://drive.google.com/drive/folders/1hDlLs-dY6OLMp9o0q0YGoLzVGD4lwRib), chapter 8 on photography, chapter 12 on the product and chapter 13 on what it asks of us.
