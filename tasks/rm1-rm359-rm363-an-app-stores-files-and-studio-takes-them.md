---
vocabulary:            # the key is the name this file uses; the list holds the names it rejects
  display copy: [thumbnail]
  text box: [composer]
  file ticket: [file pass, file token]
---

# An app stores files, and Studio's chat takes them

**Status:** Pass 2 written, waiting for the Stage 2 review. Larry read Pass 1 on 2026-12-20 and 2026-12-21, and Stage 1's review is applied. It builds rows RM1, RM359 and RM363 of [roadmap-pre-alpha.md](roadmap-pre-alpha.md), before the first invite. One part of RM363 is not built: a picture inside a document, which D3 covers. Larry joined the three on 2026-12-19: a file given to Studio's chat is an attachment on its post, stored the way an app's own files are. § *Relationships* says what it follows and what waits for it.

## Conventions

Each list item carries an ID: `B` for a blocker in today's code, `DI` for an item of design intent, `C` for a checkable claim, `Q` for an open question and `D` for a decision. Each series is numbered in the order its items were raised, and a number is never reused. So D2 is the second decision made, wherever its row sits, and a gap is an item removed or answered. An answered `Q` becomes a `D` whose row says which `Q` it was.

## Objective

**Studio's chat takes the files a user-developer gives it. A generated app takes its users' files too, and stores them the same way.**

One rule serves both. A file's bytes are stored in the platform's R2 bucket, and the file is recorded inside a resource, such as a journal entry or a chat post. Whoever may read that resource may get the file, and nobody else may.

In Studio:

1. **The user-developer clicks `+` in the chat's text box and picks files, or drops them on it, or pastes one into it.** They are documents, such as a `.docx`, or pictures.
2. **They post, and each file is stored when the message is posted.** It is kept as the post's text is kept, as part of the chat's history. Everyone who may read the chat may open it.
3. **The model reads each document and sees each picture,** on the turn that takes up the post.
4. **The model copies into the app's workspace what the app's source needs,** such as a requirements document into `docs/spec/`. A file it does not copy stays with the post only.
5. **The model can open the file from the post again on any later turn.** The chat's history gives it each file's name.

Similarly, in a generated app:

1. **A user picks or drops a file in a page of the app,** such as a photo for a journal entry.
2. **The page uploads it,** and records the file in the entry.
3. **The page shows the photo to anyone who may read the entry.** Anyone else gets nothing, even with the file's address.

## Context

Jennifer's app, and the way she works, need files:

- **Jennifer's app cannot exist without photos.** An `Entry` in Gigi Kaizen holds one or more, and her book asks that a memory's original file is kept.
- **A user-developer has a document and no repo.** A Word file or a PDF says what the app should do, and the model has to read it. Most of the first invited users are in that case. Jennifer's chapters are in it too until row RM376 builds, when they reach Studio from her repo.
- **Much of what she has to say is about how the app looks.** She will want to show a page she likes, or a screenshot of what looks wrong.

These things in today's code stand in the way:

- **B1. The only file route serves in public.** `handlePictureUpload` and `servePicture` in `apps/nebula/src/profile-pictures.ts` store a profile picture under a random key, and whoever holds the key reads it. That is right for a public field and wrong for a photo with readers.
- **B2. An `<img>` carries no credential.** It sends no bearer token, and a scope host holds no cookie ([ADR-022](../docs/adr/022-every-session-lives-on-the-platform-host.md)). So a plain `src` cannot load a file that only some people may read.
- **B3. No resource names bytes.** A resource's value lives in its mesh node's SQLite, where a row holds 2 MB at most. No platform type says "these bytes belong here".
- **B4. Studio's chat takes typed text only.** Its text box is a `<textarea>` in `apps/nebula-studio-ui/src/App.vue`, and `postUserMessage(content)` writes `{ chat, content }`.
- **B5. The loop sends the model text only.** `ChatMessage.content` in `apps/nebula/src/codegen-loop.ts` is a `string`, and `assembleCodegenPrompt` and `renderHistoryBundle` build strings.
- **B6. The model brings text into the workspace only by writing it out.** `write_file` takes the whole content as the model's output, so keeping a chapter would cost its length in output tokens and could change its words.
- **B7. The guidance says nothing about files.** Neither `apps/nebula/platform` nor `website/docs/nebula` mentions them, so the model would not give an app a photo field.

§ *Goals* comes next. § *Design intent* then says what a file is, how its bytes move, what a generated app calls, and what Studio's chat and its model do with one.

## Goals

§ *Objective* says what happens. These are the properties it has to have while doing it:

- **An app sets up no storage.** Its model declares a field that holds files, and its page calls one function to upload a file and uses one component to show it. No app has a bucket or a key of its own.
- **A page full of photos does not keep the app's mesh node busy.** The Worker carries the bytes between the browser and R2. The mesh node says who may read each file, once for the page's whole list, before any download starts.
- **The file a user gave is kept exactly as given.** A page shows a display copy of a large photo, and the original is still there to download.
- **What the model copies into the workspace arrives word for word.** A tool copies it, so the model writes none of it out (B6).
- **A file costs the model's context only when the model opens it.** The chat's history carries a file's name and id and never its content.

## Relationships

A row cited by number alone is in [roadmap-pre-alpha.md](roadmap-pre-alpha.md).

- **After RM364**, the strict Content-Security-Policy. It shipped on 2026-12-20. A page shows a file through a `blob:` address, and the policy's `img-src` already allows `blob:` on every page, so this task changes nothing in it.
- **After [rm54-generated-apps-are-pure-vapor.md](archive/rm54-generated-apps-are-pure-vapor.md), built 2026-12-20.** The docs this task adds teach a Vapor page.
- **Before RM360**, whose plan of stages is written from an app's spec: RM376's repo folder, or the documents under `docs/spec/`, whichever the app has.
- **Before RM321**, in [rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md](rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md). It puts a picture into an app's source, and it can start from the attachment this task stores.
- **Before RM376.** Its repo folder shows the model a picture through the function DI17 writes. DI19 says which of the two homes of a spec is whose.
- **Before RM29.** Its chat is the second caller of `MessageInput` (DI22).
- **`tasks/roadmap-backlog.md`, row RM209,** calls the picture upload the last authenticated route outside `/auth/`. `/files/{id}` is another, so that wording is updated when this builds. The row's subject, profile pictures, is unchanged.
- **`tasks/roadmap-backlog.md`, rows RM233 and RM311.** A scope's teardown now also owns `files/{scope}/`. So a reaper or a sweep of scopes has to run the teardown hook or list that prefix, and bytes removed there do not come back on an undelete.

## Current state

Built already:

- **The platform bucket and its binding**, `BLOBS` in `apps/nebula/wrangler.jsonc`. Carried over. Files get a prefix of their own beside `profile-pictures/`.
- **The profile-picture routes.** Left as they are: a profile picture is public by design ([ADR-012](../docs/adr/012-global-profile-visibility.md)). The code in `App.vue` that draws a smaller picture before the upload moves into the client, where `upload` and the profile picture both call it.
- **The platform types**, in `packages/resources/src/platform-types.ts`, with the ops a client may send for each in `PLATFORM_RESOURCE_TYPES`. Adapted: one declaration is added, `_File`, which is a value and no resource type.
- **The `AI` binding.** Carried over. Its `toMarkdown` converts a `.docx` or a PDF to Markdown (Cloudflare's docs, *Markdown Conversion*, read 2026-12-19), so no new dependency is needed. Run on 2026-12-19 through the REST API, on a `.docx` built for the test: it returned the text, and `![a red rectangle]()` where the picture stood. So it keeps a picture's place and its description, and drops its bytes. A 6.4 MiB `.docx` converted too.
- **The default model reads pictures.** Cloudflare's page for DeepSeek V4.1 Flash 1214 lists vision, and Opus 5.5 on the alternate lane reads them too. Nothing here has sent either one a picture yet.
- **The chat's types**, `CHAT_MESSAGE_TYPES` in `apps/nebula/src/chat-constants.ts`. Adapted: `Message` gains an optional field.
- **The model's file tools and their path rule**, `assertModelPath` in `apps/nebula/src/galaxy.ts`. Carried over, and the new tool that writes into the workspace obeys the same rule.

Missing: what § *Objective* describes, and the blockers § *Context* names stand in its way.

## Design intent

### What a file is

- **DI1. A file is a value inside the resource that holds it.** The platform declares `_File`. Example: `{ id: '3f6c…', name: 'cobbler.jpg', type: 'image/jpeg', size: 4812207 }`. A resource composes with it. Example: `Entry: { text: string, photos: _File[] }`. The page mints the id ([ADR-010](../docs/adr/010-random-opaque-keys.md)). The type is a mime type. A picture's `_File` may also name a display copy, which is stored under an id of its own. Example: `display: { id: '9b21…', type: 'image/jpeg', size: 412300 }` (DI11). `_File` is a value and no resource type, so the field holds the file whole (C6).
- **DI2. A file's permissions are the permissions of the orgTree node for the resource.** The orgTree's `read` at that resource's node decides who gets the bytes, and `write` at a node decides who may store bytes for a resource there ([ADR-025](../docs/adr/025-fine-grained-access-is-the-orgtree.md)).
- **DI4. A file's bytes are written once, at a key the Worker builds.** The key is `files/{scope}/{fileId}`, such as `files/gigi.kaizen.dana/3f6c…`. The Worker builds it from the host's scope and the id in the request, so a request names only an id. The Worker refuses a `PUT` for an id that already holds bytes. R2 itself would take the second write, and the refusal is ours, for these reasons. A person who may `write` anywhere in the scope could otherwise replace a file in an entry they cannot write. An earlier version of the resource that holds the file has the same id, and its picture would change too, which [ADR-004](../docs/adr/004-snodgrass-temporal-resources.md) rules out. A browser that cached the bytes would go on showing the old ones (DI8). A changed file is a new `_File` with a new id.
- **C2. Nothing this task adds changes a stored shape,** so its gate is `deploy`. `_File` is new and `Message.attachments` is optional. A ticket and the route `/files/{id}` store nothing that a mesh node reads back. Each app's ontology version moves at its next build, since the version covers the platform's declarations.
- **C6. A resource type can hold a value of another declared type whole.** A field typed as an `interface` is a reference to a resource, and stores an id. A field typed as a `type` alias of an object stores the object itself, as `_ActLink` in `platform-types.ts` is stored today. So `_File` is declared as a `type` alias. Read in `extractTypeMetadata` in `packages/ts-runtime-parser-validator/src/extract-type-metadata.ts` on 2026-12-20, and not run. An array such as `_File[]` reads the same way there: it is no reference, so it is stored whole. A query compares on no array field of any type, so no query filters on `photos`. If it is false, the fix is general: the extractor learns to store a field of any declared `type` alias whole, for every app's types, and `_File` uses that.

### How bytes move

- **DI5. The Worker moves bytes, and only after the page's mesh node has said yes for the caller's claims.** The mesh node is the Star for an app and the Galaxy for Studio's chat. A `PUT` or `GET` of `/files/{id}` on a host streams between the browser and R2 inside the Worker. The mesh node's tree check comes first, and a file ticket carries its answer. A file ticket is a short-lived signed token, such as `{ scope: 'gigi.kaizen.dana', id: '3f6c…', op: 'read' }`, and this file says ticket for it from here on. The page asks its mesh node over the mesh, with its own claims, for tickets. The page sends each one in the `Authorization` header, under a scheme of its own, and the Worker checks the signature and wakes no node. So no address is a permission to read a file.
- **DI23. A mesh node signs a ticket to read for a file a resource holds, and a ticket to store for an orgTree node the caller may write at.** A request to read names a resource and a file's id. The mesh node reads the resource as the caller, and signs when the resource's latest version holds that file. A request to store names an orgTree node, a new id and the size, and the mesh node signs when the caller may `write` there. A ticket names the scope, the id and the op, and for a store the `size`. It lives a few minutes. The mesh node signs it itself, with the key pair that signs access tokens, which every node and the Worker already hold. It asks nobody. A ticket carries a type of its own, so it never passes as an access token.

  Reading, for a page that shows 40 photos:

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
- **C3. Bytes that no resource holds harm nothing.** A page that closed between its `PUT` and its transaction leaves them. So does a caller whose `write` was taken away in between: the transaction checks `write` itself and refuses. Nobody gets a ticket to read them, since the mesh node signs a read only for a file a resource holds. They cost their storage until DI10's teardown.
- **C8. Holding a `_File` value lets a person put that file in another resource they may write.** A read ticket is signed for any resource whose latest version holds the id, and the key names no orgTree node. So a file's readers come from whichever resources hold its value. Nobody learns an id except by reading a resource that holds it. So nobody gains a file this way that they could not already read. A chat post's file copied into an entry rests on this.
- **DI7. The `PUT` takes only what its ticket declared.** The Worker refuses a body whose length differs from the ticket's `size`, and the mesh node signs no ticket for a size over 25 MiB (D4).
- **DI8. A served file cannot run as a page.** Every `GET` answers with `X-Content-Type-Options: nosniff`, a `Content-Security-Policy` of `sandbox`, and `Cache-Control: private, max-age=31536000, immutable`. An uploaded HTML or SVG file opened at its address therefore runs no script on a Star's host.
- **DI9. A page shows a file through a `blob:` address.** An `<img>` cannot send the ticket's header (B2). So the platform's client fetches the bytes with a ticket and hands the page an object URL for `src`. The browser's own cache keeps the bytes, since they never change under an id (DI4), so a second visit downloads nothing.
- **DI10. A scope's files go when the scope is deleted.** Its teardown removes everything under `files/{scope}/`. A file taken out of the resource that holds it keeps its bytes while the scope lives, and so does a file whose resource is deleted. An earlier version of that resource still holds it ([ADR-004](../docs/adr/004-snodgrass-temporal-resources.md)). Deleting a scope is built: `ScopedMeshDO.teardownScope` wipes a node's storage, after `beforeScopeTeardown` in `packages/mesh/src/scoped-mesh-do.ts`, its hook for what the node holds outside its storage. The files go in that hook.

### In a generated app

- **DI11. One call stores a file.** `resources.files.upload(file, { nodeId })` stores the bytes and resolves with the `_File` value, which the page writes into its entry. `nodeId` is an orgTree node, and decides only whether the caller may store the bytes (C8). The value is plain data and exists only once the bytes are stored. So the page writes it either way a page writes anything: in a `transaction`, or by assigning it into the store, whose own debounced write carries it. Example: `entry.photos.push(await resources.files.upload(file, { nodeId }))`. When the file is a picture wider or taller than about 1600 pixels, `upload` also draws a copy at that size in the browser, as Studio does for a profile picture today. It stores the copy's bytes under a second id, which the value's `display` holds. It rejects with a typed Error when it stored nothing ([ADR-026](../docs/adr/026-a-client-method-resolves-its-outcome-or-rejects.md)).
- **DI24. One call gives a file's address.** `resources.files.url(resourceId, file)` resolves with the address DI9 describes, for the display copy when there is one, and for the original when the page asks for it. Calls to `url` made in the same tick share one request for tickets, so a list of forty photos asks its mesh node once. It rejects with a typed Error when the caller may not read the file.
- **DI12. The docs teach the model the whole path once,** in a page under `website/docs/nebula`. The page declares a `_File[]` field and takes a file from an `<input type="file">`. It uploads the file, writes the value it gets back into the entry in a transaction, and shows it with `FileImage` (DI21). It also says which picture is which: a profile picture or an `_About` picture is a public address for a plain `<img src>`, and every other picture is a `_File` shown with `FileImage`. Its example is checked by `@check-example`.
- **DI21. A component shows a picture, so no app writes that code.** `@lumenize/ui` gains `FileImage`, beside `Modal` and `ToastList`: `<FileImage :resource="entry.id" :file="photo" alt="Cobbler" />`. It binds its file's address to an `<img>`. It asks for its ticket when it mounts, so the components of one list share one request (DI24). It fetches the bytes only once it is near the viewport, since a `blob:` address gets none of the browser's own lazy loading. It asks again for a ticket that has expired by then. It releases the address when it leaves the page, which frees memory and leaves the browser's cache as it was. Studio's chat shows a post's attachments with the same component, a picture as a small image.

### In Studio's chat

- **DI13. A post holds its files in `attachments`.** `Message` gains `attachments?: _File[]`. Everyone who reads the post reads its files, a collaborator included.
- **DI14. The chat's text box has a `+` button that takes files.** Dropping files on the text box does the same, and so does pasting one into it, such as a screenshot from the clipboard. Each chosen file shows as a chip with its name. The post is sent once every file's bytes are stored.
- **DI22. The chat's text box is a component, so an app's own chat takes files the same way.** `@lumenize/ui` gains `MessageInput`: `<MessageInput :node-id="chatNodeId" @send="post" />`. It holds everything DI14 describes. It uploads each file through DI11's `upload` to the orgTree node it is given. It emits `send` with the text and each file's `_File` value, and the caller writes the post. Studio's chat uses it in place of the `<textarea>` in `App.vue`. The chat every app includes (`tasks/roadmap-pre-alpha.md`, row RM29) is its second caller, and Studio's guidance does not teach `MessageInput` until that row builds. The list of posts above the text box stays with each caller, since that row's design decides what an app's chat shows.
- **DI15. The turn that takes up a post gets its attachments in the prompt.** A picture rides the user message as an image, as its display copy when it has one. A document rides it as the Markdown `toMarkdown` returns, under the file's name and id. A text, Markdown or SVG file rides it as it is.
- **DI16. History carries an attachment's name, type and id, and never its bytes.** `renderHistoryBundle` adds one line for each. So every later turn knows the file exists, and sending a picture again on each turn costs nothing. The line stays true for good, since a file's bytes never change under its id (DI4).
- **DI17. A tool opens an attachment on a later turn.** `read_attachment(id)` answers a document's Markdown, a text file as it is, or a picture as an image, as its display copy when it has one. The Galaxy finds the file among the thread's posts, which it has already read for the history. One function hands the model a picture: it takes a picture's bytes and type and returns an image part. Row RM376's repo folder uses it too. It runs under the claims of the post the turn took up, as every loop tool does.
- **DI18. A tool copies an attachment's text into the workspace.** `keep_attachment(id, path)` writes a document's Markdown, or a text or SVG file as it is, at a path `assertModelPath` allows. The model writes none of the words out. It refuses a picture. Each of the loop's file tools is a thin wrapper over a method, so code the model writes can call the same method once the loop runs such code (`tasks/roadmap-agent-generalization.md`, row RM30).
- **DI19. The guidance says where a kept file goes.** A document the app is built from goes under `docs/spec/`, such as `docs/spec/requirements.md`. An SVG icon goes under `src/assets/`. The copy in the workspace is the source of truth from then on, and the attachment was only its starting point. So the model edits a file under `docs/spec/` as the conversation settles things. A repo folder (RM376) is the user-developer's, and the model never writes it. Where the two disagree, the repo folder wins, since a person is still editing it.
- **DI20. Both lanes send pictures.** `ChatMessage.content` carries text and image parts, and `apps/nebula/src/messages-api.ts` maps them for the alternate lane.
- **C4. The Galaxy reads an attachment's bytes itself for its model.** A turn is already running there, so that read holds no Durable Object awake that was not already working. § *Goals* says a page full of photos does not keep the app's mesh node busy, and this read is not a page's.
- **C5. The default model, DeepSeek V4.1 Flash 1214, answers a question about a picture sent through our transport.** Cloudflare's page says it can. Nothing here has run it.
- **C9. An iPhone hands a page a photo the browser can draw.** Which format a phone's file `<input>` gives, and what another browser shows for it, is not run. `upload`'s display copy and `FileImage` both rest on it. It is checked by hand on a real phone at this task's close-out, as `tasks/roadmap-pre-alpha.md` § *What Gigi Kaizen waits for* asks.
- **C10. `env.AI.toMarkdown` converts a `.docx` from inside the Galaxy.** It was run through the REST API only (§ *Current state*), and no source file calls the binding today.

## Constraints

- [ADR-025](../docs/adr/025-fine-grained-access-is-the-orgtree.md): the orgTree is a node's one fine-grained control, so DI2 adds no check beside it.
- [ADR-023](../docs/adr/023-the-mesh-boundary-is-crossed-at-a-bridge.md): what a caller does on its own authority goes over the mesh with its claims, so the page asks its mesh node for a ticket there.
- [ADR-006](../docs/adr/006-resources-reference-by-id.md): a field typed as an `interface` is rewritten to an id, so `_File` is declared as a `type` alias (C6).
- `docs/vision/auth.md` § *Routes outside both sequences*, an accepted page, lists the paths that answer outside the mesh and the Registry. This task adds `/files/{id}`, checked by a ticket and not an access token, and the last phase that changes the route updates that section. `/pictures` stays as it is: D1's reasons are about a file with readers, and a profile picture is public.
- [ADR-024](../docs/adr/024-two-versions-keep-an-app-in-step.md): a platform type's fields are added only as optional, so `_File` starts with the fields it will keep.
- `critical.md`: no log line carries a token or a request's full URL, which covers a ticket.
- `security.md`: whose file it is comes from verified claims, never from the body or a header.
- `live.md`: each half gets a `/live` scenario with a real file, a real picture and the real model.

## Beyond this task

- **RM321 puts a picture into an app's source.** `keep_attachment` is where it lands: the same tool, taking a picture into `src/assets/`.
- **RM29's agent can be shown an entry's picture** by the function that hands the model one (DI17). Copying a chat post's file into an entry rests on C8.
- **RM366 copies resources between Stars** (`tasks/roadmap-pre-alpha-fast-follow.md`). A file's bytes are under its scope's prefix, so a copy of a resource that holds a file copies the file's bytes too.
- **RM24's anonymous visitor reads a file at an orgTree node granted to `anyone`** (`tasks/roadmap-pre-alpha-fast-follow.md`). A ticket has to work for a caller who logged in nowhere.
- **RM26 compacts a long chat** (`tasks/roadmap-agent-generalization.md`). An attachment's line in history is part of what it shortens, and the file stays on its post.
- ⚠️ Design consideration: a sweep of the bytes C3 describes can run in one mesh node, since a key starts with its scope (D7).
- ⚠️ Design consideration: the client could read a cached file with no ticket, through a `fetch` with `cache: 'only-if-cached'`. It would save a page its one request for tickets. A person whose `read` was taken away would then keep what their browser holds, which Larry accepts (2026-12-21): the bytes are already theirs. A measured cost of that request is what would call for it.
- ⚠️ Design consideration: a scope's bytes can be listed under its prefix, so metering or a ceiling for each scope can come later with no change to a key or a call. Pre-alpha has neither, on purpose.
- ⚠️ Design consideration: a resource in one scope may some day hold a file stored in another. Copying the bytes into the second scope keeps each scope's teardown its own.
- ⚠️ Design consideration: `BLOBS` never gets a public custom domain. Public R2 access serves any object by its key with no reader check, so a leaked key would expose a file for good.
- ⚠️ Design consideration: reading a Google Drive folder from its link would save Jennifer the download and the upload. It needs Google sign-in for a user-developer.
- ⚠️ Design consideration: erasing a file's bytes for good, for someone who asks to be forgotten, is a different act from taking it out of the resource that holds it, which keeps the bytes (DI10). Nothing here builds it.
- ⚠️ Design consideration: a browser that cannot draw a phone's photo makes no display copy of it, and the page shows the original. What more to do waits for C9's result.
- ⚠️ Design consideration: video is not a larger `_File`. A Worker takes 100 MB at most in one request, and a video wants to be streamed, which is what Cloudflare Stream is for. R2 has no streaming mode of its own. Which of them a video uses is undecided, and D4's limit keeps one out until then.

## Decisions

| ID | Decision | Rejected alternative, and why |
|---|---|---|
| D1 | A file ticket in a header carries the mesh node's answer to the Worker, for reads and uploads, and the Worker streams the bytes (was Q1; Larry, 2026-12-20). Lumenize's future is enterprise apps, so a file is checked the way Slack checks one: a credential on every fetch. | **A `@rawRpc` question on each request:** it wakes the mesh node for every file, and ADR-023 keeps `@rawRpc` for an operation no client may call. **R2 presigned URLs,** as Instagram and Discord serve pictures: the address is the permission until it expires, the response headers are R2's, and a size limit would rest on R2 refusing a body that differs from a signed length, which is unchecked. **A public address that is hard to guess,** as a Google Photos shared link is: it cannot be withdrawn, and Discord and Trello both moved off it. **The names "file token" and "file pass":** a token is an access token here, and pass is close to passage. It is a file ticket beside `auth.md`'s signup ticket (Larry, 2026-12-21). |
| D2 | A picture gets a smaller display copy, made in the browser at upload and stored under a second id, which the file's `display` holds (was Q2; Larry, 2026-12-20). A page of twenty phone photos is about 100 MB of originals. | **Originals only:** the first pre-alpha app is the photo-heavy one, and every built app would inherit the slow page. **Cloudflare's image resizing at read time:** a paid product with its own addresses, and whether it fits behind D1's ticket is unchecked. It can replace the copy later without changing what a page calls. |
| D3 | The model asks for a picture that a `.docx` held, and nothing pulls pictures out of a document (was Q5; Larry, 2026-12-20). `toMarkdown` leaves `![description]()` where a picture stood (§ *Current state*), and the loop's guidance tells the model to name the missing picture and ask for it. Jennifer's chapters reach Studio as Markdown with picture files, through [roadmap-pre-alpha.md](roadmap-pre-alpha.md), row RM376. | **Reading the pictures out of the `.docx`,** which is a zip file: it serves one format, and the documents that need it are moving to a repo. |
| D4 | The largest file is 25 MiB, held as one constant (was Q4; Larry, 2026-12-20). It takes a phone's photo, which is about 5 MB, and any document a person attaches to a chat. A document also has to be within what `toMarkdown` takes: § *Current state* has what was run, and its upper limit is not found. | **100 MiB,** the most a Worker takes in one request on this plan: it lets a video through, and nothing here shows or converts one. |
| D6 | A file is a value inside the resource that holds it, and no resource of its own (was Q6; Larry, 2026-12-20). The page stores the bytes and then writes that resource once. The file's readers are that resource's readers, with nothing to keep in step, and its name arrives with the resource. | **A resource of its own,** named by id: a transaction before the bytes, so a `_File` could exist whose bytes never arrived. A page showing a file's name would read a second resource for each file. An app would have to put each file at the orgTree node of the resource that uses it, and nothing would make it. It would give a file its own history and a query that lists a node's files, which no one has asked for. **A key in R2 that starts with the resource's orgTree node:** a resource can move to another one, and the key would then name the old one. |
| D5 | The type's name is `_File` (was Q3; Larry, 2026-12-20). The browser's own `File` has the same `name`, `type` and `size`, and a user-developer says "file". | **`_Blob`** names how the bytes are stored, and a browser `Blob` has no `name`. **`_Media`** leaves out a document. **`_Attachment`** fits a chat post and not a profile photo. |
| D7 | Bytes that no resource holds are left where they are, and a key keeps its scope first (Larry, 2026-12-20). R2 charges about $0.015 for a GB each month, so a thousand abandoned 5 MB photos cost about 8 cents a month. The scope in the key lets one mesh node sweep its own files later, with no call to any other. | **A sweep now:** the mesh node would keep a table of the file ids it holds, written in every transaction, for a cost of cents. **A count of references in R2's metadata:** R2 changes an object's metadata only by writing the object again. **A key with no scope,** so that scopes share one file: a sweep would then ask every node, and a scope's teardown could not tell which keys are its own. |
| D8 | A spec has two homes, and each belongs to one side (Larry, 2026-12-21). A document kept under `docs/spec/` is the workspace's, and the model edits it. RM376's repo folder is the user-developer's, and the model never writes it. The repo folder wins where they disagree. | **No document is copied into the workspace,** and the model reopens it from its post: one home, but the model could not edit an attached spec, and most first users have no repo. **Leaving it to RM376's task file:** this file's document half would be reviewed with no stated user. |

## Phases

Each phase ends with its own tests green and a commit. A `/live` scenario is the default tier (`live.md`), and a test in a lane says why it needed no running system.

1. **The claims nobody has run are run, before anything is built on them.** C6 is proved where `_File` lands: the platform declares `_File` as a `type` alias, and a test app's type holds `photos: _File[]`. C5 and C10 are proved in a throwaway Worker, `experiments/experiment-file-claims`, deployed and then deleted from the dashboard. It sends the default model a picture through the transport in `apps/nebula/src/model-stream.ts`, and calls `env.AI.toMarkdown` on a `.docx`. Each result is written beside its claim in this file.
   - **Success criteria (capable of failing):**
     - A transaction that creates the test type with two files commits, and a read answers both `_File` values whole, `display` included.
     - A transaction whose `photos` holds a file with no `id` is refused by the validator.
     - The default model's answer names the word drawn in the picture it was sent.
     - `toMarkdown` through the binding returns a unique word the `.docx` holds.
   - **Mutation note:** declaring `_File` as an `interface` turns the field into a reference, and the first criterion goes red. A blank picture reds the third, and an empty `.docx` the fourth.
   - **A false claim stops the build.** C6 false takes the general fix C6 names. C5 or C10 false goes back to Larry before any later phase, since DI15 rests on both.

2. **A mesh node signs file tickets, and nothing else accepts one.** `Resources.requests` gains `files`, so a page calls `ctn<Star>().resources.files.tickets(...)` through the one gate each host already has (`mesh.md` § *Object-capability access: gate once, then chain*). It takes a list of reads and a list of stores. A read names a resource id and a file id. A store names an orgTree node, a new id and a size. Signing and checking a ticket are two pure functions in `packages/resources`, built on the functions `mintAccessToken` signs with. A ticket's claims are `{ typ: 'file-ticket', scope, id, op, size?, exp }`.
   - **Success criteria (capable of failing):** these are a refusal table over a pure pair of functions and one request, so they run in the `apps/nebula` test-app lane. Phase 4's scenario covers the same path with real logins.
     - A member with `read` at the resource's orgTree node gets a read ticket, and a member without it gets a typed Error and no ticket.
     - A read for a file id that the resource's latest version does not hold gets no ticket.
     - A store at an orgTree node the caller may not `write` at gets no ticket, and neither does a size over the 25 MiB constant.
     - `verifyAccessToken` answers `null` for a ticket, and the ticket check refuses an access token.
     - A ticket past its `exp` is refused. The test moves the clock with `vi.setSystemTime`.
   - **Mutation note:** dropping the latest-version lookup greens the second criterion's request. Dropping `typ` from the check lets an access token through. Each other criterion names its own check.

3. **The Worker stores and serves a file's bytes for a ticket.** `apps/nebula/src/files.ts` holds the two handlers, and `entrypoint.ts`'s route table gains `PUT` and `GET` rows for `/files/:id`. Each handler takes the ticket from `Authorization`, and requires its `scope` to be the scope the host spells, its `id` to be the path's and its `op` to match the method. The `PUT` requires `Content-Length` to equal the ticket's `size`, streams the body to `files/{scope}/{id}`, and refuses an id that already holds bytes with R2's conditional put. The `GET` streams the object with DI8's headers. No log line carries the header or the request's URL.
   - **Success criteria (capable of failing):** a refusal table again, in the same lane, with tickets a real node signed.
     - A `PUT` then a `GET` answer the same bytes, and the `GET` carries `nosniff`, `Content-Security-Policy: sandbox` and `Cache-Control: private, max-age=31536000, immutable`.
     - A second `PUT` to the same id is refused, and the first bytes are still served.
     - A ticket for another scope, another id or the other op is refused, and so is a request with no ticket.
     - A body shorter or longer than the ticket's `size` is refused, and nothing is stored.
     - `npm run audit:do-http` passes. Run on 2026-12-21 before this phase, it passed.
   - **Mutation note:** removing the scope comparison lets a ticket from one Star read another's key. Removing the conditional lets the second `PUT` overwrite. Each header is asserted by name.
   - **Standing guidance, changed here because no later phase adds a route:** `docs/vision/auth.md` § *Routes outside both sequences* gains `/files/{id}`, the header comment of `entrypoint.ts` lists it, and `tasks/roadmap-backlog.md` row RM209 loses "the last authenticated route".

4. **A page stores a file and gets it back, and a scope's files go with the scope.** The client gains `resources.files.upload` and `resources.files.url` as DI11 and DI24 describe them. The code that draws a smaller picture moves out of `App.vue` into the client, and Studio's profile picture calls it there. `Star` and `Galaxy` remove everything under `files/{scope}/` in `beforeScopeTeardown`. The Galaxy has that hook today, and the Star gains it.
   - **Success criteria (capable of failing):** a `/live` scenario, `file-roundtrip`, with two real logins in one Star and a real JPEG wider than 1600 pixels.
     - Member A uploads it and pushes the value into an entry through the store. A second page of A's reads the entry, and `url` for the original answers bytes whose hash is the file's.
     - The value's `display` names a second id whose bytes are a smaller picture.
     - Member B, who holds no `read` at the entry's orgTree node, is rejected by `url` with a typed Error. B's plain `fetch` of `/files/{id}` is refused.
     - A grants B `read`, and B's `url` then answers the bytes.
     - Forty `url` calls in one tick reach the mesh node as one `tickets` call, read from the Worker's logs.
     - In the test-app lane, a scope's teardown leaves no key under its prefix and leaves another scope's keys alone. The harness cannot list the bucket, which is why this one is in a lane.
   - **Mutation note:** writing the entry before the `PUT` is not caught here, and Phase 6's refused upload catches it. Skipping the display copy reds the second criterion. Removing the same-tick batch makes forty calls. A teardown that deletes `files/` whole reds the other scope's keys.

5. **An app shows a picture with one component, and the model is taught the whole path.** `@lumenize/ui` gains `FileImage` (DI21). A page under `website/docs/nebula` teaches DI12's path, and its example is checked by `@check-example`. The guidance tree is generated from that folder, so the model reads the page on its next turn.
   - **Success criteria (capable of failing):**
     - A `/live` UI scenario, `file-image-shows`: a page with forty `FileImage`s shows a picture with a natural width above zero for a reader, and an empty frame for a person without `read`. The mesh node logs one `tickets` call at mount.
     - An image far below the viewport has fetched no bytes until it is scrolled to, read from the page's network record.
     - `npm run test:doc` passes with the new page's example.
     - A `/live` scenario with the real model: asked for a journal whose entries take photos, the built app's source holds a `_File[]` field and a `FileImage`. This gates on a request that names the feature, so the model's freedom does not decide it.
   - **Mutation note:** fetching at mount reds the second criterion. Removing the page from `website/docs/nebula` reds the fourth. A `FileImage` that binds the `/files/{id}` address itself shows nothing, since an `<img>` sends no ticket.

6. **Studio's chat takes files.** `Message` gains `attachments?: _File[]`. `@lumenize/ui` gains `MessageInput` (DI14, DI22), and Studio's chat uses it in place of the `<textarea>`. A post shows its attachments: a picture through `FileImage`, and any other file as its name, which downloads it.
   - **Success criteria (capable of failing):** a `/live` UI scenario, `chat-takes-files`, with the owner and a collaborator.
     - The owner picks a PNG with `+`, drops a `.docx` on the text box and pastes a second PNG. Each shows as a chip, and the post that follows holds all of them.
     - After a reload the post shows both pictures and the document's name. The collaborator's page shows the same.
     - A file over 25 MiB shows an error on its chip, and no post is written while it is there.
     - Typed text with no file still posts, and the turn starts as it does today.
   - **Mutation note:** emitting `send` before the uploads settle writes a post whose file has no bytes, and the reload shows a broken picture. Dropping the paste handler reds the first criterion's third file.

7. **The model reads what the chat was given.** `ChatMessage.content` carries text and image parts, and `messages-api.ts` maps them for the alternate lane (DI20). The turn that takes up a post gets its attachments as DI15 says. History carries one line for each (DI16). The loop gains `read_attachment` and `keep_attachment`, each a thin wrapper over a method (DI17, DI18). The guidance gains DI19's rules and D3's: name a picture a `.docx` held, and ask for it.
   - **Success criteria (capable of failing):**
     - A `/live` scenario, `model-sees-a-file`, with the real model: a post holds a picture of a drawn word and asks for the word, and the reply holds it. A second post holds a `.docx` with a unique word and asks for it, and the reply holds it.
     - In the same scenario, a post asks the model to keep that document as the app's spec. A file under `docs/spec/` in the workspace then holds the unique word.
     - Which tool the model picks on a later turn cannot be asked of the real model, so these run in the lane that scripts the model's output behind the real commit path. `read_attachment` answers the document's Markdown. `keep_attachment` writes Markdown equal to what `toMarkdown` returned, refuses a picture, and refuses a path `assertModelPath` refuses.
     - A pure test of `renderHistoryBundle`: a post with two attachments adds two lines holding each name, type and id, and no line holds file content.
     - A pure test of `messages-api.ts`: an image part maps to the alternate lane's image block.
   - **Mutation note:** sending the picture's name without its bytes reds the first criterion. A `keep_attachment` that returns the Markdown for the model to write reds the equality check only when the model changes a word, so the lane test compares bytes. Putting a document's Markdown into the history line reds the pure test.

8. **Close-out.** The registry is swept, the deployed-only paths are run, and the hand check is done.
   - **Success criteria (capable of failing):**
     - `drive.ts all` passes locally on the final tree.
     - `deploy-test.sh` prints that the test Worker matches `HEAD`, and this task's scenarios pass against it. The deployed pass is owed because this task adds a route, response headers and writes to R2 (`live.md`).
     - `node scripts/issues.mjs --worker test-nebula --since <the pass's start>` shows no new issue.
     - C9, by hand on a real iPhone: a photo taken in the app's page uploads and shows, in Safari and in the page opened on a desktop Chrome. Larry or Jennifer does this, and the result is written beside C9.
     - No task handle is left in source: `grep -nE '\b(DI|[SDQCB])([1-9][0-9]*)\b|\bPhase[ -][0-9]+\b'` over the changed source files prints nothing that names this file's items.
     - Rows RM1, RM359 and RM363 are marked shipped, and RM321's row says it starts from a stored attachment.
   - **Mutation note:** a deployed pass run before the self-check matches `HEAD` passes against the old deploy, which is why the first line of that criterion is the match.

## Non-goals

- **Video.** § *Beyond this task* says why it is not a larger `_File`.
- **A sweep of bytes no resource holds,** and any count of references (D7).
- **Reading a cached file with no ticket.** § *Beyond this task* names what would call for it.
- **Pulling a picture out of a `.docx`** (D3).
- **A picture copied into an app's source.** RM321 builds it on `keep_attachment`.
- **A ticket for a visitor who logged in nowhere.** RM24, in `tasks/roadmap-pre-alpha-fast-follow.md`.
- **Metering or a ceiling on a scope's storage,** erasing a file for good, a file shared between scopes, and converting a phone's photo format. Each is a design consideration above.

## Open questions

None. Each question raised is now a row in § *Decisions*.
