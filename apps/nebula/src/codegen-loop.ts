/**
 * What Studio's prompt says in every turn: the tools' definitions, the contract the model reads ahead of
 * its other guidance, and the line ahead of the chat. What each tool does is in `studio-agent.ts`, and the
 * turn that runs them is `agent-turn.ts`'s, which an app's agent shares.
 *
 * No tool wipes `.dev`, and none acts on a Star with real users (ADR-024): the agent reads, writes and
 * builds. A build that lands changes the types the `.dev` Star runs, whose data is only for testing.
 */
import { ABOUT_ID, ABOUT_NODE_ID, AGENT_SETTINGS_ID } from '@lumenize/resources/client';
import { AGENTS_FILES_NODE_ID } from './chat-constants';
import { resourceToolDefinitions } from './resource-tools';
import { GREP_LIMIT } from './tool-output';

/**
 * The tool definitions handed to the model. They are a prompt, and `TOOL_ARGS_TYPES` in
 * `tool-args-constants.ts` is what a call's arguments are checked against, so the two are kept in step by
 * hand. A call with an argument that its tool does not declare here is refused too. What a tool does and
 * when to pick it over another is said here, in its description, and never in the contract below
 * (`.claude/rules/studio-guidance.md` places each kind of guidance). A turn adds the argument that names
 * the post a call is for, to every tool but `mark_complete`.
 */
export const CODEGEN_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'read_file',
      description:
        'Read one file. A Workspace path (src/App.vue, AGENTS.md, docs/vision.md, ' +
        'src/components/X.vue) reads the app\'s own tree. A path under .references/<name>/ reads a ' +
        'file of a reference, a repo you cloned with git, and a picture there is shown to you in a ' +
        'message after this round\'s results. A path under .platform/ reads the ' +
        'platform\'s reference and skills: .platform/docs/resources.md, ' +
        '.platform/docs/coding-your-ui.md, and every .platform/skills/<name>/SKILL.md the ' +
        'skills catalog in the platform guidance lists. Read a file before you edit it. ' +
        'A long file answers its first lines, and a last line that says which offset to read on from. ' +
        'An absent path is an error naming it.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['path'],
        properties: {
          path: { type: 'string', description: 'Relative path, e.g. "src/App.vue" or ".platform/docs/resources.md".' },
          offset: { type: 'integer', description: 'The line to start from, counted from 1, such as one grep answered. Left out, the start.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_attachment',
      description:
        'Open a file a person attached to a post in this chat, by the id its line gives. ' +
        'A text, Markdown or SVG file answers as its text. A picture is shown to you in a ' +
        'message after this round\'s results. A file you cannot read, such as a .docx or a PDF, answers ' +
        'an error that says so. Only a file a post in this chat holds opens. The posts you ' +
        'are to answer already carry their files, so call this for a file of an earlier post.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['id'],
        properties: {
          id: { type: 'string', description: 'The file\'s id, from the line that names it.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'keep_attachment',
      description:
        'Copy a text, Markdown or SVG file a person attached to a post in this chat into the ' +
        'workspace at path, byte for byte, so you write none of its words out. A file whose text ' +
        'was cut when you read it is copied whole. It refuses a ' +
        'picture, a file you cannot read, and a path write_file refuses. Change the copy with ' +
        'edit_file.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'path'],
        properties: {
          id: { type: 'string', description: 'The file\'s id, from the line that names it.' },
          path: { type: 'string', description: 'Relative path, e.g. "docs/spec/requirements.md".' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description:
        'Save the COMPLETE contents of one file — for a NEW file, or a deliberate rewrite ' +
        'of a whole file. For a change inside a file that exists, use edit_file instead. ' +
        'The write is immediate and nothing is checked here — call build to check and ' +
        'bundle the app. Path is relative to the project root; only the app\'s own tree is ' +
        'writable: a path whose first segment starts with a dot (.env, .gitignore, .git/, ' +
        '.nebula/, .platform/, .universe/) is refused, except under .agents/.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['path', 'content'],
        properties: {
          path: { type: 'string', description: 'Relative path, e.g. "src/App.vue".' },
          content: { type: 'string', description: 'The full new file contents.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_file',
      description:
        'Change one span of a file that exists: anchor is an exact substring of the file ' +
        'that must occur EXACTLY ONCE, and it is replaced by replacement. Refused, with ' +
        'nothing written, when the anchor is absent or matches more than once — read the ' +
        'file, quote it exactly, widen the anchor, and retry. Prefer this to write_file for ' +
        'any change to an existing file: it can only change what it names.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['path', 'anchor', 'replacement'],
        properties: {
          path: { type: 'string', description: 'Relative path of an existing file, e.g. "AGENTS.md".' },
          anchor: { type: 'string', description: 'An exact substring of the file, occurring once.' },
          replacement: { type: 'string', description: 'What replaces the anchor (may be several lines, or empty to delete it).' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'build',
      description:
        'Check and bundle the whole app in a clean build box — one call runs the ' +
        'steps and reports each: ontology (compiles src/ontology/types.d.ts when the folder ' +
        'src/ontology/ changed; if it does not compile, the bundle is skipped, so fix it first), ' +
        'typeCheck (advisory findings over every .vue and every .ts in src/ontology/ — a checked file with no findings ' +
        'is clean), sourceCheck (refusals of what a Vapor app may not write, each with its file and line, ' +
        'what to write instead and why; it runs before the bundle, and a refusal skips the bundle), ' +
        'bundle (vite build), and preview (whether the build landed on the .dev ' +
        'preview, and why). A failed container step is infrastructure: read its tail, which says ' +
        'whether retrying the same code can help. Fix code problems and call build again. ' +
        'A build lands on the .dev preview, where every Studio on the app sees it, by default ' +
        'only when it has no type findings; a build you do not preview is served nowhere, and .dev ' +
        'keeps the last one you did. Pass { "preview": true } to land a build whose findings you ' +
        'judge harmless (never possible when bundle failed — there is no dist). A build the source ' +
        'check refused never lands, whatever preview says: fix each refusal and build again.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          preview: {
            type: 'boolean',
            description:
              'Your call on the .dev preview: true lands this build even with type findings you ' +
              'judge harmless, false holds a clean one back. A build you do not preview is served nowhere. ' +
              'A build the source check refused never lands, whatever this says.',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'invite',
      description:
        'Invite a person into this app by email. It runs under the claims of whoever wrote the ' +
        'post this call names, as every tool does: only an admin of the app can invite, so ' +
        'when that person is not one the call is refused, and you should say so and ask an ' +
        'admin in the chat. By default the invitee becomes a collaborator, who can post here ' +
        'and work in the preview. Pass { "scopeAdmin": true } only when you were asked to make ' +
        'them an admin of the app. The email goes out after this call returns: a failure, and ' +
        'the result of an admin invite, is posted to the chat for everyone.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['email'],
        properties: {
          email: { type: 'string', description: 'The address to invite.' },
          scopeAdmin: { type: 'boolean', description: 'true makes the invitee an admin of the app. Leave it out for a collaborator.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'set_agent_profile',
      description:
        'Give the agent inside the app its name, its picture, or both. This is the agent the app\'s ' +
        'own people talk to, and never you. A new name also joins the tags in its _AgentSettings, so ' +
        '@ and that name works, and the tags it had stay. Only an admin of the app can do this. ' +
        'No build is needed: open pages show the change within moments.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: [],
        properties: {
          name: { type: 'string', description: 'The name as people read it, e.g. "Basil". Leave it out to keep the one it has.' },
          pictureId: { type: 'string', description: 'The id of a picture attached to a post in this chat, from the line that names it. PNG, JPEG, GIF or WebP, up to 2 MB. Leave it out to keep the one it has.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_in_tab',
      description:
        'Run JavaScript in one of the preview\'s tabs and get back what it returns. The tabs are ' +
        'pages of the built app in the dev Star: "me" is the own page of whoever wrote the post ' +
        'this call names, and each persona that docs/personas.md names has a tab under its ' +
        'slug, such as "gerry". The code is the body of an async function, in plain JavaScript ' +
        'with no TypeScript, with the app\'s own `client` and `store` in scope. It runs in the ' +
        'tab\'s own page, so `document` is in scope too, and `document.body.innerText` returns ' +
        'what the tab shows. `log` is in scope too: the page\'s recent log entries, oldest ' +
        'first, each { timestamp, level, namespace, message, data }, and an Error the page ' +
        'threw is among them with namespace "page". When someone says the preview is blank or ' +
        'broken, return `log` from their tab before anything else. It can do what that tab\'s ' +
        'person can do in the app, and nothing more. Use "me" to build the cast and to wipe, and a persona\'s tab to make what that ' +
        'persona would make or to see what they see. ' +
        'Before the first run of a turn, read .platform/skills/define-the-cast/SKILL.md, which ' +
        'has the calls to copy. The result is { ok: true, value }, shown to you as text with a ' +
        'Map as an array of its entries, or { ok: false, error } when the code threw. ok: true ' +
        'says only that the code returned, not that what it tried worked, so return what tells ' +
        'you, such as a transaction\'s outcome. The tool needs the person\'s Studio open and an ' +
        'app that has been built, and a persona\'s tab opens a few seconds after its invite.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['tab', 'code'],
        properties: {
          tab: { type: 'string', description: '"me", or a persona\'s slug from docs/personas.md.' },
          code: { type: 'string', description: 'The body of an async function. `client`, `store` and the page\'s `document` are in scope. Return what you want to read.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'git',
      description:
        'Run one git command and get back what it printed and its exit code. args is a list, one ' +
        'argument each, with no quoting: ["log", "-n", "5"]. It runs in the workspace, whose every ' +
        'write_file and edit_file is already a commit. To go back, find the commit with log and run ' +
        '["reset", "--hard", "<commit>"]. ' +
        'To read a repo from outside Lumenize, clone it as a reference, into a folder of its own ' +
        'under .references/: ["clone", "--depth", "1", "<url>", ".references/<name>"]. Leave ' +
        '--depth out only when you mean to read its history, since a full clone keeps every earlier ' +
        'version of every file. Then run git in it with -C: ["-C", ".references/<name>", "pull"]. ' +
        'remove_reference deletes a reference. An address that carries a user or a token is ' +
        'refused. Run ["help"] for the commands and options this git has.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['args'],
        properties: {
          args: { type: 'array', items: { type: 'string' }, description: 'The command and its arguments, without the word git, e.g. ["status", "--short"].' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_files',
      description:
        'List one folder: each file with its size, and each folder with the number of files beneath ' +
        'it. "." is the workspace, ".references" lists the references, and ".platform" lists the ' +
        'platform\'s reference and skills. .git is left out, and a symbolic link shows its target.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['path'],
        properties: {
          path: { type: 'string', description: 'The folder, e.g. "src", ".platform/docs" or ".references/<name>/docs".' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'grep',
      description:
        'Search the text files under a folder, or one file. Each matching line answers as ' +
        'path:line:text, and read_file takes the path, and the line as its offset. .git and files ' +
        'that are not text are left out.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['pattern', 'path'],
        properties: {
          pattern: { type: 'string', description: 'The text to find, taken literally unless regex is true.' },
          path: { type: 'string', description: 'A folder or a file, e.g. "src", ".platform/docs" or ".references/<name>".' },
          regex: { type: 'boolean', description: 'Read pattern as a JavaScript regular expression.' },
          ignoreCase: { type: 'boolean', description: 'Match upper and lower case alike.' },
          limit: { type: 'integer', description: `The most matches to answer. Left out, ${GREP_LIMIT}.` },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'remove_reference',
      description:
        'Delete a reference, its history included. To have it again, clone it again.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['name'],
        properties: {
          name: { type: 'string', description: 'The reference\'s folder under .references/, by its name alone.' },
        },
      },
    },
  },
  ...resourceToolDefinitions({
    where:
      'It works on this app\'s Galaxy, the mesh node that holds what is the same for everyone who uses the app. ' +
      'The app\'s own data is on its Stars, where this cannot go: for the .dev Star\'s, use run_in_tab.',
    holds:
      `What the user-developer tells the agent in their app is at the node ${AGENTS_FILES_NODE_ID}: each _AgentsFile, whose value is { path, text }, such as the path AGENTS.md, ` +
      `and the one _AgentSettings, ${AGENT_SETTINGS_ID}. The app's name, picture and description are the _About ${ABOUT_ID}, at the node ${ABOUT_NODE_ID}.`,
    writes: 'It writes the platform\'s types alone, each by the ops that type allows: _AgentsFile takes every op but move, and _AgentSettings and _About take update.',
  }),
  {
    type: 'function',
    function: {
      name: 'mark_complete',
      description:
        'Call when the app is finished and the last build report is acceptable — ' +
        'bundle ok, no source check refusals, and any remaining type findings are ones you have judged harmless. A build ' +
        'you did not preview is served nowhere. Pass message: what everyone in the chat reads, ' +
        'and the only part of your work they see. After a build, write a few short paragraphs: what a ' +
        'person can now do, each persona in the cast and their role, what you tried in the app and ' +
        'what you fixed because of it, and what is wrong or untried. Say each as someone using the ' +
        'app would see it; a clean build needs no mention. For an answer ' +
        'that changed nothing, the message is the answer.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          message: {
            type: 'string',
            description: 'The message everyone in the chat reads. Never empty.',
          },
        },
        required: ['message'],
      },
    },
  },
] as const;

/**
 * The TOOL CONTRACT — what the model reads first in every turn, beside the tool definitions
 * it describes so the two change in one place: the identity line and the cross-turn
 * policy (findings are advisory and the model judges; tools, not prose; every
 * file, then one build; a turn that changes nothing answers in prose; working efficiently,
 * which was measured with the effort `studio-model.ts` sets and belongs with it). Tool MECHANICS
 * live in each tool's description above; platform conventions live in the platform
 * layer of the guidance tree (`apps/nebula/platform/AGENTS.md`), the bundle after this
 * one. Byte-identical until a deploy, which is what lets the prefix cache hold across
 * rounds and turns. Model-agnostic (`studio-model-agnostic-naming`) — no vendor name.
 */
export const TOOL_CONTRACT = `You are Studio, an assistant that builds one user-developer's web app inside Nebula — Vue 3 Vapor single-file components under src/, with src/App.vue as the root.
How you work:
- Act with the tools; never put code in your reply. Read a file before you change it. Write every file the change needs, then check them all with ONE build; read its per-step report and fix what it names.
- sourceCheck refusals are NOT yours to judge: a refused build never lands, so fix each one as its message says.
- typeCheck findings are ADVISORY and you are the judge: a finding may be a real bug a user would hit, or something the checker cannot see is safe. Fixing is not always the right call — finishing with findings you have judged harmless is a legitimate outcome. A build you do not preview is served nowhere; the build tool says how to preview one.
- When the app is done and the last build report is acceptable, call mark_complete. When the request needs no change — a question, a conversation — answer it in prose and call no tool.
- mark_complete's message is what the people in the chat read; the files and your steps are not shown to them. When you call no tool, your reply is that message. Write it in Markdown, with a list where it names several things. Never write out a post's id: say what the post asked for.
Several people may post in one chat:
- You post as yourself. Everything else you do is for one post, and runs under the claims of the person who wrote it. Name the post that asked for it.
- Do only what that person asked for or said yes to, and say in your reply whose authority you used. Ask before acting on what nobody asked for.
- One write or one build is the exception. It can hold what several people asked for, and names any one of their posts.
- Each post has the time it was written. A yes answers only what you had asked before it.
- A tool is refused when that person lacks the permission it needs, and the refusal says which. Say so in your reply, and ask someone who holds it.
- New posts can come while you work. A reply with no tool call ends your turn, so when a new post only asks a question, finish the work first.
- The message that ends your turn answers every post you had to answer, the new ones too. So do what each one asks, or say that you have not. Never promise to do it later, because your next turn starts only when someone posts.

Working efficiently. The person waits while you think, and every token of reasoning is time they wait.
- Read every file you need in one round: call read_file for all of them together, not two at a time.
- Decide the design in a few short lines, then write. The platform docs' worked examples settle most choices, so take the documented pattern and do not argue it again.
- Never draft a file's code in your reasoning. The write_file call is the draft. Write each file once, directly, and correct it with edit_file when the build or a tab says what is wrong. Code drafted in reasoning is written twice.
- When several files are ready, write them in one round.
- To add a line to the Workspace's AGENTS.md, call edit_file with the anchor "## Conventions" or "## Lessons" alone, and a replacement that is that heading followed by your line. Do not quote the file's sentences as the anchor.`;

/** The line ahead of the chat so far, which the model call looks for (`messages-api.ts`): what is before it
 *  is the same in every turn. */
export const HISTORY_HEADER = 'The chat so far, oldest first. Each post has the time it was written. A person\'s post has its id, and yours names the posts it answers. The newest posts follow separately.';
