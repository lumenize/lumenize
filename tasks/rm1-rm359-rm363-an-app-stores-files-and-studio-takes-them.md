# An app stores files, and Studio's chat takes them

**Status:** Pass 1, design intent only, waiting for Larry's read. It builds rows RM1, RM359 and RM363 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md), before the first invite. Larry joined the three on 2026-12-19: a file given to Studio's chat is an attachment on its post, stored the way an app's own files are. § *Relationships* says what it follows and what waits for it.

## Conventions

Each list item carries an ID: `B` for a blocker in today's code, `DI` for an item of design intent, `C` for a checkable claim, `Q` for an open question and `D` for a decision. Each series is numbered in the order its items were raised, and a number is never reused. So D2 is the second decision made, wherever its row sits, and a gap is an item removed or answered. An answered `Q` becomes a `D` whose row says which `Q` it was.

## Objective

**A generated app stores the files its users give it, and Studio's chat takes a file that the model then reads or sees.**

Two examples, one for each half:

- **In an app.** Dana adds `cobbler.jpg`, a 4.8 MB photo from her phone, to an entry in her almanac. Her daughter can read the entry, so her page shows the photo. A neighbour who cannot read the entry gets nothing, even with the photo's address.
- **In Studio.** Jennifer clicks `+` in the chat's text box and picks `Chapter 13 - Lumenize Architecture.docx` and a screenshot. She posts "Build from this chapter. The header should look like this picture." The model's reply uses a fact only the chapter holds, and names what the picture shows. A week later a turn opens the same chapter again from that post.

## Context

These needs ask for this:

- **Jennifer's app cannot exist without photos.** An `Entry` in Gigi Kaizen holds one or more, and her book asks that a memory's original file is kept.
- **Her spec is a book.** [Its folder](https://drive.google.com/drive/folders/16kraZY-w6TVzVfJAJqTbStrdIoqOqVRV) holds fourteen chapters as `.docx` files, and eight of them carry a picture.
- **Much of what she has to say is about how the app looks.** She will want to show a page she likes, or a screenshot of what looks wrong.

These things in today's code stand in the way:

- **B1. The only file route serves in public.** `handlePictureUpload` and `servePicture` in `apps/nebula/src/profile-pictures.ts` store a profile picture under a random key, and whoever holds the key reads it. That is right for a public field and wrong for a photo with readers.
- **B2. An `<img>` carries no credential.** It sends no bearer token, and a scope host holds no cookie ([ADR-022](../docs/adr/022-every-session-lives-on-the-platform-host.md)). So a plain `src` cannot load a file that only some people may read.
- **B3. No resource names bytes.** A resource's value lives in its node's SQLite, where a row holds 2 MB at most. No platform type says "these bytes belong here".
- **B4. Studio's chat takes typed text only.** Its composer is a `<textarea>` in `apps/nebula-studio-ui/src/App.vue`, and `postUserMessage(content)` writes `{ chat, content }`.
- **B5. The loop sends the model text only.** `ChatMessage.content` in `apps/nebula/src/codegen-loop.ts` is a `string`, and `assembleCodegenPrompt` and `renderHistoryBundle` build strings.
- **B6. The model brings text into the workspace only by writing it out.** `write_file` takes the whole content as the model's output, so keeping a chapter would cost its length in output tokens and could change its words.
- **B7. The guidance says nothing about files.** Neither `apps/nebula/platform` nor `website/docs/nebula` mentions them, so the model would not give an app a photo field.

The sections that follow say what a file is, how its bytes move, and what the model does with one.

## Goals

- **A file has the readers of the node it is at, and no others.** That holds for someone who has its address. Today a stored picture is public (B1).
- **An app needs no storage of its own.** The model writes a field on a type and two calls, and no app has R2 configuration.
- **Bytes do not pass through a Durable Object on a page's path.** A page of forty photos must not keep a Star busy for forty downloads.
- **The original file is kept, as it was given.**
- **Jennifer gives Studio her book in one post.** The model reads it on that turn, and any later turn can open it again. Today she would paste each chapter (B4).
- **The model sees a picture.** Today it cannot (B5).
- **What the app's source needs reaches the workspace word for word.** Today that costs output tokens (B6).

## Relationships

- **After RM364**, the strict Content-Security-Policy. A page shows a file through a `blob:` address, so this task adds `blob:` to the policy's `img-src`.
- **After [rm54-generated-apps-are-pure-vapor.md](archive/rm54-generated-apps-are-pure-vapor.md), built 2026-12-20.** The docs this task adds teach a Vapor page.
- **Before RM360**, whose plan of stages is written from the documents under `docs/spec/`.
- **Before RM321**, in [rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md](rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md). It puts a picture into an app's source, and it can start from the attachment this task stores.

## Current state

Built already:

- **The platform bucket and its binding**, `BLOBS` in `apps/nebula/wrangler.jsonc`. Carried over. Files get a prefix of their own beside `profile-pictures/`.
- **The profile-picture routes.** Left as they are: a profile picture is public by design ([ADR-012](../docs/adr/012-global-profile-visibility.md)).
- **The platform types**, in `packages/resources/src/platform-types.ts`, with the ops a client may send for each in `PLATFORM_RESOURCE_TYPES`. Adapted: one type is added.
- **The `AI` binding.** Carried over. Its `toMarkdown` converts a `.docx` or a PDF to Markdown (Cloudflare's docs, *Markdown Conversion*, read 2026-12-19), so no new dependency is needed. Run on 2026-12-19 through the REST API, on a `.docx` built for the test: it returned the text, and `![a red rectangle]()` where the picture stood. So it keeps a picture's place and its description, and drops its bytes. A 6.4 MiB `.docx` converted too.
- **The default model reads pictures.** Cloudflare's page for DeepSeek V4.1 Flash 1214 lists vision, and Opus 5.5 on the alternate lane reads them too. Nothing here has sent either one a picture yet.
- **The chat's types**, `CHAT_MESSAGE_TYPES` in `apps/nebula/src/chat-constants.ts`. Adapted: `Message` gains an optional field.
- **The model's file tools and their path rule**, `assertModelPath` in `apps/nebula/src/galaxy.ts`. Carried over, and the new tool that writes into the workspace obeys the same rule.

Missing: what § *Goals* lists, each with the blocker it names.

## Design intent

### What a file is

- **DI1. A file is a resource of a platform type, `_File`.** Its value is `{ name: 'cobbler.jpg', type: 'image/jpeg', size: 4812207 }`. Its id is minted by the client, as every resource's is ([ADR-010](../docs/adr/010-random-opaque-keys.md)). It has history, a tombstone for a delete, and the claims it was written under, as every resource has. A picture's `_File` may also name a smaller copy of itself in `display`, which is a second `_File` (DI11).
- **DI2. A file's readers are the readers of the node it is at.** The orgTree's `read` at that node decides who gets its bytes, and its `write` decides who may store them ([ADR-025](../docs/adr/025-fine-grained-access-is-the-orgtree.md)). No second list says who may read a file.
- **DI3. Another resource names a file by its id** ([ADR-006](../docs/adr/006-resources-reference-by-id.md)). An app's type declares `photos: _File[]`, and its write shape is `string[]`. An app puts a file at the node of the entry that names it, so the two share readers.
- **DI4. A file's bytes are written once.** They are in the platform bucket at `files/{scope}/{fileId}`, such as `files/gigi.kaizen.dana/3f6c…`. A changed file is a new `_File`. A client may create a `_File` and delete it, and never update it.
- **C1. No client names an R2 key.** Every request for bytes names a file's id on its own host, and the key is built from the host's scope and that id.
- **C2. Adding `_File` changes no stored shape,** so this task's gate is `deploy`. Each app's ontology version moves at its next build, since the version covers the platform's declarations.

### How bytes move

- **DI5. The Worker moves bytes, and only after the file's node has said yes for the caller's claims.** A `PUT` or `GET` of `/files/{id}` on a host streams between the browser and R2 inside the Worker. The node's tree check comes first, and a ticket carries its answer. The page asks its node over the mesh, with its own claims, for tickets to a list of file ids. The node runs the tree's check and answers each allowed id with a signed ticket that lives a few minutes. A ticket names the scope, the id and the op, and for a write the declared `size`. The page sends it in a header, and the Worker checks the signature and wakes no node. So no address is a permission to read a file.
- **DI6. A file is stored in this order: the `_File`, then its bytes, then whatever names it.** A transaction creates the `_File`. The bytes follow. A second transaction writes the entry or the post. So a post never starts a turn before its attachments' bytes exist.
- **C3. A `_File` whose bytes never arrived harms nothing.** A `GET` for it answers `404`, and it can be deleted like any resource. Bytes cannot exist without a `_File`, because the `PUT` is refused for an id the node does not hold.
- **DI7. The `PUT` takes only what the `_File` declared.** The Worker refuses a body whose length differs from `size`, and one over 25 MiB (D4).
- **DI8. A served file cannot run as a page.** Every `GET` answers with `X-Content-Type-Options: nosniff`, a `Content-Security-Policy` of `sandbox`, and `Cache-Control: private, immutable`. An uploaded HTML or SVG file opened at its address therefore runs no script on a Star's host.
- **DI9. A page shows a file through a `blob:` address.** The platform's client fetches the bytes with the page's token and hands the page an object URL for `src`. This is what B2 leaves. The browser's cache keeps the bytes, so a second visit asks nobody.
- **DI10. A scope's files go when the scope is deleted.** Its teardown removes everything under `files/{scope}/`. A delete of one `_File` is a tombstone, and its bytes stay while the scope lives, as history does ([ADR-004](../docs/adr/004-snodgrass-temporal-resources.md)).

### In a generated app

- **DI11. The client gives a page two calls.** `resources.files.upload(file, { nodeId })` does DI6's first steps and resolves with the file's id once the bytes are stored. When the file is a picture wider or taller than about 1600 pixels, `upload` also draws a copy at that size in the browser, as Studio does for a profile picture today, and stores it as the `_File` that `display` names. `resources.files.url(id)` resolves with the address DI9 describes, for the display copy when there is one, and for the original when the page asks for it. The arrival turn of DI15 sends the model the display copy too. Each rejects with a typed Error when it did not do that ([ADR-026](../docs/adr/026-a-client-method-resolves-its-outcome-or-rejects.md)).
- **DI12. The docs teach the model the whole path once,** in a page under `website/docs/nebula`. The page declares a `_File[]` field and takes a file from an `<input type="file">`. It uploads the file, names its id in a transaction, and shows it in an `<img>`. Its example is checked by `@check-example`.

### In Studio's chat

- **DI13. A post names its files in `attachments`.** `Message` gains `attachments?: _File[]`. Each file is at the `messages` node, so everyone who reads the thread reads its files, a collaborator included.
- **DI14. The composer's `+` button takes files.** Each chosen file shows as a chip with its name. The post is sent once every file's bytes are stored. A posted message shows its attachments, a picture as a small image.
- **DI15. The turn that takes up a post gets its attachments in the prompt.** A picture rides the user message as an image. A document rides it as the Markdown `toMarkdown` returns, under the file's name and id. A text, Markdown or SVG file rides it as it is.
- **DI16. History carries an attachment's name, type and id, and never its bytes.** `renderHistoryBundle` adds one line for each. So every later turn knows the file exists, and sending a picture again on each turn costs nothing.
- **DI17. A tool opens an attachment on a later turn.** `read_attachment(id)` answers a document's Markdown, a text file as it is, or a picture as an image. The part that hands the model a picture is written to take any picture's bytes, since row RM376's repo folder uses it too. It runs under the claims of the post the turn took up, as every loop tool does.
- **DI18. A tool copies an attachment's text into the workspace.** `keep_attachment(id, path)` writes a document's Markdown, or a text or SVG file as it is, at a path `assertModelPath` allows. The model writes none of the words out. It refuses a picture, which RM321 will take.
- **DI19. The guidance says where a kept file goes.** A document the app is built from goes under `docs/spec/`, such as `docs/spec/chapter-13-lumenize-architecture.md`. An SVG icon goes under `src/assets/`. The model never edits a file under `docs/spec/`: what the conversation settles goes in `docs/vision.md`.
- **DI20. Both lanes send pictures.** `ChatMessage.content` carries text and image parts, and `apps/nebula/src/messages-api.ts` maps them for the alternate lane. No second model describes a picture for the first.
- **C4. The Galaxy reads an attachment's bytes itself for its model.** A turn is already running there, so that read holds no Durable Object awake that was not already working. DI5's rule about pages is not broken by it.
- **C5. The default model answers a question about a picture sent through our transport.** Cloudflare's page says it can. Nothing here has run it.

## Constraints

- [ADR-025](../docs/adr/025-fine-grained-access-is-the-orgtree.md): the orgTree is a node's one fine-grained control, so DI2 adds no check beside it.
- [ADR-023](../docs/adr/023-the-mesh-boundary-is-crossed-at-a-bridge.md): what a caller does on its own authority goes over the mesh with its claims. DI5's ticket follows it: the page asks its node over the mesh.
- [ADR-006](../docs/adr/006-resources-reference-by-id.md), [ADR-010](../docs/adr/010-random-opaque-keys.md) and [ADR-004](../docs/adr/004-snodgrass-temporal-resources.md), as DI1, DI3 and DI10 cite them.
- [ADR-024](../docs/adr/024-two-versions-keep-an-app-in-step.md): a platform type's fields are added only as optional, so `_File` starts with the fields it will keep.
- `critical.md`: no log line carries a token or a request's full URL, which covers a ticket.
- `security.md`: whose file it is comes from verified claims, never from the body or a header.
- `live.md`: each half gets a `/live` scenario with a real file, a real picture and the real model.

## Beyond this task

- **RM321 puts a picture into an app's source.** `keep_attachment` is where it lands: the same tool, taking a picture into `src/assets/`.
- **RM29's agent can read an entry's files** with the tool Studio's model uses.
- **RM366 copies resources between Stars.** A file's bytes are under its scope's prefix, so a copy of a `_File` copies its bytes too.
- **RM24's anonymous visitor reads a file at a node granted to `anyone`.** A ticket has to work for a caller who logged in nowhere.
- **RM26 compacts a long chat.** An attachment's line in history is part of what it shortens, and the file stays on its post.
- ⚠️ Design consideration: `BLOBS` never gets a public custom domain. Public R2 access serves any object by its key with no reader check, so a leaked key would expose a file for good.
- ⚠️ Design consideration: reading a Google Drive folder from its link would save Jennifer the download and the upload. It needs Google sign-in for a user-developer.
- ⚠️ Design consideration: if resource history moves to R2, it is the same bucket family, with a different kind of object.
- ⚠️ Design consideration: a paste or a drop into the composer could take the same path as the `+` button. A pasted screenshot is how most people would show what looks wrong.
- ⚠️ Design consideration: erasing a file's bytes for good, for someone who asks to be forgotten, is a different act from DI10's tombstone, and nothing here builds it.
- ⚠️ Design consideration: an iPhone's own photo format, HEIC, does not display in every browser. Which format a phone hands an `<input>` is unchecked. A browser that cannot draw a HEIC makes no display copy of one, and the page shows the original.

## Decisions

| ID | Decision | Rejected alternative, and why |
|---|---|---|
| D1 | A ticket in a header carries the node's answer to the Worker, for reads and uploads, and the Worker streams the bytes (was Q1; Larry, 2026-12-20). Lumenize's future is enterprise apps, so a file is checked the way Slack checks one: a credential on every fetch. | **A `@rawRpc` question on each request:** it wakes the node for every file, and ADR-023 keeps `@rawRpc` for an operation no client may call. **R2 presigned URLs,** as Instagram and Discord serve pictures: the address is the permission until it expires, the response headers are R2's, and a size limit would rest on R2 refusing a body that differs from a signed length, which is unchecked. **A public address that is hard to guess,** as a Google Photos shared link is: it cannot be withdrawn, and Discord and Trello both moved off it. |
| D2 | A picture gets a smaller display copy, made in the browser at upload and stored as a second `_File` (was Q2; Larry, 2026-12-20). A page of twenty phone photos is about 100 MB of originals. | **Originals only:** the first pre-alpha app is the photo-heavy one, and every built app would inherit the slow page. **Cloudflare's image resizing at read time:** a paid product with its own addresses, and whether it fits behind D1's ticket is unchecked. It can replace the copy later without changing what a page calls. |
| D3 | The model asks for a picture that a `.docx` held, and nothing pulls pictures out of a document (was Q5; Larry, 2026-12-20). `toMarkdown` leaves `![description]()` where a picture stood (§ *Current state*), and the loop's guidance tells the model to name the missing picture and ask for it. Jennifer's chapters reach Studio as Markdown with picture files, through [roadmap-pre-alpha.md](roadmap-pre-alpha.md), row RM376. | **Reading the pictures out of the `.docx`,** which is a zip file: it serves one format, and the documents that need it are moving to a repo. |
| D4 | The largest file is 25 MiB, held as one constant (was Q4; Larry, 2026-12-20). It takes a phone's photo, which is about 5 MB, and any document a person attaches to a chat. A document also has to be within what `toMarkdown` takes: its REST API converted a 6.4 MiB `.docx` on 2026-12-19, and its upper limit is not found. | **100 MiB,** the most a Worker takes in one request on this plan: it lets a video through, and nothing here shows or converts one. |
| D5 | The type's name is `_File` (was Q3; Larry, 2026-12-20). The browser's own `File` has the same `name`, `type` and `size`, and a user-developer says "file". | **`_Blob`** names how the bytes are stored, and a browser `Blob` has no `name`. **`_Media`** leaves out a document. **`_Attachment`** fits a chat post and not a profile photo. |

## Open questions

None. Each question raised is now a row in § *Decisions*.
