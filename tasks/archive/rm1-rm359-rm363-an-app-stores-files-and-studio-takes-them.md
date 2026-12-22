---
vocabulary:            # the key is the name this file uses; the list holds the names it rejects
  display copy: [thumbnail]
  text box: [composer]
  file ticket: [file pass, file token]
---

# An app stores files, and Studio's chat takes them

**Status:** Built and archived on 2026-12-21. Larry read Pass 1 on 2026-12-20 and 2026-12-21, and the reviews of Stage 1 and Stage 2 were applied. `/build-task` built every phase on 2026-12-21, and § *Build notes* records each, the hand-off and the close-out. It built rows RM1, RM359 and RM363 of [roadmap-pre-alpha.md](../roadmap-pre-alpha.md), which are now in its § *Shipped*. C9, a photo from a real iPhone, is that file's row RM388. The rows named things this task did not build: converting a `.docx` or a PDF (D9), and so a picture inside one (D3).

## Conventions

Each list item carries an ID: `B` for a blocker in today's code, `DI` for an item of design intent, `C` for a checkable claim, `Q` for an open question and `D` for a decision. Each series is numbered in the order its items were raised, and a number is never reused. So D2 is the second decision made, wherever its row sits, and a gap is an item removed or answered. An answered `Q` becomes a `D` whose row says which `Q` it was.

## Objective

**Studio's chat takes the files a user-developer gives it. A generated app takes its users' files too, and stores them the same way.**

One rule serves both. A file's bytes are stored in the platform's R2 bucket, and the file is recorded inside a resource, such as a journal entry or a chat post. Whoever may read that resource may get the file, and nobody else may.

In Studio:

1. **The user-developer clicks `+` in the chat's text box and picks files, or drops them on it, or pastes one into it.** They are text files, such as a Markdown file, or pictures.
2. **They post, and each file is stored when the message is posted.** It is kept as the post's text is kept, as part of the chat's history. Everyone who may read the chat may open it.
3. **The model reads each text file and sees each picture,** on the turn that takes up the post.
4. **The model copies into the app's workspace what the app's source needs,** such as a Markdown file of requirements into `docs/spec/`. A file it does not copy stays with the post only.
5. **The model can open the file from the post again on any later turn.** The chat's history gives it each file's name.

Similarly, in a generated app:

1. **A user picks or drops a file in a page of the app,** such as a photo for a journal entry.
2. **The page uploads it,** and records the file in the entry.
3. **The page shows the photo to anyone who may read the entry.** Anyone else gets nothing, even with the file's address.

## Context

Jennifer's app, and the way she works, need files:

- **Jennifer's app cannot exist without photos.** An `Entry` in Gigi Kaizen holds one or more, and her book asks that a memory's original file is kept.
- **A user-developer has a file the model should read.** It is a Markdown or text file of notes or requirements, or an SVG icon for the app's source. Few people have a whole spec before their first conversation with Studio, so this task reads text as it is and converts nothing (D9). Jennifer's chapters reach Studio as Markdown from her repo, through row RM376.
- **Much of what she has to say is about how the app looks.** She will want to show a page she likes, or a screenshot of what looks wrong.

These things in today's code stand in the way:

- **B1. The only file route serves in public.** `handlePictureUpload` and `servePicture` in `apps/nebula/src/profile-pictures.ts` store a profile picture under a random key, and whoever holds the key reads it. That is right for a public field and wrong for a photo with readers.
- **B2. An `<img>` carries no credential.** It sends no bearer token, and a scope host holds no cookie ([ADR-022](../../docs/adr/022-every-session-lives-on-the-platform-host.md)). So a plain `src` cannot load a file that only some people may read.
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

A row cited by number alone is in [roadmap-pre-alpha.md](../roadmap-pre-alpha.md).

- **After RM364**, the strict Content-Security-Policy. It shipped on 2026-12-20. A page shows a file through a `blob:` address, and the policy's `img-src` already allows `blob:` on every page, so this task changes nothing in it.
- **After [rm54-generated-apps-are-pure-vapor.md](rm54-generated-apps-are-pure-vapor.md), built 2026-12-20.** The docs this task adds teach a Vapor page.
- **Before RM360**, whose plan of stages is written from an app's spec: RM376's repo folder, or the files under `docs/spec/`, whichever the app has.
- **Before RM321**, in [rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md](../rm4-rm5-rm321-a-tenant-star-runs-the-published-app.md). It puts a picture into an app's source, and it can start from the attachment this task stores.
- **Before RM376.** Its repo folder shows the model a picture through the function DI17 writes. DI19 says which of the two homes of a spec is whose.
- **Before RM29.** Its chat is the second caller of `MessageInput` (DI22).
- **`tasks/roadmap-backlog.md`, row RM209,** calls the picture upload the last authenticated route outside `/auth/`. `/files/{id}` is another, so that wording is updated when this builds. The row's subject, profile pictures, is unchanged.
- **`tasks/roadmap-backlog.md`, rows RM233 and RM311.** A scope's teardown now also owns `files/{scope}/`. So a reaper or a sweep of scopes has to run the teardown hook or list that prefix, and bytes removed there do not come back on an undelete.

## Current state

Built already:

- **The platform bucket and its binding**, `BLOBS` in `apps/nebula/wrangler.jsonc`. Carried over. Files get a prefix of their own beside `profile-pictures/`.
- **The profile-picture routes.** Left as they are: a profile picture is public by design ([ADR-012](../../docs/adr/012-global-profile-visibility.md)). The code in `App.vue` that draws a smaller picture before the upload moves into the client, where `upload` and the profile picture both call it.
- **The platform types**, in `packages/resources/src/platform-types.ts`, with the ops a client may send for each in `PLATFORM_RESOURCE_TYPES`. Adapted: one declaration is added, `_File`, which is a value and no resource type.
- **The `AI` binding's `toMarkdown`.** Left unused. It converts a `.docx` or a PDF to Markdown, and it was run on 2026-12-19 through the REST API. D9 says why this task does not call it.
- **The default model reads pictures.** Cloudflare's page for DeepSeek V4.1 Flash 1214 lists vision, and Opus 5.5 on the alternate lane reads them too. Nothing here has sent either one a picture yet.
- **The chat's types**, `CHAT_MESSAGE_TYPES` in `apps/nebula/src/chat-constants.ts`. Adapted: `Message` gains an optional field.
- **The model's file tools and their path rule**, `assertModelPath` in `apps/nebula/src/galaxy.ts`. Carried over, and the new tool that writes into the workspace obeys the same rule.

Missing: what § *Objective* describes, and the blockers § *Context* names stand in its way.

## Design intent

### What a file is

- **DI1. A file is a value inside the resource that holds it.** The platform declares `_File`. Example: `{ id: '3f6c…', name: 'cobbler.jpg', type: 'image/jpeg', size: 4812207 }`. A resource composes with it. Example: `Entry: { text: string, photos: _File[] }`. The page mints the id ([ADR-010](../../docs/adr/010-random-opaque-keys.md)). The type is a mime type. A picture's `_File` may also name a display copy, which is stored under an id of its own. Example: `display: { id: '9b21…', type: 'image/jpeg', size: 412300 }` (DI11). `_File` is a value and no resource type, so the field holds the file whole (C6).
- **DI2. A file's permissions are the permissions of the orgTree node for the resource.** The orgTree's `read` at that resource's orgTree node decides who gets the bytes, and `write` at an orgTree node decides who may store bytes for a resource there ([ADR-025](../../docs/adr/025-fine-grained-access-is-the-orgtree.md)).
- **DI4. A file's bytes are written once, at a key the Worker builds.** The key is `files/{scope}/{fileId}`, such as `files/gigi.kaizen.dana/3f6c…`. The Worker builds it from the host's scope and the id in the request, so a request names only an id. The Worker refuses a `PUT` for an id that already holds bytes. R2 itself would take the second write, and the refusal is ours, for these reasons. A person who may `write` anywhere in the scope could otherwise replace a file in an entry they cannot write. An earlier version of the resource that holds the file has the same id, and its picture would change too, which [ADR-004](../../docs/adr/004-snodgrass-temporal-resources.md) rules out. A browser that cached the bytes would go on showing the old ones (DI8). A changed file is a new `_File` with a new id.
- **DI25. A file's id is a v4 UUID, and a retry of a stored upload succeeds.** The id has the shape `org-ops.ts` already checks for an orgTree node, and the mesh node and the Worker each refuse any other. A retry whose first `PUT` stored the bytes but lost its `201` meets DI4's refusal. So the refusal answers `409` with the stored object's size, and `upload` resolves when that size is the one its ticket named.
- **C2. Nothing this task adds changes a stored shape,** so its gate is `deploy`. `_File` is new and `Message.attachments` is optional. A ticket and the route `/files/{id}` store nothing that a mesh node reads back. Each app's ontology version moves at its next build, since the version covers the platform's declarations.
- **C6. A resource type can hold a value of another declared type whole.** A field typed as an `interface` is a reference to a resource, and stores an id. A field typed as a `type` alias of an object stores the object itself, as `_ActLink` in `platform-types.ts` is stored today. So `_File` is declared as a `type` alias. Read in `extractTypeMetadata` in `packages/ts-runtime-parser-validator/src/extract-type-metadata.ts` on 2026-12-20, and not run. An array such as `_File[]` reads the same way there: it is no reference, so it is stored whole. A query compares on no array field of any type, so no query filters on `photos`. If it is false, the fix is general: the extractor learns to store a field of any declared `type` alias whole, for every app's types, and `_File` uses that. **Run 2026-12-21: true.** `file-value.test.ts` commits an `Entry` with two `_File` values and reads both back whole, `display` included, and declaring `_File` as an `interface` reds it.

### How bytes move

- **DI5. The Worker moves bytes, and only after the page's mesh node has said yes for the caller's claims.** The mesh node is the Star for an app and the Galaxy for Studio's chat. A `PUT` or `GET` of `/files/{id}` on a host streams between the browser and R2 inside the Worker. The mesh node's tree check comes first, and a file ticket carries its answer. A file ticket is a short-lived signed token, such as `{ scope: 'gigi.kaizen.dana', id: '3f6c…', op: 'read' }`, and this file says ticket for it from here on. The page asks its mesh node over the mesh, with its own claims, for tickets. The page sends each one in the `Authorization` header, under a scheme of its own, and the Worker checks the signature and wakes no mesh node. So no address is a permission to read a file.
- **DI27. A ticket says what it lets through, and who signed it.** A ticket names the scope, the id and the op, and for a store the `size`. Its scope is always the signer's own name, `this.lmz.instanceName`, never one the caller sends, so a Galaxy cannot sign for its `.dev` Star's prefix. It carries `iss`, as an access token does, so a ticket signed on a local stack is refused on `test-nebula`. It lives five minutes, held as one constant. The mesh node signs it itself, with the key pair that signs access tokens, which every mesh node and the Worker already hold. It asks nobody.
- **DI23. A mesh node signs a ticket to read for a file a resource holds, and a ticket to store for an orgTree node the caller may write at.** A request to read names a resource, the `validFrom` of the version the page shows, and a file's id. The mesh node checks that the caller may read the resource, and signs when that version holds the file. It reads one row, by the primary key (Larry, 2026-12-21, replacing a scan of every version). The bytes in R2 have no versions. Only the resource has them, and each version names the ids it held. So a page that read a past version through `querySnapshots` names that version, and can show its picture. A request to store names an orgTree node, a new id and the size, and the mesh node signs when the caller may `write` there.

  A ticket carries the claim `typ: 'file-ticket'`, and both checks read it. `verifyAccessToken` refuses any token that carries a `typ` claim, and the ticket check refuses any token whose `typ` is not `'file-ticket'`. Without that claim, a ticket and an access token differ only in which claims each happens to carry: a ticket has no `aud`, and an access token has no `op`. That would end the day either kind gained the other's claim, such as an `aud` for RM24's visitor.

  A resource holds a file when a field its type declares as `_File` or `_File[]` holds a value whose `id` or `display.id` is the id asked for. A string field that happens to hold the id does not count. Like every member of `Resources.requests`, the request names the page's ontology version first ([ADR-024](../../docs/adr/024-two-versions-keep-an-app-in-step.md)). A read is gated on its resource's current type, and a store, which names no type, on none.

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
- **C8. Holding a `_File` value lets a person put that file in another resource they may write in the same scope.** A read ticket is signed for any resource with a version that holds the id, and the key names no orgTree node. So a file's readers come from whichever resources hold its value. Nobody learns an id except by reading a resource that holds it. A person whose `read` is later taken away still holds the id, and can write it into a resource of their own and go on reading the file. That gains them nothing: they read the bytes once, and could store them again as a new file. A file in RM29's in-app chat copied into an entry rests on this, since both are in the Star's scope. A file crosses into another scope only as a copy of its bytes under that scope's prefix, with a new id.
- **DI7. The `PUT` takes only what its ticket declared.** The Worker refuses a body whose length differs from the ticket's `size`, and the mesh node signs no ticket for a size over 25 MiB (D4).
- **DI8. A served file cannot run as a page.** Every `GET` answers with `Content-Type: application/octet-stream`, `X-Content-Type-Options: nosniff`, a `Content-Security-Policy` of `sandbox`, and `Cache-Control: private, max-age=31536000, immutable`. The Worker stores no type the uploader sent, since the type lives in the `_File` value. An uploaded HTML or SVG file fetched at its address therefore runs no script on a Star's host.
- **DI9. A page shows a file through a `blob:` address.** An `<img>` cannot send the ticket's header (B2). So the platform's client fetches the bytes with a ticket and hands the page an object URL for `src`. A `blob:` address carries none of DI8's headers and has the page's own origin, so the client sets a blob's type itself. It gives the value's `type` only to a picture type on a short list: JPEG, PNG, WebP, GIF and SVG. It shows such a blob only through an `<img>`, where an SVG runs no script. Any other file is an `application/octet-stream` blob behind `<a download>`, so it saves and never opens as a page. The browser's own cache keeps the bytes, since they never change under an id (DI4), so a second visit downloads nothing.
- **DI10. A scope's files go when the scope is deleted.** Its teardown removes everything under `files/{scope}/`, with the trailing slash. Scope names extend one another, so `files/gigi.kaizen` without the slash would also take `files/gigi.kaizen.dana/`. Each scope's own teardown takes only its own prefix. A Galaxy's deletion tears down each of its Stars too, so each Star's own teardown takes the Star's files. A file taken out of the resource that holds it keeps its bytes while the scope lives, and so does a file whose resource is deleted. An earlier version still holds the file, so a page that names that version still gets a ticket for it (DI23). Restoring the earlier version, or undeleting the resource, also makes the latest version hold the file again ([ADR-004](../../docs/adr/004-snodgrass-temporal-resources.md)). Deleting a scope is built: `ScopedMeshDO.teardownScope` wipes a mesh node's storage, after `beforeScopeTeardown` in `packages/mesh/src/scoped-mesh-do.ts`, its hook for what the mesh node holds outside its storage. The files go in that hook. It also runs when a creation writes a scope, so a new owner starts with no files.
- **DI26. The teardown's removal of files never stops the wipe.** R2 lists 1000 keys at a time, so the hook follows the listing's cursor to its end. The wipe waits on the hook, so a failure there is logged and tolerated, as the Galaxy's hook tolerates every failure today. Bytes it leaves are D7's unheld bytes.

### In a generated app

- **DI11. One call stores a file.** `resources.files.upload(file, { nodeId })` stores the bytes and resolves with the `_File` value, which the page writes into its entry. `nodeId` is an orgTree node, and decides only whether the caller may store the bytes (C8). The value is plain data and exists only once the bytes are stored. So the page writes it either way a page writes anything: in a `transaction`, or by assigning it into the store, whose own debounced write carries it. Example: `entry.photos.push(await resources.files.upload(file, { nodeId }))`. When the file is a picture wider or taller than about 1600 pixels, `upload` also draws a copy at that size in the browser, as Studio does for a profile picture today. It stores the copy's bytes under a second id, which the value's `display` holds. It rejects with a typed Error when it stored nothing ([ADR-026](../../docs/adr/026-a-client-method-resolves-its-outcome-or-rejects.md)).
- **DI24. One call gives a file's address.** `resources.files.url(resourceId, file)` resolves with the address DI9 describes, for the display copy when there is one, and for the original when the page asks for it. Calls to `url` made in the same tick share one request for tickets, so a list of forty photos asks its mesh node once. It rejects with a typed Error when the caller may not read the file.
- **DI12. The docs teach the model the whole path once,** in a page under `website/docs/nebula`. The page declares a `_File[]` field and takes a file from an `<input type="file">`. It uploads the file, writes the value it gets back into the entry in a transaction, and shows it with `FileImage` (DI21). It also says which picture is which: a profile picture or an `_About` picture is a public address for a plain `<img src>`, and every other picture is a `_File` shown with `FileImage`. Its example is checked by `@check-example`.
- **DI21. A component shows a picture, so no app writes that code.** `@lumenize/ui` gains `FileImage`, beside `Modal` and `ToastList`: `<FileImage :resource="entryId" :valid-from="entry.meta.validFrom" :file="photo" alt="Cobbler" />`. It binds its file's address to an `<img>`. It asks for its ticket and fetches the bytes only once it is near the viewport, since a `blob:` address gets none of the browser's own lazy loading. The components that come near together share one request for their tickets (DI24), and a ticket asked for just before its bytes cannot expire while it waits (Larry, 2026-12-21). It releases the address when it leaves the page, which frees memory and leaves the browser's cache as it was. Studio's chat shows a post's attachments with the same component, a picture as a small image.

### In Studio's chat

- **DI13. A post holds its files in `attachments`.** `Message` gains `attachments?: _File[]`. Everyone who reads the post reads its files, a collaborator included.
- **DI14. The chat's text box has a `+` button that takes files.** Dropping files on the text box does the same, and so does pasting one into it, such as a screenshot from the clipboard. Each chosen file shows as a chip with its name. The post is sent once every file's bytes are stored.
- **DI22. The chat's text box is a component, so an app's own chat takes files the same way.** `@lumenize/ui` gains `MessageInput`: `<MessageInput :node-id="chatNodeId" @send="post" />`. It holds everything DI14 describes. It uploads each file through DI11's `upload` to the orgTree node it is given. It emits `send` with the text and each file's `_File` value, and the caller writes the post. Studio's chat uses it in place of the `<textarea>` in `App.vue`. The chat every app includes (`tasks/roadmap-pre-alpha.md`, row RM29) is its second caller, and Studio's guidance does not teach `MessageInput` until that row builds. The list of posts above the text box stays with each caller, since that row's design decides what an app's chat shows.
- **DI15. The turn that takes up a post gets its attachments in the prompt.** A picture rides the user message as an image, as its display copy when it has one. A text, Markdown or SVG file rides it as it is, under the file's name and id. A file of any other kind rides it as one line, which gives its name and type and says the model cannot read it (D9). A `.docx` and a PDF are of that kind.
- **DI16. History carries an attachment's name, type and id, and never its bytes.** `renderHistoryBundle` adds one line for each. So every later turn knows the file exists, and sending a picture again on each turn costs nothing. The line stays true for good, since a file's bytes never change under its id (DI4).
- **DI17. A tool opens an attachment on a later turn.** `read_attachment(id)` answers a text, Markdown or SVG file as it is, or a picture as an image, as its display copy when it has one. The Galaxy finds the file among the thread's posts, which it has already read for the history, and refuses an id that no post there holds. It builds the key from its own name, never from the post. One function hands the model a picture: it takes a picture's bytes and type and returns an image part. Row RM376's repo folder uses it too. It runs under the claims of the post the turn took up, as every loop tool does.
- **DI18. A tool copies an attachment's text into the workspace.** `keep_attachment(id, path)` writes a text, Markdown or SVG file as it is, at a path `assertModelPath` allows. The model writes none of the words out. It refuses a picture, and a file the model cannot read. Each of the loop's file tools is a thin wrapper over a method, so code the model writes can call the same method once the loop runs such code (`tasks/roadmap-agent-generalization.md`, row RM30).
- **DI19. The guidance says where a kept file goes.** A Markdown file the app is built from goes under `docs/spec/`, such as `docs/spec/requirements.md`. An SVG icon goes under `src/assets/`. The copy in the workspace is the source of truth from then on, and the attachment was only its starting point. So the model edits a file under `docs/spec/` as the conversation settles things. A repo folder (RM376) is the user-developer's, and the model never writes it. Where the two disagree, the repo folder wins, since a person is still editing it. When a person attaches a file the model cannot read, the model says so and asks for it as Markdown or text.
- **DI20. Both lanes send pictures.** `ChatMessage.content` carries text and image parts, and `apps/nebula/src/messages-api.ts` maps them for the alternate lane.
- **C4. The Galaxy reads an attachment's bytes itself for its model.** A turn is already running there, so that read holds no Durable Object awake that was not already working. § *Goals* says a page full of photos does not keep the app's mesh node busy, and this read is not a page's.
- **C5. The default model, DeepSeek V4.1 Flash 1214, answers a question about a picture sent through our transport.** Cloudflare's page says it can. **Run 2026-12-21: true.** The deployed Worker `experiment-file-claims` sent a PNG of "PELICAN" and a JPEG of "QUOKKA" as `image_url` parts over the `env.AI` binding, streamed and rebuilt by `assembleStream`. The model named the word on each of seven runs, and answered `NONE` for a blank picture (`experiments/experiment-file-claims/RESULTS.md`).
- **C9. An iPhone hands a page a photo the browser can draw.** Which format a phone's file `<input>` gives, and what another browser shows for it, is not run. `upload`'s display copy and `FileImage` both rest on it. It is checked by hand on a real phone at this task's close-out, as `tasks/roadmap-pre-alpha.md` § *What Gigi Kaizen waits for* asks.

## Constraints

- [ADR-025](../../docs/adr/025-fine-grained-access-is-the-orgtree.md): the orgTree is a mesh node's one fine-grained control, so DI2 adds no check beside it.
- [ADR-023](../../docs/adr/023-the-mesh-boundary-is-crossed-at-a-bridge.md): what a caller does on its own authority goes over the mesh with its claims, so the page asks its mesh node for a ticket there.
- [ADR-006](../../docs/adr/006-resources-reference-by-id.md): a field typed as an `interface` is rewritten to an id, so `_File` is declared as a `type` alias (C6).
- `docs/vision/auth.md` § *Routes outside both sequences*, an accepted page, lists the paths that answer outside the mesh and the Registry. This task adds `/files/{id}`, checked by a ticket and not an access token, and the last phase that changes the route updates that section. `/pictures` stays as it is: D1's reasons are about a file with readers, and a profile picture is public.
- [ADR-024](../../docs/adr/024-two-versions-keep-an-app-in-step.md): a platform type's fields are added only as optional, so `_File` starts with the fields it will keep.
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
| D3 | Nothing pulls pictures out of a document (was Q5; Larry, 2026-12-20). D9 then took document conversion out whole, so a picture reaches the model only as a picture file. | **Reading the pictures out of the `.docx`,** which is a zip file: it serves one format, and the documents that need it moved to a repo. |
| D4 | The largest file is 25 MiB, held as one constant (was Q4; Larry, 2026-12-20). It takes a phone's photo, which is about 5 MB, and any text file a person attaches to a chat. | **100 MiB,** the most a Worker takes in one request on this plan: it lets a video through, and nothing here shows or converts one. |
| D6 | A file is a value inside the resource that holds it, and no resource of its own (was Q6; Larry, 2026-12-20). The page stores the bytes and then writes that resource once. The file's readers are that resource's readers, with nothing to keep in step, and its name arrives with the resource. | **A resource of its own,** named by id: a transaction before the bytes, so a `_File` could exist whose bytes never arrived. A page showing a file's name would read a second resource for each file. An app would have to put each file at the orgTree node of the resource that uses it, and nothing would make it. It would give a file its own history and a query that lists an orgTree node's files, which no one has asked for. **A key in R2 that starts with the resource's orgTree node:** a resource can move to another one, and the key would then name the old one. |
| D5 | The type's name is `_File` (was Q3; Larry, 2026-12-20). The browser's own `File` has the same `name`, `type` and `size`, and a user-developer says "file". | **`_Blob`** names how the bytes are stored, and a browser `Blob` has no `name`. **`_Media`** leaves out a document. **`_Attachment`** fits a chat post and not a profile photo. |
| D7 | Bytes that no resource holds are left where they are, and a key keeps its scope first (Larry, 2026-12-20). R2 charges about $0.015 for a GB each month, so a thousand abandoned 5 MB photos cost about 8 cents a month. The scope in the key lets one mesh node sweep its own files later, with no call to any other. | **A sweep now:** the mesh node would keep a table of the file ids it holds, written in every transaction, for a cost of cents. **A count of references in R2's metadata:** R2 changes an object's metadata only by writing the object again. **A key with no scope,** so that scopes share one file: a sweep would then ask every mesh node, and a scope's teardown could not tell which keys are its own. |
| D8 | A spec has two homes, and each belongs to one side (Larry, 2026-12-21). A file kept under `docs/spec/` is the workspace's, and the model edits it. RM376's repo folder is the user-developer's, and the model never writes it. The repo folder wins where they disagree. | **No document is copied into the workspace,** and the model reopens it from its post: one home, but the model could not edit an attached spec. **Leaving it to RM376's task file:** this file's document half would be reviewed with no stated user. |
| D9 | This task converts no document. A `.docx` or a PDF is stored on its post, and the model is told it cannot read it (Larry, 2026-12-21). Few people have a whole spec before their first conversation with Studio. The one who does, Jennifer, had Claude Code turn her chapters into Markdown in a repo (RM376). | **Converting with the `AI` binding's `toMarkdown`,** on each read, or once and stored at `files/{scope}/{id}.md`: it is support for a path few users take. It can be added later behind `read_attachment`, with no change to what is stored. |

## Phases

Each phase ends with its own tests green and a commit. A `/live` scenario is the default tier (`live.md`), and a test in a lane says why it needed no running system.

1. **The claims nobody has run are run, before anything is built on them.** C6 is proved where `_File` lands: the platform declares `_File` as a `type` alias, and a test app's type holds `photos: _File[]`. C5 is proved in a throwaway Worker, `experiments/experiment-file-claims`, deployed and then deleted from the dashboard. It sends the default model a picture through the transport in `apps/nebula/src/model-stream.ts`. Each result is written beside its claim in this file.
   - **Success criteria (capable of failing):**
     - A transaction that creates the test type with two files commits, and a read answers both `_File` values whole, `display` included.
     - A transaction whose `photos` holds a file with no `id` is refused by the validator.
     - The default model's answer names the word drawn in the picture it was sent.
   - **Mutation note:** declaring `_File` as an `interface` turns the field into a reference, and the first criterion goes red. A blank picture reds the third.
   - **A false claim stops the build.** C6 false takes the general fix C6 names. C5 false goes back to Larry before any later phase, since DI15 rests on it.

2. **A mesh node signs file tickets, and nothing else accepts one.** `Resources.requests` gains `files`, so a page calls `ctn<Star>().resources.files.tickets(ontologyVersion, { reads, stores })` through the one gate each host already has (`mesh.md` § *Object-capability access: gate once, then chain*). It gates on the version as DI23 says. A read names a resource id, a version's `validFrom` and a file id. A store names an orgTree node, a new id and a size. Signing and checking a ticket are two pure functions in `packages/resources`, built on the functions `mintAccessToken` signs with. A ticket's claims are `{ typ: 'file-ticket', iss, scope, id, op, size?, exp }`, with `scope` the signer's own name. `verifyAccessToken` in `packages/mesh/src/auth/verify.ts` gains its refusal of any token that carries `typ`.
   - **Success criteria (capable of failing):** these are a refusal table over a pure pair of functions and one request, so they run in the `apps/nebula` test-app lane. Phase 4's scenario covers the same path with real logins.
     - A member with `read` at the resource's orgTree node gets a read ticket, and a member without it gets a typed Error and no ticket.
     - A read for a file id that no version of the resource holds gets no ticket. A read for a file that the resource's first version held and its second removed gets one.
     - A read by a file's `display.id` gets a ticket. An id held only in a plain string field gets none.
     - A page on a stale ontology version gets the stale-version answer every other op gives, and no ticket.
     - A store for an id that is not a v4 UUID gets no ticket.
     - A store at an orgTree node the caller may not `write` at gets no ticket, and neither does a size over the 25 MiB constant.
     - `verifyAccessToken` answers `null` for a ticket that also carries a valid `aud`, `sub` and `access.authScope`. The ticket check refuses an access token that also carries a `scope`, `id` and `op`. Both tokens are signed with the real key, ADR-009's rung 4.
     - The ticket check refuses a ticket whose `iss` is another deployment's.
     - A ticket past its `exp` is refused. The test moves the clock with `vi.setSystemTime`.
   - **Mutation note:** dropping the lookup greens the first half of the second criterion. Looking in the latest version only reds its second half. Removing either `typ` comparison greens one of the wrong-shape tokens. Matching only `id` reds the display criterion. Each other criterion names its own check.

3. **The Worker stores and serves a file's bytes for a ticket.** `apps/nebula/src/files.ts` holds the two handlers, and `entrypoint.ts`'s route table gains `PUT` and `GET` rows for `/files/:id`. Each handler answers on a scope host or a persona host, whose scope is its `.dev` Star, and answers `404` on any other host. It takes the ticket from `Authorization`, and requires its `iss` to be this deployment's, its `scope` to be the scope the host spells, its `id` to be the path's and its `op` to match the method. The `PUT` requires `Content-Length` to equal the ticket's `size`, streams the body to `files/{scope}/{id}`, and refuses an id that already holds bytes with R2's conditional put, answering `409` with the stored size (DI25). The `GET` streams the object with DI8's headers. The test apps' `test/wrangler.jsonc` files bind no bucket today, so this phase adds `BLOBS` to the ones its lane uses. No log line carries the header or the request's URL.
   - **Success criteria (capable of failing):** a refusal table again, in the same lane, with tickets a real node signed.
     - A `PUT` then a `GET` answer the same bytes. The `GET` carries `Content-Type: application/octet-stream`, `nosniff`, `Content-Security-Policy: sandbox` and `Cache-Control: private, max-age=31536000, immutable`, whatever type the `PUT` sent.
     - A `GET` for an id never stored answers `404` through the real route, which proves the lane's bucket is bound.
     - A second `PUT` to the same id is refused with `409` and the stored size, and the first bytes are still served.
     - A ticket for another scope, another id or the other op is refused, and so is a request with no ticket. A Galaxy's ticket is refused on its `.dev` Star's host and on a persona host of that Star.
     - A `PUT` and a `GET` on a persona host store and serve under its `.dev` Star's prefix. The platform host answers `404`.
     - A body shorter or longer than the ticket's `size` is refused, and nothing is stored.
     - `npm run audit:do-http` passes. Its fourth check fails when a file outside its named forwards makes a Durable Object stub, so it is the proof that `files.ts` wakes no mesh node. Run on 2026-12-21 at `38f627e`, before this phase: `audit:do-http passed`, exit 0.
   - **Mutation note:** removing the scope comparison lets a ticket from one Star read another's key. Removing the conditional lets the second `PUT` overwrite. Each header is asserted by name.
   - **Standing guidance, changed here because no later phase adds a route:** `docs/vision/auth.md` § *Routes outside both sequences* gains `/files/{id}`. Its opening counts the paths and says the Worker matches them before it looks at the host, and `/files` makes both false, so the opening is rewritten with no count. Its `/pictures` bullet stays, signed-URL clause included, since D1's reasons are about a file with readers. Also, the header comment of `entrypoint.ts` lists it, and `tasks/roadmap-backlog.md` row RM209 loses "the last authenticated route".

4. **A page stores a file and gets it back, and a scope's files go with the scope.** The client gains `resources.files.upload` and `resources.files.url` as DI11 and DI24 describe them. The code that draws a smaller picture moves out of `App.vue` into the client, and Studio's profile picture calls it there. `Star` and `Galaxy` remove everything under `files/{scope}/` in `beforeScopeTeardown`, as DI10 and DI26 say. The Galaxy has that hook today, and the Star gains it.
   - **Success criteria (capable of failing):** a `/live` scenario, `file-roundtrip`, with two real logins in one Star and a real JPEG wider than 1600 pixels.
     - Member A uploads it and pushes the value into an entry through the store. A second page of A's reads the entry, and `url` for the original answers bytes whose hash is the file's.
     - The value's `display` names a second id whose bytes are a smaller picture.
     - Member B, who holds no `read` at the entry's orgTree node, is rejected by `url` with a typed Error. B's plain `fetch` of `/files/{id}` is refused.
     - A grants B `read`, and B's `url` then answers the bytes.
     - A second store ticket for the same id, with other bytes, is refused at the `PUT`, and `url` still answers the first file's hash. Two `PUT`s sent at once for one fresh id get one `201` and one `409`. This limb is here and not only in Phase 3's lane so that Phase 8's deployed pass runs it against real R2.
     - Each rejection the scenario meets carries `retryable`, as ADR-026 asks.
     - Forty `url` calls in one tick reach the mesh node as one `tickets` call, read from the Worker's logs.
     - `scope-teardown` gains a limb. It uploads a file into an app's `.dev` Star and one into a second app's, and asks for a read ticket for each. After the first app is deleted, the ticket held from before gets `404`, and the second app's file is still served. The ticket lives five minutes, so the limb needs no new one after the scope is gone.
     - In the test-app lane, a scope's teardown leaves no key under its prefix. It leaves `u.g.s10`'s keys alone when `u.g.s1` is torn down, and leaves its parent Galaxy's. The lane seeds more than 1000 keys, so the listing's cursor is followed. A bucket that throws on `delete` still lets the wipe finish. The harness cannot list the bucket, which is why the prefix cases are in a lane.
   - **Mutation note:** writing the entry before the `PUT` is not caught here, and Phase 6's order check catches it. Skipping the display copy reds the second criterion. Removing the same-tick batch makes forty calls. A teardown that deletes `files/` whole, or drops the prefix's trailing slash, reds `u.g.s10`'s keys. Stopping at the first page of the listing leaves keys. Letting the hook's error escape stops the wipe. Removing the conditional put reds the concurrent `PUT`s.

5. **An app shows a picture with one component, and the model is taught the whole path.** `@lumenize/ui` gains `FileImage` (DI21). A page under `website/docs/nebula` teaches DI12's path, and its example is checked by `@check-example`. The guidance tree is generated from that folder, so the model reads the page on its next turn.
   - **Success criteria (capable of failing):**
     - A `/live` UI scenario, `file-image-shows`: a page with forty `FileImage`s shows a picture with a natural width above zero for a reader, and an empty frame for a person without `read`. The mesh node logs one `tickets` call for the pictures near the viewport, naming fewer than forty reads.
     - An image far below the viewport has fetched no bytes until it is scrolled to, read from the page's network record.
     - In the same scenario, the page scrolls to the last image. Its natural width is above zero, and the mesh node logs a second `tickets` call.
     - `npm run test:doc` passes with the new page's example. It passes on today's tree too, so it gates only once the page exists.
     - A `/live` scenario with the real model: asked for a journal whose entries take photos, the built app's source holds a `_File[]` field and a `FileImage`. This gates on a request that names the feature, so the model's freedom does not decide it.
   - **Mutation note:** fetching at mount reds the second criterion. Asking at mount reds the first criterion's count. Removing the page from `website/docs/nebula` reds the model's limb. A `FileImage` that binds the `/files/{id}` address itself shows nothing, since an `<img>` sends no ticket.

6. **Studio's chat takes files.** `Message` gains `attachments?: _File[]`. `@lumenize/ui` gains `MessageInput` (DI14, DI22), and Studio's chat uses it in place of the `<textarea>`. A post shows its attachments: a picture through `FileImage`, and any other file as its name, which downloads it.
   - **Success criteria (capable of failing):** a `/live` UI scenario, `chat-takes-files`, with the owner and a collaborator.
     - The owner picks a PNG with `+`, drops a Markdown file on the text box and pastes a second PNG. Each shows as a chip, and the post that follows holds all of them.
     - After a reload the post shows both pictures and the Markdown file's name. The collaborator's page shows the same.
     - A file over 25 MiB shows an error on its chip, and no post is written while it is there.
     - Typed text with no file still posts, and the turn starts as it does today.
     - A 20 MiB file's `PUT` logs its `201` before the post's commit, and before the turn starts, read in order from the Worker's logs. A reload alone cannot see this, because a `PUT` that finishes late still leaves a whole picture.
     - An attached `.html` file and an `.svg` file each set a marker in the page if their script runs. Each is clicked in the post, and the marker is never set.
   - **Mutation note:** resolving `upload` when its ticket arrives reds the log order. Dropping `download` from a non-picture's link reds the marker. Dropping the paste handler reds the first criterion's third file.

7. **The model reads what the chat was given.** `ChatMessage.content` carries text and image parts, and `messages-api.ts` maps them for the alternate lane (DI20). The turn that takes up a post gets its attachments as DI15 says. History carries one line for each (DI16). The loop gains `read_attachment` and `keep_attachment`, each a thin wrapper over a method (DI17, DI18). The guidance gains DI19's rules.
   - **Success criteria (capable of failing):**
     - A `/live` scenario, `model-sees-a-file`, with the real model: a post holds a picture of a drawn word and asks for the word, and the reply holds it. A second post holds a Markdown file with a unique word and asks for it, and the reply holds it. A third post holds a `.docx`, and the prompt its turn was sent holds the line that names it unreadable, read from the turn's `attachments` log line.
     - In the same scenario, a post asks the model to keep the Markdown file as the app's spec. A file under `docs/spec/` in the workspace then holds the unique word.
     - Which tool the model picks on a later turn cannot be asked of the real model, so these run in the lane that scripts the model's output behind the real commit path. `read_attachment` answers the Markdown file as it is. `keep_attachment` writes the file's bytes unchanged, refuses a picture and a `.docx`, and refuses a path `assertModelPath` refuses. Both refuse an id from another thread.
     - A pure test of `renderHistoryBundle`: a post with two attachments adds two lines holding each name, type and id, and no line holds file content.
     - A pure test of `messages-api.ts`: an image part maps to the alternate lane's image block.
   - **Mutation note:** sending the picture's name without its bytes reds the first criterion. A `keep_attachment` that returns the text for the model to write reds the equality check only when the model changes a word, so the lane test compares bytes. Putting a file's text into the history line reds the pure test.

8. **Close-out.** The registry is swept, the deployed-only paths are run, and the hand check is done.
   - **Success criteria (capable of failing):**
     - `drive.ts all` passes locally on the final tree.
     - `deploy-test.sh` prints that the test Worker matches `HEAD`, and this task's scenarios pass against it. They include `file-roundtrip`, whose last limb holds the teardown of a scope's files (§ *Build notes*, Phase 4). The deployed pass is owed because this task adds a route, response headers and writes to R2 (`live.md`).
     - `node scripts/issues.mjs --worker test-nebula --since <the pass's start>` shows no new issue.
     - C9, by hand on a real iPhone: a photo taken in the app's page uploads and shows, in Safari and in the page opened on a desktop Chrome. Larry or Jennifer does this, and the result is written beside C9.
     - No task handle is left in source: `grep -nE '\b(DI|[SDQCB])([1-9][0-9]*)\b|\bPhase[ -][0-9]+\b|\bChild [0-9]+\b'` over the changed source files prints nothing that names this file's items. This is `workflow.md`'s pattern. It has nothing to run against until the source exists.
     - Rows RM1, RM359 and RM363 are marked shipped, and RM321's row says it starts from a stored attachment.
   - **Mutation note:** a deployed pass run before the self-check matches `HEAD` passes against the old deploy, which is why the first line of that criterion is the match.

## Non-goals

- **Video.** § *Beyond this task* says why it is not a larger `_File`.
- **A sweep of bytes no resource holds,** and any count of references (D7).
- **Reading a cached file with no ticket.** § *Beyond this task* names what would call for it.
- **Converting a `.docx` or a PDF,** and so pulling a picture out of one (D9, D3).
- **A picture copied into an app's source.** RM321 builds it on `keep_attachment`.
- **A ticket for a visitor who logged in nowhere.** RM24, in `tasks/roadmap-pre-alpha-fast-follow.md`.
- **Metering or a ceiling on a scope's storage,** erasing a file for good, a file shared between scopes, and converting a phone's photo format. Each is a design consideration above.

## Open questions

None. Each question raised is now a row in § *Decisions*.

## Build notes

### Phase 1

- **Retro.** C5 and C6 both hold, so no phase changes. A picture of 480×200 cost about 200 prompt tokens, and a repeat read 192 of them from the cache.
- **Changed from the file: the extractor names a field's declared alias.** DI23 signs a read only for a file held in a field "its type declares as `_File` or `_File[]`". The field map a mesh node holds could not say so: it read `photos: _File[]` and `tags: string[]` alike, as `unsupported`, `an array`. `FieldInfo` gains an optional `declared`, which names the innermost `type` alias a field or an array's elements are declared as: `_File` for `cover: _File`, and for `cover: Cover` beside `type Cover = _File`, and `_File[]` for `photos: _File[]`. Phase 2 reads it. It is general, so `stage: Stage` now carries `declared: 'Stage'` too. It rides the row's `fields`, which every ontology row already stores, so C2 holds.
- **Changed from the file: the guard in `apps/nebula/src/platform-types.ts`** required each entry to declare an `export interface`. It now takes an `export type` as well, since `_File` is the first alias with an entry of its own.
- **Mutations.** `_File` as an `interface`: `file-value.test.ts`'s commit test reds on `TransactionRefusedError`, and `platform-types.test.ts`'s value test reds on its relationships. `id?` in the declaration: the no-id test reds, the create having committed. Dropping `declared` from the alias branch or from `arrayOf`, or letting the outer alias win, reds `fields.test.ts`'s new test.
- **For Larry.** Delete the Worker `experiment-file-claims` from the dashboard.

### Phase 2

- **Changed from the file: the `typ` check is one parameter of the shared verify.** The phase put a `typ` refusal in `verifyAccessToken` and a `typ` comparison in the ticket check. `signDeploymentJwt` and `verifyDeploymentJwt`, in `packages/mesh/src/auth/deployment-keys.ts`, now hold the deployment's key pair for both kinds, and `mintAccessToken` and `verifyAccessToken` call them. `verifyDeploymentJwt` takes the `typ` its caller expects and refuses any other, so a token with no `typ` passes only a caller that names none. A third kind of token cannot forget its check. Imported keys are kept by PEM for the isolate's life.
- **Changed from the file: one read of each resource per call.** A page asks for many files of one resource at once. The request judges `read` and scans the resource's versions once, collecting every held `id` and `display.id`, and answers each file from that set.
- **The criterion's plain string field gained an object field beside it.** The scan reads only an `id` on an object, so an id in a string field is never found, and with the string field alone the field filter had no test that could fail. The test also holds an id in `tag: { id, label }`, which a scan of every field would match.
- **Tests that inventory the door gained `files`:** `resources-door.test.ts`, `galaxy-resource-surface.test.ts`, the B5 reasons in `scope-isolation.test.ts`, and `version-rule.test.ts`'s gated members, whose row for `files` reds when the version gate is dropped.
- **For Larry: a field a later version removed.** A read finds `_File` fields from the resource's current type and scans every version for them. A file held in a field that a later version dropped or renamed is not found, so its read gets no ticket. Under expand-and-contract a field is dropped only at the contract step. The fix is to read each version's own `_File` fields, which the facet does not hold today.
- **Retro.** `/simplify` merged the v4 id check with `org-ops.ts`'s `validateNodeId` into `isV4Uuid`. Its pass on one untouched file picked `packages/mesh/src/auth/schemas.ts` and made no edit: its DDL is the Registry's migration list, which changes only by migration.
- **Runs.**
  - The suites of `ts-runtime-parser-validator`, `resources`, `mesh` and `apps/nebula` are green. `apps/nebula` was red only on the four inventories above until they gained `files`.
  - Every token's check moved, so these scenarios ran by name, all green:
    - `impersonation-expiry` and `session-survives-token-lapse`
    - `persona-host` and `host-rule`
    - `star-serves-current-ontology` and `app-creates-its-nodes`
  - The full sweep runs after Phase 6.
- **Mutations.** Each of these reds `file-tickets.test.ts`:
  - no `read` check: the member gets a ticket.
  - every id counted as held: the unheld id gets one.
  - only the latest version scanned: the removed file gets none.
  - no `display.id` collected: the display copy gets none.
  - every field scanned: the tag's id gets one.
  - no version gate: the stale page gets a ticket.
  - no v4 check, no size limit, or no `write` check: that store gets one.
  - any `typ` accepted when none is asked for: `verifyAccessToken` takes the ticket.
  - any `typ` accepted when one is asked for: the ticket check takes the access token.
  - no `iss` check: the other deployment's ticket passes.
  - the test's `setSystemTime` deleted: the expired ticket passes.

### Phase 3

- **Changed from the file: the header the ticket rides is built in one place.** `FILE_TICKET_SCHEME` and `fileTicketAuthorization(ticket)` live in `file-tickets.ts` beside the verify, so the client of Phase 4 writes the header the Worker parses. The parse stays in `files.ts`.
- **A `PUT` with no body stores an empty object.** R2's `put` takes a `null` value, so a ticket for size 0 needs no fallback body.
- **`docs/vision/auth.md` § *Routes outside both sequences*** lists `/files/{id}` and opens with no count. Its `/pictures` bullet lost the sentence on a signed URL retiring it, to stay inside the file's 80 KB budget; backlog row RM209 still says so. RM209 also no longer calls `PUT /pictures` the last authenticated route outside `/auth/`.
- **Seen by `/simplify` and not edited, as backlog candidates.**
  - The rule that a persona's host acts at its `.dev` Star's scope is written in `files.ts`'s `hostScope`, the Worker's `/gateway/*` step, `worker-token.ts` and `test-auth.ts`. One helper beside `parseHost` in `packages/mesh/src/auth/hosts.ts` would hold it. The Worker's gateway step is on every page's path, so the merge would widen this phase's runs.
  - A served file carries no `ETag` and answers no `Range` or conditional request, so a video seeks by downloading it whole. `BLOBS.get(key, { range: request.headers, onlyIf: request.headers })` is the shape.
  - `files.ts` refuses with `{ error }`, and `profile-pictures.ts` with `{ error, error_description }`.
- **The pass on one untouched file picked `packages/resources/src/org-tree.ts`** and made no edit: nearly every scenario reads the orgTree, so an edit there would widen the phase's runs.
- **Runs.** The suites of `resources` and `apps/nebula` are green. The Worker's route table changed, so the scenarios that drive its host routing and the picture route ran by name, all green:
  - `hosts-and-frames` and `host-rule`
  - `persona-host` and `studio-shows-names`
- **Mutations.** Each of these reds `file-bytes.test.ts`:
  - no scope comparison: the Galaxy's ticket stores on its `.dev` Star's host and on a persona host.
  - no id comparison: a ticket for one id stores another.
  - no op comparison: a read ticket stores, and a store ticket reads.
  - no `If-None-Match` condition: the second `PUT` answers 201.
  - no length comparison: the short and the long body are stored.
  - each of the four served headers removed: its own assertion.
  - a persona host taken as its own label's scope: its `PUT` is refused.

### Phase 4

- **Changed from the file: the teardown limb lives in `file-roundtrip`, not in `scope-teardown`.** A read ticket is signed only for a file some version of a resource holds in a `_File` field, so the limb needs an app whose ontology declares one. `scope-teardown` builds no app and boots without Docker, and `file-roundtrip` already builds one. The limb holds a read ticket for the deleted app's picture, which answers `200` before the deletion and `404` after it. The second app builds nothing either, so its file is checked by a fresh store ticket: the `PUT` answers `409` with the stored size, which the Worker reads from the object's `head`.
- **Changed from the file: the client-safe half of `file-tickets.ts` moved to `file-wire.ts`.** `file-tickets.ts` imports the `@lumenize/mesh` root barrel to sign, which a page cannot load (`mesh.md` § *Package dependency direction*). `file-wire.ts` holds `_File` and `isFileId`. It also holds the header's scheme and builder, the 25 MiB constant and the ticket's lifetime. Each importer takes them from there. `@lumenize/resources/client` exports `fileTicketAuthorization`, which the scenario's own `PUT`s use.
- **An edit outside the packages the file names: `@lumenize/mesh/client` exports `createNetworkError`.** `upload` and `url` reject a failed `fetch` with the web's `NetworkError`, as ADR-026 asks, and the factory was not exported.
- **A page's policy refuses a `fetch` of a `blob:` address, and lets an `<img>` load one.** `img-src` lists `blob:` and `connect-src` does not (`packages/mesh/src/auth/page-policy.ts`). So `url`'s address works where an app uses it, and the scenario reads the bytes from the Blob the page kept, through an init script that records each `URL.createObjectURL`.
- **`upload` resends a `PUT` once after a network failure, and takes a `409` whose stored size equals its bytes' as stored.** A `PUT` whose answer was lost may have stored the bytes, and only the retry learns that. A lane test, `file-upload.test.ts`, holds it, since no running system can drop an answer on cue. Its header says so.
- **`resources.files` is on the page's own surface only.** `surfaceOf` leaves it out, as it does `permissionAt`, because a ticket is good only on the host that signed it. The surface inventory in `client-resources.test.ts` lists `files`, checks that each member rejects rather than throws, and checks that another mesh node's surface lacks it.
- **The criterion's `retryable` is read as ADR-026 reads it.** Each rejection the scenario meets carries `retryable` only where the same call may succeed later with nothing changed. B's `PermissionDeniedError` carries no `retryable` key, and the scenario asserts its absence, since B's `url` succeeds only after A changes the grant.
- **A creation's teardown removes the scope's files too.** `teardownScope` runs at a creation as at a deletion, so a new scope lists its own prefix once. That is why the mutation widening the prefix to every scope reds early: creating the second app removes the first app's picture.
- **`/simplify` kept these edits.** `#fetchFile` holds the `GET` and the `PUT`. `scopeFilesPrefix` holds the trailing slash for the ticket's key and the teardown. The Star passes `env.BLOBS` itself, and the failing bucket is the baseline Star's own `beforeScopeTeardown`, no longer a production seam only a test used. The guard in `#clientFiles` for another mesh node went, since `surfaceOf` leaves `files` off every other surface.
- **Seen by `/simplify` and not edited, as backlog candidates.**
  - `url` hands back only a `blob:` address, so an app that wants the bytes, to hash or draw them, cannot get them past the page's policy. A `blob(resourceId, file)` beside `url`, with `url` built on it, closes the gap.
  - The origin `ClientResources` builds a file's address from repeats `MeshClient`'s `baseUrl` default, and the new `http` option threads `baseUrl` and `fetch` past it. A read-only origin and `fetch` on `MeshClient` would let the plane take both from its Client. That is Mesh product feedback.
  - `refusalOf` in `client-files.ts` and `uploadRefusal` in `apps/nebula/src/studio-client.ts` both map a refused answer to an Error, and differ on a `401`: the first marks it `retryable`, the second makes it a `LoginRequiredError`.
  - The same file asked for in one tick is fetched once per call, and its read ticket asked for once per call. A list showing one photo on every row pays for each.
  - `_File`'s TypeScript type in `file-wire.ts` and its declaration in `platform-types.ts` are kept the same by hand.
  - A scope's files could be removed in `scopeLifecycleHooks.teardown`, once for every tier and only at a deletion, instead of in each host's `beforeScopeTeardown`.
- **The pass on one untouched file picked `apps/nebula/src/chat-ontology.ts`** and made no edit: it is one function returning a committed row.
- **Runs.** The suites of `resources`, `mesh` and `apps/nebula` are green, and Studio's `vue-tsc` is clean. The Client changed, so `drive.ts all --fast` ran: 81 of 81 green, one parked. `file-roundtrip`, which needs Docker, ran by name and passed with every limb. The picture scenarios and `scope-teardown` are container-free, so the fast sweep covered them.
- **Mutations.** Each of these reds `file-teardown.test.ts` on its own assertion's message:
  - the prefix's trailing slash dropped: the sibling `s10`'s keys go.
  - the listing stopped at its first page: the torn-down Star's keys stay.
  - the removal's error let escape: the wiped Star's probe stays.
  - the Galaxy's call removed: the torn-down Galaxy's keys stay.
  - the Star's call removed: the torn-down Star's keys stay.

  Each of these reds `file-upload.test.ts`:
  - no resend after a network failure.
  - a `409` refused as a failure.
  - any `409` taken as stored, whatever its size.
  - no check of the 25 MiB limit.

  Each of these reds `file-roundtrip` on its own limb's `✗` line:
  - `url` serving the display copy for the original.
  - `upload` drawing no display copy.
  - the tickets call signing a read without the `read` check.
  - the `PUT` with no `If-None-Match` condition.
  - `url` sending a tickets call per call.
  - the Star's file removal skipped.
  - the teardown's prefix widened to every scope.

### Phase 5

- **`FileImage` reads the store that `createLumenizeUi` provides, and takes the Client from it.** The plugin now provides the `store` it is handed under `LUMENIZE_STORE`, and `clientOf(store)` from `@lumenize/resources/frontend` answers the Client the factory built beside it. So an app writes no prop for the Client, and a component outside a page that installs the plugin finds no store. `clientOf` throws for a store the factory did not build.
- **`url` gained `fetchAfter` and `signal`.** `FileImage` asks for its ticket at mount and passes a promise its `IntersectionObserver` settles at 200 pixels from the viewport. `url` fetches the bytes once that settles, and asks for a fresh ticket first when more than 270 seconds have passed since the first. Aborting `signal` rejects with `AbortError`, which `FileImage` does when it unmounts or its file changes, so a component that leaves the page before its picture nears the viewport fetches nothing. `@lumenize/mesh/client` now exports `createAbortError` for it, an edit outside the packages the file names.
- **The docs page's examples are code that ran.** `website/docs/nebula/files.md` checks its ontology block and its whole `EntryPhotos.vue` against `apps/nebula/harness/fixtures/journal/`, and `file-image-shows` builds those two files into its app and adds the photos through that component's own file input. A `vue` block is matched exactly, with no normalizing, which was checked by changing one class in the doc: the check failed. The page's two smaller examples became prose, so no `@skip-check` block was added.
- **The guidance names the page in two places.** `apps/nebula/platform/AGENTS.md` points at `.platform/docs/files.md` beside the other docs pages, and a bullet beside `Modal`'s names `FileImage` and says an `<img src="/files/…">` shows nothing. `api-reference.md` gained a `client.resources.files` section, whose two signatures are checked against `client-files.ts`.
- **A stale doc block from Phase 1, fixed here.** Phase 1 added `declared` to `FieldShape`, and `website/docs/ts-runtime-parser-validator/api-reference.md` still showed the type without it, so `npm run test:doc` was red before this phase began. The block now matches, and the page's `fields` bullet says what `declared` names.
- **`file-roundtrip`'s accept steps moved into `acceptInviteInBrowser`** in `harness/lib/browser.ts`, which `file-image-shows` shares.
- **For Larry: the real model learned the path from the guidance, and without it built its own.** With the page in the tree, the first turn read `.platform/docs/files.md`, declared `photos: _File[]` and imported `FileImage`. With the page, the AGENTS.md lines and the api-reference section removed from the embed, the model asked first, then wrote a `src/photos.ts` of its own and no `FileImage`. That is the outcome DI12 exists to prevent.
- **Settled at the hand-off, below: one reviewer proposed dropping `fetchAfter`, which DI21 decided.** The `/simplify` altitude reviewer argued that a shared observer could call `url` on first sight, so the pictures near the viewport would share one tickets request and a ticket would never wait. That would remove `fetchAfter`, the re-ask after 270 seconds, and the limb and the test that cover them. A list of 500 would then sign tickets only for what is seen, where today it signs 500 at mount. DI21 says the component asks at mount and asks again for a lapsed ticket, so the build kept that. The shared observer landed either way, so the change is small if you want it.
- **`/simplify` changed these.**
  - `FileImage`'s `watch` named its sources as one getter returning a new array, so Vue saw a change on every re-run: a fresh `_File` object from a store update refetched every picture in a list. It now names each source. Two reviewers found it.
  - One `IntersectionObserver` for every `FileImage`, in `packages/ui/src/near-viewport.ts`, so pictures that come near the viewport together settle in one callback and their re-asks share one request. A refused picture stops being watched. `FileImage` lost two pieces of state that `src` and the abort signal already held, and reads the Client once, in setup.
  - `url` rejects with the Client's own `AbortError` whichever wait an abort ends, the `GET` included. `untilAborted` no longer leaves a rejected ticket request unhandled when the signal was already aborted.
  - `harness/lib/browser.ts` gained `invitedLink` and `openConnected`, which `file-roundtrip` and `file-image-shows` share. The journal scenario waits through `waitForReply` in `harness/lib/replies.ts`, instead of a copy of `studio-guidance-loop`'s loop.
  - The pass on a file the phase did not touch picked `packages/resources/src/query/writer-note.ts`, 40 lines with nothing to simplify. No edit.
- **Backlog candidates `/simplify` recorded, not edited.** About ten scenarios repeat the consent-card clicks `acceptInviteInBrowser` now holds, `store-answers-in-values.ts` repeats the invite-link block, and `studio-guidance-loop.ts` keeps its own copy of the reply wait. `client-resources.ts`'s `disconnectedBeforeAccept` builds an `AbortError` by hand where `createAbortError` now serves.
- **Which run this phase chose.** The store factory gained `clientOf`, a lookup the factory fills, so the full `drive.ts all --fast` this would owe is left to Phase 6's full sweep (Larry, 2026-12-21: the longer sweeps may run after a few phases). This phase ran by name the scenarios that touch files: `file-image-shows`, `file-roundtrip` and `studio-builds-photo-journal`.
- **Mutations run.**
  - `url`: `no-wait` (the `fetchAfter` wait removed) and `no-race` (the wait not bounded by the signal), each caught by the `files.url` test, before and after `/simplify`.
  - `file-image-shows`: `fi-no-transaction` caught on limb 1; `fi-three` (tickets per call, `FileImage` without `fetchAfter`, the read check skipped) caught on limbs 2, 3 and 5 at once; `fi-no-reask` caught on limb 4.
  - `studio-builds-photo-journal`: `no-files-guidance` caught on both limbs.
- **Retro notes.**
  - All five `file-image-shows` limbs passed on first write, so each was mutated. Two mutations reddened their own limbs and were still reported with no verdict: Playwright's own `waitForFunction` timeout fired before `within`, and its message named no subject. The waits now let `within` bound them.
  - The first table for the guidance mutation read its `from` strings from the embed it mutated, so the restore could not find them. The embed is generated, so `gen-platform.mjs` restored it exactly. The table now computes each string from the sources.
  - One limb waits out the ticket's five minutes, so the scenario runs about six and a half minutes, and every mutation of it pays that wait.

### Phase 6

- **`MessageInput` uploads each file the moment it is added, and `send` waits for every upload.** A chip holds its upload's promise, and `send` emits only once each has stored its bytes, so a post never names bytes the Worker lacks. A file over `MAX_FILE_BYTES` is refused on its chip before any upload starts, labelled from the constant. Any other failure shows its own message. Adding or removing a chip does nothing while a send waits, so the chips it will clear stay as they were.
- **A post's files render in Studio's bubble.** A picture shows through `FileImage`. Any other file is a link whose click asks `files.url` for its bytes and saves them under the file's name. `isPictureType` in `client-files.ts` makes that choice, from the same set `url` uses to type a blob, so the two never disagree.
- **Studio's vite proxy had no `/files` row.** Every upload was refused with `404` until it gained one beside `/pictures`, in `npm run dev` as in the harness. Production serves Studio from the Worker, where the route already answered. This was a gap in the environment, not a helper, so the fix is the proxy row.
- **For Larry: the task file's mutation for the marker limb cannot red it.** It says dropping `download` from a non-picture's link reds the marker. `url` already gives such a file's blob `application/octet-stream`, and Chrome saves that bytes with no `download` attribute too, so no script runs either way. Dropping `download` reds only the saved file's name, which the limb now asserts. The marker reds once the blob also carries the file's own type, so that pair is the marker's mutation. Two defences stand, and the limb proves each.
- **Settled at the hand-off, below: two reviewers proposed a `FileLink` component in `@lumenize/ui`.** `download()` in `App.vue` is the recipe `website/docs/nebula/files.md` § *Any other file* teaches in prose, and every generated app that shows attachments will write it again. A `FileLink` beside `FileImage` would hold it once, and the page and the guidance would teach the component. DI22 names Studio and RM29's chat as the callers. The build kept the function in Studio, since the component changes what the page and the guidance teach.
- **The Client's full-queue refusal also raises `QuotaExceededError`.** So a chip cannot read that name as "too big". `MessageInput` compares the file's size with `MAX_FILE_BYTES` before it uploads, and shows any upload's own message.
- **Limb 5 holds the page's `PUT` for 3 s.** Locally a 20 MiB `PUT` lands in milliseconds, so without the hold a send that did not wait would still log in the right order by chance. The hold lets either order arrive, as the network can in either venue (`live-scenarios.md`). The limb asserts that the hold held a `PUT` for its 3 s, after the store has logged. The first cut lifted the hold when the post committed, which under the mutation came before the `PUT` left the page, so the `PUT` passed unheld and the limb failed on the hold's own check.
- **`/simplify` edited outside the diff in two places.** `drawPngs` in `harness/lib/browser.ts` draws the test pictures, and `file-image-shows.ts` now calls it in place of its own copy. The untouched file drawn at random was `packages/resources/src/query/indexes.ts`, and it found nothing to change.
- **Mutations run.** Each was run against `chat-takes-files` with `scripts/mutate.mjs`, and each was caught on its own limb's message:
  - `send` emits past a chip's error: limb 3.
  - `canSend` refuses text with no file: limb 4.
  - The blob of any file carries the file's own type: limb 6's marker. The first run timed out on the next click, since the `.html` blob opened as a page. The limb now checks after each click.
  - No paste handler: limb 1.
  - The post's bubble renders no attachments: limb 2.
  - `download()` sets no `download` name: limb 6's saved name.
  - `upload` resolves once its ticket arrives: limb 5's order.
  - A combined table of the last three was refused once for an empty `to`, then dropped, since each ran alone.
- **Backlog candidates `/simplify` recorded and did not edit:**
  - An `AbortSignal` on `files.upload`, so removing a chip stops its upload. Today the bytes still land and no resource holds them.
  - One by-path route list read by both `entrypoint.ts` and Studio's vite proxy, which lacked `/files` until this phase.
  - The large test files written to disk and handed to Playwright by path, rather than as base64 through `evaluate`.
- **The sweep.** This phase changed Studio's source and the composer that 20 scenarios type into, so it ran the full `drive.ts all`. All 105 passed in 71.5 minutes, with the two redeploy scenarios parked as always. It also covers Phase 5's owed sweep.

### Phase 7

- **Settled at the hand-off, below: the turn record is a log line.** The criterion reads the `.docx`'s line "from the turn record". The prompt a turn was sent lives in its row in the Galaxy's storage, which no Client reads. So the Galaxy logs `nebula.Galaxy.turn` `attachments` for each post with files, with the line the prompt says of each file and none of a file's content, and the scenario reads that. The lane test reads the prompt itself, through `takeSeenMessagesForTest`.
- **Settled at the hand-off, below: DI19's repo-folder sentence is not in the guidance yet.** It describes RM376's repo folder, which does not exist. The guidance would tell the model about a folder it never sees. RM376's build adds the sentence.
- **Settled at the hand-off, below: a large picture with no display copy goes to the model whole.** A GIF, and any picture a browser could not decode, has no display copy (DI15), so a 20 MiB one is sent as 20 MiB of base64. The model's own limit on an image then refuses the request, and the turn fails with the provider's error. Nothing here checks first. A candidate backlog row: send such a picture as its line, as an unreadable file is.
- **A text file past 64 KiB is cut in the prompt, with a line saying so.** `ATTACHMENT_TEXT_LIMIT` sets it, about 16,000 tokens. `keep_attachment` still copies the whole file. The task file set no bound; one was needed, since a 25 MiB text file would otherwise fill the context.
- **A turn keeps a picture by its file id, never its bytes.** The row, the rounds and the stored prompt hold `{ type: 'image', mediaType, fileId }`. `callModel` reads the bytes in from R2 for each request, through `readScopeFile` under the Galaxy's own name, and each lane maps them: an `image_url` with a `data:` address on the default lane, an image block on the Messages lane. A rebuild after an eviction therefore needs nothing the rounds lack.
- **`read_attachment` answers a picture in two messages.** A tool's result is text on both lanes, so the result says the picture follows, and a user message after it carries the picture. The text of a text file is kept as a blob under the round, as `read_file`'s is, and `readOids` reads both back.
- **`writeSource`'s commit became `#commitSource`, which `keepAttachment` shares.** It takes bytes as well as text, so a kept file's bytes reach the Workspace unchanged.
- **Retro:** the whole source change type-checked on its first write, against a copy of `src` outside the watched tree while Phase 6's sweep ran.
- **Mutations run** (each CAUGHT unless noted):
  - Pure (`unit`):
    - `h-name-only` (the history line gives only the name)
    - `k-text-types` (SVG and JSON read as unreadable)
    - `k-ext` (a typeless `.md` read as unreadable)
    - `cut` (no cut past the bound)
    - `no-fence` (the text with no fence)
    - `no-display` (the original shown in place of its display copy)
    - `no-read-in` (a stored picture left unread)
    - `cc-lane` (the default lane drops the `data:` address)
    - `msg-lane` (the Messages lane drops the image block)
  - Type-level: `lane-type` widens `toMessagesRequest` to `any[]`, and `npm run type-check` fails on the test that holds both lanes to `SentMessage[]`.
  - Lane (`baseline`):
    - `prompt-no-text`
    - `prompt-no-picture`
    - `prompt-no-unreadable`
    - `read-pic-name-only` (the picture's line with no picture after it)
    - `keep-reencode` (the kept bytes decoded and rewritten with LF line ends)
    - `keep-no-kind` (a picture kept)
    - `keep-no-path` (the path rule skipped)
    - `any-thread` (an id no post holds answered)
    - `history-none` (no attachment lines in a later turn's history)
    - `read-own-name` (the bytes read under another app's name, which finds no file)
    - `tool-no-text` (the spec's text left out of the rebuilt tool result)
  - Scenario limbs (`model-sees-a-file`, real model):
    - `s-limb1b` (the picture's bytes replaced by text before either lane) reds limb 1: the model answered that the image did not come through.
    - `s-limb2` (the Markdown file's text left empty) reds limb 2.
    - `s-limb3` (the unreadable line names the file only) reds limb 3.
    - `s-limb4` (`keep_attachment` writes no bytes) reds limb 4.
    - `s-limb1` SURVIVED: it drops the picture from the first prompt and keeps the line saying a picture follows. The model still named the word, most likely by calling `read_attachment` for it, which DI17 offers on any turn. Limb 1 therefore proves the model sees the picture, not which of the two paths carried it. The lane test's `prompt-no-picture` covers the prompt path.
- **Six inventory tests named the tool list or the chat-floor surface, and each gained the two new names:** `chat-trigger`'s T9 and `waiting-posts`' closing case (the tools a turn is offered), `resources-door`'s and `scope-isolation`'s B5 surfaces, and `galaxy-resource-surface`'s chat set and loop deps. Each is an inventory meant to change with the surface. `security.md`'s list of the entries `requireChatFloor` admits gained the two names as well.
- **Runs.**
  - `apps/nebula` `npm test`: 183 files, 1859 passed and 2 skipped after the inventories were updated (Phase 6: 180 files, 1848).
  - `packages/resources` `npm test`: 433 passed, 1 skipped.
  - Scenarios by name, since `callModel` changed for every turn, all passed in 5.0 min:
    - `model-sees-a-file` and `chat-takes-files`
    - `studio-codegen-rest` and `studio-guidance-loop`
    - `four-party-chat`
    - `waiting-posts-answered` and `closing-step`
  - The closing sweep covers the rest of the registry.
- **`/simplify` kept these edits.** A stored picture reaching either lane is now a type error, not a runtime throw: `withPictureBytes` returns `SentMessage[]`, which both lanes take. One function, `openAttachment`, decides how a file is read, and `read_attachment` and the prompt both call it. `promptAttachments` reads its text files in parallel. The Galaxy reads a file's bytes through one `#readFile`. A post's files come through one `attachmentsOf`.
- **`/simplify` saw these, and they were left alone** (backlog candidates):
  - `picturePart` has its own chunked base64 loop. `bytesToBase64` in `packages/structured-clone/src/base64.ts` does the same and uses the native `toBase64` when the runtime has one, but it is not exported, and that package is outside this phase.
  - A `read_file` and a `read_attachment` result both name their blob `oid`, while a write's result names a commit `oid`. So `readOids` and the rebuild pick blobs by tool name. A field of their own, `blob`, would let one rebuild step serve every tool that reads a blob.
  - The Messages lane could carry a picture inside its `tool_result`, so the two-message shape is needed only by the default lane. A `tool` message carrying parts would move that split into `chatCompletionsMessages`.
  - Each `read_attachment` and `keep_attachment` call reads the whole thread again through `#thread()`. This is CPU only, and the calls are rare.
  - Each model call reads every picture in the turn from R2 again. That follows from keeping pictures by id.
- **The random `/simplify` pick was `apps/nebula/src/entrypoint.ts`, and nothing was edited.** It is the Worker's entry, which every scenario's requests pass through, so an edit there would widen this phase's run to `drive.ts all --fast`.

### The verifier panel

The panel read each phase against its criteria. Phases 4 and 7 did not conform, and the rest did. Each finding below was fixed, recorded here, or kept as a backlog candidate.

- **Fixed: a picture read put a user message among a round's tool results.** In a round with several calls, `rebuildTurn` pushed the picture's user message right after its own result, ahead of the next call's result. Both lanes refuse that order. Every user message a round adds now waits until the round's last result, the build feedback included. `attachments.test.ts` holds the order on both lanes, with the picture before the next round and after a round that ended the turn.
- **Fixed: `file-roundtrip`'s teardown limb could not pass deployed.** A Galaxy's deletion takes its certificate, so no request reaches the deleted `.dev` host. Deployed, the limb now reads the test bucket with `wrangler r2 object get` before and after the deletion. The second app is deleted in a `finally`, so a failure no longer leaves it behind.
- **Fixed: a text file whose bytes could not be read stopped the turn before its row existed,** so the post got no reply. The prompt now carries the line "Attached {label}: its bytes could not be read." and the turn runs.
- **Fixed: the Runs bullets of Phases 2, 3 and 4.** Phase 7's prose fix replaced each with Phase 7's, and each is restored from its own commit.
- **Fixed: `audit:do-http` failed on Phase 4's `#fetchFile`.** A Client's own `fetch` runs in a page, so the audit's new `CLIENT_FETCHES` table names it, with the receiver it must call.
- **Fixed, smaller:**
  - `FileRequests.tickets`' JSDoc no longer says the mesh node refuses an id it signed before. The Worker's conditional put refuses one.
  - `platform-types.ts`' header names `_File`, and its guard's comment says "interface or type".
  - `file-image-shows` counts distinct `at` values, after `settleForAbsence()`.
  - `chat-takes-files` limb 4 no longer compares the harness clock with the Worker's.
  - `files.md` and `AGENTS.md` say to give a `FileImage` a height, since a picture with no height is near the viewport at mount.
  - `AGENTS.md` no longer restates what the two tools' descriptions say, and the `keep_attachment` description no longer restates the guidance's "source of truth".
  - Phase 8's deployed criterion names `file-roundtrip` in place of `scope-teardown`.
- **Recorded, not changed:**
  - A store ticket held across a teardown can still store bytes under the scope's prefix for its five minutes. No resource holds them, so no read ticket is signed for them. A teardown between a refused put and its `head` leaves the `409` without a size.
  - Phase 3 dropped `auth.md`'s sentence "The verified token says whose upload it is." The clause after it carries the fact.
  - R2's conditional put is checked deployed only by `file-roundtrip`'s concurrent-PUT limb, in the deployed pass.
  - `model-sees-a-file` limb 3 reads the log's `lines`, not the prompt. The lane's `prompt-no-unreadable` covers the prompt.
  - `chat-takes-files` limb 6's `.svg` half cannot red: Studio shows an SVG only as an `<img>`, which runs no script. Limb 3's two guards were not mutated one at a time.
- **Backlog candidates from the panel:**
  - A Universe's teardown leaves `files/{universe}/`, since only the Star and the Galaxy remove a scope's files. No page stores files there today. Moving the removal into `scopeLifecycleHooks.teardown` covers every tier.
  - A field declared `readonly _File[]`, or a `_File` inside an inline object, is not counted as holding a file, so its read gets no ticket.
  - No bound covers the total of a post's text files, only each one.
  - The closing step names the posts it is shown by their text alone, not their files.
  - `FileImage` does not retry a `retryable` failure.
  - A refused post loses its chips along with its text.
  - `packages/ui`'s description, and the guidance on `createLumenizeUi`, do not say `FileImage` needs its store.
- **Mutations run on the fixes** (each CAUGHT):
  - `pic-in-place` (the picture pushed beside its result) reds "the rebuilt order".
  - `no-end-flush` (round's messages held to the turn's end) reds "the picture before round 2".
  - `no-final-flush` reds "the picture after a closing round".
  - `unread-through` (the read's rejection let through) reds on the read's error.
  - `client-receiver` (the audit's `#fetchFile` on `globalThis.fetch`) fails `audit:do-http`.

### Decisions at the hand-off

- **A picture past 3.75 MiB that has no display copy reaches the model as a line** (Larry, 2026-12-21). Before, it was sent whole and a provider refused the request, so the post got no answer. It reaches GIFs, pictures no larger than 1600 pixels, and pictures a browser could not decode. The line reads "{label}: this picture is too large to show you. Ask for a smaller copy, such as a JPEG under 3.75 MiB." `ATTACHMENT_PICTURE_LIMIT` sets the bound, which is 5 MB once base64-encoded, Amazon Bedrock's per-image limit and the smallest Claude's platforms document. The Claude API's is 10 MB. No limit for the default DeepSeek lane was found. `openAttachment` checks what is shown, the display copy when there is one, so `read_attachment` and the prompt agree. Its mutations:
  - `no-size-check` reds "the lines past the bound" in `attachments.test.ts`, and "reading a picture past the bound" in `attachment-tools.test.ts`.
  - `measure-original` (the original measured in place of its display copy) reds "the lines past the bound".
- **`FileImage` asks for its ticket only near the viewport, and `fetchAfter` is gone** (Larry, 2026-12-21, reversing DI21's ask at mount). A list of 500 asked the Star for 500 read tickets at mount, most of them never used. The `IntersectionObserver` that every `FileImage` shares settles the pictures that come near together in one callback, so their tickets still share one request. A ticket asked for just before its `GET` cannot lapse while it waits, so `url`'s re-ask after 270 s and its `fetchAfter` option were deleted, with `file-image-shows`' wait past the ticket's lifetime. DI21, Phase 5's criteria, `api-reference.md`, `files.md` and the `files.url` lane test now say so.
  - `files.url`: `no-race` (the ticket's ask not bounded by the signal) reds "the aborted call".
  - `file-image-shows`: `fi-each-own` (each ticket asked alone) reds limb 2's one call, `fi-at-mount` (`url` called at mount) reds limb 2's count of forty, and `fi-unwatch` (the observer disconnected after its first callback) reds limb 4.
- **`@lumenize/ui` gains `FileLink`, and Studio's chat uses it in place of `download()`** (Larry, 2026-12-21). `<FileLink :resource="entry.id" :file="notes" />` shows the file's name, and a click saves the original under that name. A refusal emits `error`, as `FileImage`'s does. `files.md` § *Any other file* and `platform/AGENTS.md` teach it, so a generated app no longer writes the recipe. Neither carries a checked block for it: `files.md` names it in a sentence, as its section on `FileImage` does. `chat-takes-files`' limb on an attached `.html` file drives it.
  - `chat-takes-files`: `fl-no-name` (no `download` name on the link) reds "the .html file should be saved under its own name".
- **A read ticket names the version the page shows, and the version is required** (Larry, 2026-12-21). The mesh node scanned every version of the resource to find the file, so an entry edited 200 times cost 200 rows for each ticket. Now `FileReadRequest` carries `validFrom`, and the mesh node reads that one row by the primary key. A version named here is the `meta.validFrom` beside the value the page shows, from the store or from a `querySnapshots` row, so the model has no choice to make. Larry asked why it would be optional: naming the latest costs the same one row, so it is not. `files.url` takes `{ id, validFrom }`, ADR-006's reference to a version, and `FileImage` and `FileLink` take a required `valid-from`. A `FileImage` not yet showing asks again when `validFrom` changes, since a page that adds a photo by a store write shows the value before the commit's `validFrom` arrives. One already showing keeps its bytes. `files.md`, `api-reference.md` and `platform/AGENTS.md` teach it.
  - `file-tickets`, each mutation caught at its own label:
    - `latest-not-named` reds "the past version's file".
    - `every-version` reds "the latest, which removed it".
    - `no-version-null` reds "a moment that is no version".
    - `no-validfrom-check` reds "a read naming no version".
    - `every-id-held` reds "the id no version holds".
  - The first run of those had three REFUSED: `errorOf` and `claimsOf` failed in their own unlabelled check, so the helpers now take the limb's label.
  - The `deleted = 0` condition in `Snapshots.fileIdsAt` has no test. A tombstone's value is empty, so it holds no file either way, and the condition only chooses which refusal is given.
- **The `.docx` limb reads the turn's `attachments` log line, and the criterion now says so** (Larry, 2026-12-21). The prompt a turn was sent lives in the Galaxy's storage, which no Client reads. The line is written from the output of `promptAttachments`, which also builds the prompt, so it says what the model was sent, and it carries no content of a file. A read of the stored turn would be a Galaxy surface with no product use.
- **RM376 writes the guidance line for which spec wins** (Larry, 2026-12-21). DI19 here left the line to RM376's build, and DI10 of `tasks/rm376-studio-clones-and-pulls-an-external-git-repo.md` left it to DI19, so neither wrote it. The line describes RM376's mount, which RM376's D3 names `.references/` and calls a reference, where DI19 says "repo folder". This build writes no guidance for it, and its report tells RM376's session.


### Close-out

- **Closing suites, after the last edit, on `d0b70bd`:**
  - `resources`: 433 tests passed in 23 files, 1 skipped.
  - `apps/nebula` `npm test`: 1863 tests passed in 182 files, 2 skipped.
  - `mesh` `npm test` passed.
  - The `chromium` and `ui-smoke` projects: 61 tests passed in 21 files.
- **The closing sweep** ran `drive.ts all --rerun` and passed 106 of 106, with the two redeploy scenarios parked. `links-sign-in-once` failed once and passed on the rerun with nothing changed, so it is a flake. Its limb 3 waited 120 s for a login email that Resend had accepted and never delivered.
- **The deployed pass.** `deploy-test.sh` deployed `d0b70bd`, and its self-check matched `HEAD`. This task's scenarios then passed against it in 17.2 min, and the run ordered 4 certificate packs:
  - `file-roundtrip`, its teardown limb included
  - `file-image-shows` and `chat-takes-files`
  - `model-sees-a-file` and `studio-builds-photo-journal`
- **Workers Issues on `test-nebula` since 00:43:28Z** are all recurring and first seen before this build: `scope-deleted`, `galaxy-reset`, the old-schema errors such as `no such column: latest`, and scanner traffic. Nothing is new.
- **C9 waits** on a photo taken on a real iPhone, by Larry or Jennifer. It is row RM388 of `tasks/roadmap-pre-alpha.md`.
- **What the close-out changed:**
  - RM1, RM359 and RM363 moved to § *Shipped* in `roadmap-pre-alpha.md`, and its line on a real phone's camera points at C9.
  - RM321's section in `roadmap-pre-alpha-fast-follow.md` starts from a stored attachment, and keeps the display copy in place of a second shrink.
  - Rows RM381 to RM387 in `tasks/roadmap-backlog.md` hold the panel's and `/simplify`'s candidates, and RM311's link points at the archived file.

## Phase Retro

1. **What did we learn?**
   - The default model reads a picture sent as an `image_url` part over the `env.AI` binding, and a picture of 480×200 costs about 200 prompt tokens (C5, C6).
   - A read ticket has to name the version the page shows. A scan of every version cost one row per version for each ticket, and the version is already in the page's hands as `meta.validFrom`.
   - R2's conditional put is what stops a store ticket from writing twice. No mesh node keeps a record of the ids it signed.
   - Deployed, a deleted app's `.dev` host has no certificate, so no request reaches it. The teardown limb reads the test bucket with `wrangler r2 object get` there instead.
   - Asking for a ticket only near the viewport costs a list of 500 a few tickets, where asking at mount cost 500, and a ticket asked for just before its `GET` cannot lapse.
2. **What did we struggle with?**
   - Ordering the messages of a round on both lanes. A picture read put a user message among a round's tool results, which both providers refuse, and only the verifier panel saw it.
   - Assertion helpers shared by many limbs. `claimsOf` and `errorOf` checked something of their own with no label, so three mutations failed there and came back REFUSED. The helpers now take the caller's label.
   - Playwright's own `waitForFunction` timeout fired before `within` did, and its message named no subject, so two caught mutations read as runs with no verdict.
   - A mutation table read its `from` strings from the generated embed it mutated, so its restore could not find them.
3. **Did any tests fail unexpectedly?**
   - Four tests that inventory the plane's door went red when `files` joined it, as an inventory should.
   - `audit:do-http` failed on `#fetchFile`, a Client's own `fetch` in a page, which its tables had no row for.
   - In the closing sweep, `links-sign-in-once` waited 120 s for an email Resend had accepted. It passed on the rerun with nothing changed, so it is a flake, and none of this build's code is on its path.
4. **Impact on follow-on work?**
   - RM321 starts from a stored attachment, and its section in `roadmap-pre-alpha-fast-follow.md` now says so.
   - RM376 writes the guidance line for which spec wins. Its file links this one, which moved to `tasks/archive/`.
   - RM29's chat is `MessageInput`'s second caller.
   - Rows RM381 to RM387 in `tasks/roadmap-backlog.md`.
   - C9 waits on a real iPhone, in Larry's hands or Jennifer's, as row RM388 of `tasks/roadmap-pre-alpha.md`.
5. **Process changes?**
   - `testing.md` § *Tests must be capable of failing* now says that an assertion helper shared by several tests takes its caller's label into every message it throws. `scripts/mutate.mjs` matches `expect` against that message, so an unlabelled helper cannot say which call failed.
   - `live-scenarios.md` § *Timing a limb against the code it drives* now says that a Playwright wait inside `within` passes `{ timeout: 0 }`. Playwright's own timeout otherwise ends the wait first, with a message that names nothing.
