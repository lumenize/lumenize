# An app stores files, and Studio's chat takes them

**Status:** Pass 1, design intent only, waiting for Larry's read. It builds rows RM1, RM359 and RM363 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md), before the first invite. Larry joined the three on 2026-12-19: a file given to Studio's chat is an attachment on its post, stored the way an app's own files are. § *Relationships* says what it follows and what waits for it.

## Conventions

Each list item carries an ID: `B` for a blocker in today's code, `DI` for an item of design intent, `C` for a checkable claim, `Q` for an open question and `D` for a decision. Each series is numbered in the order its items were raised, and a number is never reused. So D2 is the second decision made, wherever its row sits, and a gap is an item removed or answered. An answered `Q` becomes a `D` whose row says which `Q` it was.

## Objective

**Studio's chat takes the files a user-developer gives it. A generated app takes its users' files too, and stores them the same way.**

One rule serves both. A file's bytes are stored in the platform's R2 bucket, and the file is recorded inside a resource, such as a journal entry or a chat post. Whoever may read that resource may get the file, and nobody else may.

In Studio:

1. **The user-developer clicks `+` in the chat's text box and picks files, or drops them on it, or pastes one into it.** They are documents, such as a `.docx`, or pictures.
2. **They post, and each file is stored when the message is posted.** It is kept as the post's text is kept, as part of the chat's history. Everyone who may read the chat may open it.
3. **The model reads each document and sees each picture,** on the turn that takes up the post.
4. **The model copies into the app's workspace what the app's source needs,** such as a chapter of a spec into `docs/spec/`. A file it does not copy stays with the post only.
5. **The model can open the file from the post again on any later turn.** The chat's history gives it each file's name.

Similarly, in a generated app:

1. **A user picks or drops a file in a page of the app,** such as a photo for a journal entry.
2. **The page uploads it,** and records the file in the entry.
3. **The page shows the photo to anyone who may read the entry.** Anyone else gets nothing, even with the file's address.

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

§ *Objective* says what happens. These are the properties it has to have while doing it:

- **An app sets up no storage.** Its model declares a field that holds files, and its page calls one function to upload a file and uses one component to show it. No app has a bucket or a key of its own.
- **A page full of photos does not keep the app's Durable Object busy.** The Worker carries the bytes between the browser and R2. The Durable Object says who may read each file, once for the page's whole list, before any download starts.
- **The file a user gave is kept exactly as given.** A page shows a smaller copy of a large photo, and the original is still there to download.
- **What the model copies into the workspace arrives word for word.** A tool copies it, so the model writes none of it out. Today the model would write the whole chapter out again, which costs output tokens and can change the words (B6).
- **A file costs the model's context only when the model opens it.** The chat's history carries a file's name and id and never its content.

## Relationships

- **After RM364**, the strict Content-Security-Policy. It shipped on 2026-12-20. A page shows a file through a `blob:` address, and the policy's `img-src` already allows `blob:` on every page, so this task changes nothing in it.
- **After [rm54-generated-apps-are-pure-vapor.md](archive/rm54-generated-apps-are-pure-vapor.md), built 2026-12-20.** The docs this task adds teach a Vapor page.
- **Before RM360**, whose plan of stages is written from the documents under `docs/spec/`.
- **Before RM321**, in [rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md](rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md). It puts a picture into an app's source, and it can start from the attachment this task stores.

## Current state

Built already:

- **The platform bucket and its binding**, `BLOBS` in `apps/nebula/wrangler.jsonc`. Carried over. Files get a prefix of their own beside `profile-pictures/`.
- **The profile-picture routes.** Left as they are: a profile picture is public by design ([ADR-012](../docs/adr/012-global-profile-visibility.md)).
- **The platform types**, in `packages/resources/src/platform-types.ts`, with the ops a client may send for each in `PLATFORM_RESOURCE_TYPES`. Adapted: one declaration is added, `_File`, which is a value and no resource type.
- **The `AI` binding.** Carried over. Its `toMarkdown` converts a `.docx` or a PDF to Markdown (Cloudflare's docs, *Markdown Conversion*, read 2026-12-19), so no new dependency is needed. Run on 2026-12-19 through the REST API, on a `.docx` built for the test: it returned the text, and `![a red rectangle]()` where the picture stood. So it keeps a picture's place and its description, and drops its bytes. A 6.4 MiB `.docx` converted too.
- **The default model reads pictures.** Cloudflare's page for DeepSeek V4.1 Flash 1214 lists vision, and Opus 5.5 on the alternate lane reads them too. Nothing here has sent either one a picture yet.
- **The chat's types**, `CHAT_MESSAGE_TYPES` in `apps/nebula/src/chat-constants.ts`. Adapted: `Message` gains an optional field.
- **The model's file tools and their path rule**, `assertModelPath` in `apps/nebula/src/galaxy.ts`. Carried over, and the new tool that writes into the workspace obeys the same rule.

Missing: what § *Objective* describes, and the blockers § *Context* names stand in its way.

## Design intent

### What a file is

- **DI1. A file is a value inside the resource that names it.** The platform declares `_File`. Example: `{ id: '3f6c…', name: 'cobbler.jpg', type: 'image/jpeg', size: 4812207 }`. A resource composes with it. Example: `Post: { message: string, photos: _File[] }`. The page mints the id ([ADR-010](../docs/adr/010-random-opaque-keys.md)). The type is a mime type. A picture's `_File` may also hold a smaller copy of itself in `display`, which is the thumbnail's own `id`, `type` and `size`, but not `name` (DI11). `_File` is a value and no resource type, so the field holds the file whole, and [ADR-006](../docs/adr/006-resources-reference-by-id.md)'s rule about references does not apply to it (C6).
- **DI2. A file's permissions are the permissions of the orgTree node for the resource.** The orgTree's `read` at that resource's node decides who gets the bytes, and `write` at a node decides who may store bytes for a resource there ([ADR-025](../docs/adr/025-fine-grained-access-is-the-orgtree.md)).
- **DI4. A file's bytes are written once, at a key the Worker builds.** The key is `files/{scope}/{fileId}`, such as `files/gigi.kaizen.dana/3f6c…`. The Worker builds it from the host's scope and the id in the request, so a request names only an id. The Worker refuses a `PUT` for an id that already holds bytes. R2 itself would take the second write, and the refusal is ours, for these reasons. A person who may `write` anywhere in the scope could otherwise replace a file in an entry they cannot write. An earlier version of the owner holds the same id, and its picture would change too, which [ADR-004](../docs/adr/004-snodgrass-temporal-resources.md) rules out. A browser keeps a file's bytes without asking again (DI8). A changed file is a new `_File` with a new id.
- **C2. Adding `_File` changes no stored shape,** so this task's gate is `deploy`. Each app's ontology version moves at its next build, since the version covers the platform's declarations.
- **C6. A resource type can hold a value of another declared type whole.** A field typed as an `interface` is a reference to a resource, and stores an id. A field typed as a `type` alias of an object stores the object itself, as `_ActLink` in `platform-types.ts` is stored today. So `_File` is declared as a `type` alias. Read in `extractTypeMetadata` in `packages/ts-runtime-parser-validator/src/extract-type-metadata.ts` on 2026-12-20, and not run. An array such as `_File[]` reads the same way there: it is no reference, so it is stored whole. A query compares on no array field of any type, so no query filters on `photos`. If it is false, the fix is general: any app's type can compose with a value type, and `_File` uses that.

### How bytes move

- **DI5. The Worker moves bytes, and only after the page's node has said yes for the caller's claims.** A `PUT` or `GET` of `/files/{id}` on a host streams between the browser and R2 inside the Worker. The node's tree check comes first, and a ticket carries its answer. The page asks its node over the mesh, with its own claims, for tickets. The page sends each ticket in a header, and the Worker checks the signature and wakes no node. So no address is a permission to read a file.
- **DI23. A mesh node signs a ticket to read for a file a resource holds, and a ticket to store for an orgTree node the caller may write at.** A request to read names a resource and a file's id. The node reads the resource as the caller, and signs when the resource's latest version holds that file. A request to store names an orgTree node, a new id and the size, and the mesh node signs when the caller may `write` there. A ticket names the scope, the id and the op, and for a store the `size`. It lives a few minutes. The node signs it itself, with the key pair that signs access tokens, which every node and the Worker already hold. It asks nobody. A ticket carries a type of its own, so it never passes as an access token.

  Reading, for a page that shows 40 photos. The mesh node is the Star for an app and the Galaxy for Studio's chat:

  ```mermaid
  sequenceDiagram
      participant P as Page
      participant N as Mesh node
      participant W as Worker
      participant R as R2
      P->>N: over its open socket, with its claims: tickets to read these 40 files, each named with its entry
      Note over N: reads each entry as the caller, finds the file in it, then signs
      N-->>P: a signed ticket for each file it allows
      P->>W: fetch GET /files/{id}, ticket in a header
      Note over W: checks the ticket's signature, wakes no node
      W->>R: get files/{scope}/{id}
      R-->>W: bytes
      W-->>P: bytes, streamed
      Note over P: makes a blob address from the bytes and sets it as the img src
  ```

  Storing one file. The bytes go through the Worker here too, never straight from the page to R2:

  ```mermaid
  sequenceDiagram
      participant P as Page
      participant N as Mesh node
      participant W as Worker
      participant R as R2
      P->>N: a ticket to store a new id of this size, for a resource at this orgTree node
      Note over N: the orgTree's write check at that node
      N-->>P: a signed ticket that names the id and its size
      P->>W: fetch PUT /files/{id}, ticket in a header, the bytes as the body
      Note over W: checks the signature, and the body's length against the size
      W->>R: put files/{scope}/{id}, refused when the id already holds bytes
      R-->>W: stored
      W-->>P: 201
      P->>N: transaction: write the entry or the post, whose value holds the file
  ```
- **DI6. A file is stored in this order: its bytes, then the resource that holds it.** One transaction writes the entry or the post, once the bytes are stored. So no resource ever holds a file whose bytes are missing, and a post never starts a turn before its attachments' bytes exist.
- **C3. Bytes that no resource holds harm nothing.** A page that closed between its `PUT` and its transaction leaves them. So does a caller whose `write` was taken away in between: the transaction checks `write` itself and refuses. Nobody gets a ticket to read them, since the node signs a read only for a file a resource holds. They cost their storage until DI10's teardown.
- **DI7. The `PUT` takes only what its ticket declared.** The Worker refuses a body whose length differs from the ticket's `size`, and the node signs no ticket for a size over 25 MiB (D4).
- **DI8. A served file cannot run as a page.** Every `GET` answers with `X-Content-Type-Options: nosniff`, a `Content-Security-Policy` of `sandbox`, and `Cache-Control: private, max-age=31536000, immutable`. An uploaded HTML or SVG file opened at its address therefore runs no script on a Star's host.
- **DI9. A page shows a file through a `blob:` address.** The platform's client fetches the bytes with a ticket and hands the page an object URL for `src`. This is what B2 leaves. The browser's own cache keeps the bytes, since they never change under an id (DI4). The client looks there first, and asks its node for a ticket only when the cache has nothing (C7).
- **C7. A cached file is read with no ticket.** A `fetch` with `cache: 'only-if-cached'` answers from the browser's cache, which keys on the address and not on the ticket's header. That mode needs a same-origin request, and `/files/{id}` is on the page's own host. Not run. A person whose `read` was taken away keeps what their browser already holds, as with any page they saw.
- **DI10. A scope's files go when the scope is deleted.** Its teardown removes everything under `files/{scope}/`. A file taken out of its owner, or whose owner is deleted, keeps its bytes while the scope lives, since an earlier version of the owner still holds it ([ADR-004](../docs/adr/004-snodgrass-temporal-resources.md)). Deleting a scope is built: `ScopedMeshDO.teardownScope` wipes a node's storage, after a hook for what the node holds outside it. The files go in that hook.

### In a generated app

- **DI11. One call stores a file.** `resources.files.upload(file, { nodeId })` stores the bytes and resolves with the `_File` value, which the page writes into its entry. The value is plain data and exists only once the bytes are stored. So the page writes it either way a page writes anything: in a `transaction`, or by assigning it into the store, whose own debounced write carries it. Example: `entry.photos.push(await resources.files.upload(file, { nodeId }))`. When the file is a picture wider or taller than about 1600 pixels, `upload` also draws a copy at that size in the browser, as Studio does for a profile picture today. It stores the copy's bytes under a second id, which the value's `display` holds. It rejects with a typed Error when it stored nothing ([ADR-026](../docs/adr/026-a-client-method-resolves-its-outcome-or-rejects.md)).
- **DI24. One call gives a file's address.** `resources.files.url(resourceId, file)` resolves with the address DI9 describes, for the display copy when there is one, and for the original when the page asks for it. The arrival turn of DI15 sends the model the display copy too. Calls to `url` made in the same tick share one request for tickets, so a list of forty photos asks its node once. It rejects with a typed Error when the caller may not read the file.
- **DI12. The docs teach the model the whole path once,** in a page under `website/docs/nebula`. The page declares a `_File[]` field and takes a file from an `<input type="file">`. It uploads the file, writes the value it gets back into the entry in a transaction, and shows it with `FileImage` (DI21). Its example is checked by `@check-example`.
- **DI21. A component shows a picture, so no app writes that code.** `@lumenize/ui` gains `FileImage`, beside `Modal` and `ToastList`: `<FileImage :resource="entry.id" :file="photo" alt="Cobbler" />`. It calls `url` for its one file and binds the answer to an `<img>`. It asks only once it is near the viewport, since a `blob:` address gets none of the browser's own lazy loading. It releases the address when it leaves the page, which frees memory and leaves the browser's cache as it was. Forty of them in one list still ask the node once, because of DI24's shared request. Studio's chat shows an attachment with the same component.

### In Studio's chat

- **DI13. A post holds its files in `attachments`.** `Message` gains `attachments?: _File[]`. Everyone who reads the post reads its files, a collaborator included.
- **DI14. The composer's `+` button takes files.** Dropping files on the text box does the same, and so does pasting one into it, such as a screenshot from the clipboard. Each chosen file shows as a chip with its name. The post is sent once every file's bytes are stored. A posted message shows its attachments, a picture as a small image.
- **DI22. The chat's text box is a component, so an app's own chat takes files the same way.** `@lumenize/ui` gains `MessageInput`: `<MessageInput :node-id="chatNodeId" @send="post" />`. It holds everything DI14 describes. It uploads each file through DI11's `upload` to the node it is given. It emits `send` with the text and each stored file's `_File` value once every file's bytes are stored, and the caller writes the post. Studio's chat uses it in place of the `<textarea>` in `App.vue`. The chat every app includes (`tasks/roadmap-pre-alpha.md`, row RM29) is its second caller. The list of posts above the text box stays with each caller, since that row's design decides what an app's chat shows.
- **DI15. The turn that takes up a post gets its attachments in the prompt.** A picture rides the user message as an image. A document rides it as the Markdown `toMarkdown` returns, under the file's name and id. A text, Markdown or SVG file rides it as it is.
- **DI16. History carries an attachment's name, type and id, and never its bytes.** `renderHistoryBundle` adds one line for each. So every later turn knows the file exists, and sending a picture again on each turn costs nothing. The line stays true for good, since a file's bytes never change under its id (DI4).
- **DI17. A tool opens an attachment on a later turn.** `read_attachment(id)` answers a document's Markdown, a text file as it is, or a picture as an image. The Galaxy finds the file among the thread's posts, which it has already read for the history. The part that hands the model a picture is written to take any picture's bytes, since row RM376's repo folder uses it too. It runs under the claims of the post the turn took up, as every loop tool does.
- **DI18. A tool copies an attachment's text into the workspace.** `keep_attachment(id, path)` writes a document's Markdown, or a text or SVG file as it is, at a path `assertModelPath` allows. The model writes none of the words out. It refuses a picture, which RM321 will take. Each of the loop's file tools is a thin wrapper over a method, so code the model writes can call the same method once the loop runs such code (`tasks/roadmap-agent-generalization.md`, row RM30).
- **DI19. The guidance says where a kept file goes.** A document the app is built from goes under `docs/spec/`, such as `docs/spec/chapter-13-lumenize-architecture.md`. An SVG icon goes under `src/assets/`. The copy in the workspace is the source of truth from then on, and the attachment was only its starting point. So the model edits a file under `docs/spec/` as the conversation settles things.
- **DI20. Both lanes send pictures.** `ChatMessage.content` carries text and image parts, and `apps/nebula/src/messages-api.ts` maps them for the alternate lane. No second model describes a picture for the first.
- **C4. The Galaxy reads an attachment's bytes itself for its model.** A turn is already running there, so that read holds no Durable Object awake that was not already working. DI5's rule about pages is not broken by it.
- **C5. The default model, DeepSeek V4.1 Flash 1214, answers a question about a picture sent through our transport.** Cloudflare's page says it can. Nothing here has run it.

## Constraints

- [ADR-025](../docs/adr/025-fine-grained-access-is-the-orgtree.md): the orgTree is a node's one fine-grained control, so DI2 adds no check beside it.
- [ADR-023](../docs/adr/023-the-mesh-boundary-is-crossed-at-a-bridge.md): what a caller does on its own authority goes over the mesh with its claims. DI5's ticket follows it: the page asks its node over the mesh.
- [ADR-006](../docs/adr/006-resources-reference-by-id.md), [ADR-010](../docs/adr/010-random-opaque-keys.md) and [ADR-004](../docs/adr/004-snodgrass-temporal-resources.md), as DI1, DI4 and DI10 cite them.
- [ADR-024](../docs/adr/024-two-versions-keep-an-app-in-step.md): a platform type's fields are added only as optional, so `_File` starts with the fields it will keep.
- `critical.md`: no log line carries a token or a request's full URL, which covers a ticket.
- `security.md`: whose file it is comes from verified claims, never from the body or a header.
- `live.md`: each half gets a `/live` scenario with a real file, a real picture and the real model.

## Beyond this task

- **RM321 puts a picture into an app's source.** `keep_attachment` is where it lands: the same tool, taking a picture into `src/assets/`.
- **RM29's agent can read an entry's files** with the tool Studio's model uses.
- **RM366 copies resources between Stars.** A file's bytes are under its scope's prefix, so a copy of a resource that holds a file copies the file's bytes too.
- **RM24's anonymous visitor reads a file at a node granted to `anyone`.** A ticket has to work for a caller who logged in nowhere.
- **RM26 compacts a long chat.** An attachment's line in history is part of what it shortens, and the file stays on its post.
- ⚠️ Design consideration: a sweep can remove the bytes C3 describes. A key starts with its scope, so the scope's own node lists its keys and drops each one that no version of any resource holds. Nothing here builds it (D7).
- ⚠️ Design consideration: a resource in one scope may some day hold a file stored in another. Copying the bytes into the second scope keeps each scope's teardown its own.
- ⚠️ Design consideration: `BLOBS` never gets a public custom domain. Public R2 access serves any object by its key with no reader check, so a leaked key would expose a file for good.
- ⚠️ Design consideration: reading a Google Drive folder from its link would save Jennifer the download and the upload. It needs Google sign-in for a user-developer.
- ⚠️ Design consideration: if resource history moves to R2, it is the same bucket family, with a different kind of object.
- ⚠️ Design consideration: erasing a file's bytes for good, for someone who asks to be forgotten, is a different act from taking it out of its owner, which keeps the bytes (DI10). Nothing here builds it.
- ⚠️ Design consideration: an iPhone's own photo format, HEIC, does not display in every browser. Which format a phone hands an `<input>` is unchecked. A browser that cannot draw a HEIC makes no display copy of one, and the page shows the original.
- ⚠️ Design consideration: video is not a larger `_File`. A Worker takes 100 MB at most in one request, and a video wants to be streamed, which is what Cloudflare Stream is for. R2 has no streaming mode of its own. Which of them a video uses is undecided, and D4's limit keeps one out until then.

## Decisions

| ID | Decision | Rejected alternative, and why |
|---|---|---|
| D1 | A ticket in a header carries the node's answer to the Worker, for reads and uploads, and the Worker streams the bytes (was Q1; Larry, 2026-12-20). Lumenize's future is enterprise apps, so a file is checked the way Slack checks one: a credential on every fetch. | **A `@rawRpc` question on each request:** it wakes the node for every file, and ADR-023 keeps `@rawRpc` for an operation no client may call. **R2 presigned URLs,** as Instagram and Discord serve pictures: the address is the permission until it expires, the response headers are R2's, and a size limit would rest on R2 refusing a body that differs from a signed length, which is unchecked. **A public address that is hard to guess,** as a Google Photos shared link is: it cannot be withdrawn, and Discord and Trello both moved off it. |
| D2 | A picture gets a smaller display copy, made in the browser at upload and stored under a second id, which the file's `display` holds (was Q2; Larry, 2026-12-20). A page of twenty phone photos is about 100 MB of originals. | **Originals only:** the first pre-alpha app is the photo-heavy one, and every built app would inherit the slow page. **Cloudflare's image resizing at read time:** a paid product with its own addresses, and whether it fits behind D1's ticket is unchecked. It can replace the copy later without changing what a page calls. |
| D3 | The model asks for a picture that a `.docx` held, and nothing pulls pictures out of a document (was Q5; Larry, 2026-12-20). `toMarkdown` leaves `![description]()` where a picture stood (§ *Current state*), and the loop's guidance tells the model to name the missing picture and ask for it. Jennifer's chapters reach Studio as Markdown with picture files, through [roadmap-pre-alpha.md](roadmap-pre-alpha.md), row RM376. | **Reading the pictures out of the `.docx`,** which is a zip file: it serves one format, and the documents that need it are moving to a repo. |
| D4 | The largest file is 25 MiB, held as one constant (was Q4; Larry, 2026-12-20). It takes a phone's photo, which is about 5 MB, and any document a person attaches to a chat. A document also has to be within what `toMarkdown` takes: its REST API converted a 6.4 MiB `.docx` on 2026-12-19, and its upper limit is not found. | **100 MiB,** the most a Worker takes in one request on this plan: it lets a video through, and nothing here shows or converts one. |
| D6 | A file is a value inside the resource that names it, and no resource of its own (was Q6; Larry, 2026-12-20). The page stores the bytes and then writes the owner once. The file's readers are its owner's readers, with nothing to keep in step, and its name arrives with the owner. | **A resource of its own,** named by id: a transaction before the bytes, so a `_File` could exist whose bytes never arrived. A page showing a file's name would read a second resource for each file. An app would have to put each file at its owner's node, and nothing would make it. It would give a file its own history and a query that lists a node's files, which no one has asked for. **A key in R2 that starts with the owner's node:** a resource can move to another node, and the key would then name the old one. |
| D5 | The type's name is `_File` (was Q3; Larry, 2026-12-20). The browser's own `File` has the same `name`, `type` and `size`, and a user-developer says "file". | **`_Blob`** names how the bytes are stored, and a browser `Blob` has no `name`. **`_Media`** leaves out a document. **`_Attachment`** fits a chat post and not a profile photo. |
| D7 | Bytes that no resource holds are left where they are, and a key keeps its scope first (Larry, 2026-12-20). R2 charges about $0.015 for a GB each month, so a thousand abandoned 5 MB photos cost about 8 cents a month. The scope in the key lets one node sweep its own files later, with no call to any other node. | **A sweep now:** the node would keep a table of the file ids it holds, written in every transaction, for a cost of cents. **A count of references in R2's metadata:** R2 changes an object's metadata only by writing the object again. **A key with no scope,** so that scopes share one file: a sweep would then ask every node, and a scope's teardown could not tell which keys are its own. |

## Open questions

None. Each question raised is now a row in § *Decisions*.
