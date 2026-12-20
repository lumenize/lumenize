/**
 * The Vapor check: what a pure Vapor app must not hold, found in parsed source.
 *
 * A pure Vapor app mounts with `createVaporApp`, installs no `vaporInteropPlugin`, and ships no
 * virtual-DOM runtime. The Vapor compiler lets some constructs through in silence: they compile,
 * the build is green, and at run time they do nothing or the wrong thing. This check refuses each
 * one it knows, with a message an agent can fix the line from: where and what, what to write
 * instead, and why.
 *
 * Each refusal is measured on the pinned Vue version in the `chromium` project
 * (`test/chromium/vapor-constructs.test.ts`), and its message is tested in the `offline` project
 * (`test/offline/vapor-check.test.ts`). A construct that works on a newer pin leaves the list.
 *
 * One kind is not read from source. `vdom-in-bundle` is a hit of `./render-check`'s `findRenderer`
 * on the built bundle, which the build job turns into a refusal of the same step (`./job.ts`). Only a
 * real `vite build` makes such a bundle, so the `build-box` scenario measures it, where a local
 * module re-exports `vue` and `main.ts` mounts through it with `createApp`.
 *
 * It reads PARSED source, never text: a `.vue` through `@vue/compiler-sfc`'s `parse`, whose
 * template AST holds every directive, and each script through its `babelParse`. So the same word
 * in a comment, a string or a plain attribute is not refused. `npm run audit:vapor` in
 * `apps/nebula` runs it over our own pages. Runs under plain Node, and imports only what the build
 * box's `/build` resolves too (`container/compiler/package.json`), so the generated-app build can
 * run the same module.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { babelParse, parse } from '@vue/compiler-sfc';

/** One construct a pure Vapor app must not hold, with what to write in its place. */
export interface VaporRefusal {
  /** Which refusal, for a test or a tool that counts them. */
  kind: VaporRefusalKind;
  /** The file, relative to the tree the check was given, as `src/App.vue`. */
  file: string;
  /** The 1-based line in that file. */
  line: number;
  /** The construct as written, as `import { Trash2 } from 'lucide-vue-next'`. */
  found: string;
  /** The replacement, as code to paste and adapt. */
  writeInstead: string;
  /** One line naming the mode and the rule. */
  why: string;
}

export type VaporRefusalKind =
  | 'options-api'
  | 'v-memo'
  | 'vue-event'
  | 'get-current-instance'
  | 'create-app'
  | 'lucide-vue-next'
  | 'unparsable'
  | 'vdom-in-bundle';

/** The page Studio's model reads for a refusal, as it reads it under `.platform/`. */
export const VAPOR_DOC = '.platform/docs/vapor.md';

/** Each kind's section of {@link VAPOR_DOC}, which the build job names at the end of a refusal's *Why*.
 *  Typed by the kind, so a new kind does not compile until it has a section. */
export const VAPOR_DOC_SECTIONS: Record<VaporRefusalKind, string> = {
  'options-api': 'The Options API',
  'v-memo': 'v-memo',
  'vue-event': '@vue: lifecycle events',
  'get-current-instance': 'getCurrentInstance',
  'create-app': 'createApp',
  'lucide-vue-next': 'Icons',
  'unparsable': 'A file the check cannot parse',
  'vdom-in-bundle': 'The virtual-DOM renderer in the bundle',
};

/** The refusal as an agent reads it: where and what, then what to write instead, then why. */
export function formatRefusal(r: VaporRefusal): string {
  return `${r.file}:${r.line}  ${r.found}\n  Write instead:  ${r.writeInstead}\n  Why: ${r.why}`;
}

/**
 * The refusal as the build's report carries it, one string: its kind in brackets, then
 * {@link formatRefusal}'s text, with *Why* ending in its section of {@link VAPOR_DOC}, as
 * `More: .platform/docs/vapor.md § v-memo`. `npm run audit:vapor` prints {@link formatRefusal}'s
 * text without the pointer.
 */
export function refusalLine(r: VaporRefusal): string {
  return `[${r.kind}] ${formatRefusal({ ...r, why: `${r.why} More: ${VAPOR_DOC} § ${VAPOR_DOC_SECTIONS[r.kind]}` })}`;
}

/** The modules a Vue runtime export can be imported from. */
const VUE_MODULES = new Set(['vue', '@vue/runtime-dom', '@vue/runtime-core', '@vue/runtime-vapor']);
const isVueModule = (s: string) => VUE_MODULES.has(s) || s.startsWith('vue/');
const isLucideVue = (s: string) => s === 'lucide-vue-next' || s.startsWith('lucide-vue-next/');

const SOURCE_EXTENSIONS = /\.(vue|ts|mts|tsx|js|mjs|jsx)$/;

/**
 * The source files the check reads under `root/dir`, named relative to `root`: each `.vue` and
 * script, skipping `node_modules`, `dist`, every folder whose name starts with a dot, and `.d.ts`.
 * `dir` is `''` for the whole tree, as the build job reads a Workspace. A caller counts them, since a
 * walk that read nothing finds nothing to refuse.
 */
export function vaporSourceFiles(root: string, dir = 'src'): string[] {
  const files: string[] = [];
  (function walk(abs: string) {
    for (const entry of readdirSync(abs).sort()) {
      if (entry === 'node_modules' || entry === 'dist') continue;
      const full = join(abs, entry);
      const isDir = statSync(full).isDirectory();
      if (isDir && entry.startsWith('.')) continue;
      if (isDir) walk(full);
      else if (SOURCE_EXTENSIONS.test(entry) && !entry.endsWith('.d.ts')) files.push(relative(root, full).split('\\').join('/'));
    }
  })(join(root, dir));
  return files;
}

/** Every refusal in the source files under `root/dir`, each named relative to `root`. */
export function checkVaporTree(root: string, dir = 'src'): VaporRefusal[] {
  return vaporSourceFiles(root, dir).flatMap((file) => checkVaporSource(file, readFileSync(join(root, file), 'utf8')));
}

/** Every refusal in one file's source, `.vue` or script, named `file`. */
export function checkVaporSource(file: string, source: string): VaporRefusal[] {
  return file.endsWith('.vue') ? checkSfc(file, source) : checkScript(file, source, 0, scriptLang(file));
}

type ScriptLang = 'ts' | 'tsx' | 'js' | 'jsx';
const scriptLang = (file: string): ScriptLang =>
  (file.endsWith('.tsx') ? 'tsx' : file.endsWith('.jsx') ? 'jsx' : /\.m?ts$/.test(file) ? 'ts' : 'js');

type ParserPlugins = NonNullable<NonNullable<Parameters<typeof babelParse>[1]>['plugins']>;

/**
 * The parser plugins `@vue/compiler-sfc` picks for a script in `lang`, so this check parses what
 * the build does: TypeScript and its decorators, and JSX in `.tsx` and `.jsx`. It follows
 * compiler-sfc's `resolveParserPlugins`, which it does not export, less the plugins for `using` and
 * import attributes: the `@babel/parser` 7.29 that compiler-sfc depends on reads both with none.
 */
function parserPlugins(lang: ScriptLang): ParserPlugins {
  const plugins: ParserPlugins = [];
  if (lang === 'tsx' || lang === 'jsx') plugins.push('jsx');
  if (lang === 'ts' || lang === 'tsx') plugins.push('typescript', 'decorators-legacy');
  return plugins;
}

function checkSfc(file: string, source: string): VaporRefusal[] {
  const { descriptor, errors } = parse(source, { filename: file });
  if (errors.length > 0) return [unparsable(file, 1, errors[0])];
  const refusals: VaporRefusal[] = [];

  // A component written with the Options API: its only script is a plain `<script>`.
  const { script, scriptSetup, template } = descriptor;
  if (script && !scriptSetup) {
    const tagStart = source.lastIndexOf('<script', script.loc.start.offset);
    // A tag written over several lines reads as one, so the message keeps its three lines.
    const tag = source.slice(tagStart, source.indexOf('>', tagStart) + 1).replace(/\s+/g, ' ').replace(/ >$/, '>');
    refusals.push({
      kind: 'options-api', file, line: lineAt(source, tagStart), found: tag,
      writeInstead: `${tag.replace('<script', '<script setup')}, with ref(), computed() and onMounted() from 'vue'.`,
      why: 'this app is pure Vapor, which has no Options API.',
    });
  }

  // Read through the few fields declared below, so compiler-core's own types are no import here.
  if (template?.ast) refusals.push(...checkTemplate(file, template.ast as unknown as TemplateNode));

  for (const block of [script, scriptSetup]) {
    if (!block) continue;
    // The block's content starts where its loc starts; a finding's line is its line in the `.vue`.
    const lang: ScriptLang = block.lang === 'ts' || block.lang === 'tsx' || block.lang === 'jsx' ? block.lang : 'js';
    refusals.push(...checkScript(file, block.content, block.loc.start.line - 1, lang));
  }
  return refusals;
}

// ── The template ──────────────────────────────────────────────────────────────────────────────

/** The compiler-core node shapes this check reads, as their numeric `type`s. */
const ELEMENT = 1;
const DIRECTIVE = 7;
const SIMPLE_EXPRESSION = 4;
/** An element node's `tagType` when it is a plain element, not a component, slot or template. */
const PLAIN_ELEMENT = 0;

interface TemplateNode {
  type: number;
  tag?: string;
  tagType?: number;
  loc: { start: { line: number }; source: string };
  props?: TemplateProp[];
  children?: TemplateNode[];
}
interface TemplateProp {
  type: number;
  name: string;
  rawName?: string;
  arg?: { type: number; content: string; isStatic?: boolean };
  loc: { start: { line: number }; source: string };
}

function checkTemplate(file: string, root: TemplateNode): VaporRefusal[] {
  const refusals: VaporRefusal[] = [];
  (function walk(node: TemplateNode) {
    if (node.type === ELEMENT) {
      for (const prop of node.props ?? []) {
        if (prop.type !== DIRECTIVE) continue;
        if (prop.name === 'memo') {
          refusals.push({
            kind: 'v-memo', file, line: prop.loc.start.line, found: prop.loc.source,
            writeInstead: `nothing: delete ${prop.loc.source}.`,
            why: 'this app is pure Vapor, which ignores v-memo.',
          });
        }
        // On a component Vapor fires the event; on a plain element it never does.
        const arg = prop.arg;
        if (prop.name === 'on' && node.tagType === PLAIN_ELEMENT && arg?.type === SIMPLE_EXPRESSION && arg.isStatic && arg.content.startsWith('vue:')) {
          refusals.push(vueEvent(file, prop, node, arg.content.slice('vue:'.length)));
        }
      }
    }
    for (const child of node.children ?? []) walk(child);
  })(root);
  return refusals;
}

/** The hook each `@vue:` event stands for. */
const HOOK_OF: Record<string, string> = {
  mounted: 'onMounted', updated: 'onUpdated', unmounted: 'onUnmounted',
  'before-mount': 'onBeforeMount', beforeMount: 'onBeforeMount',
  'before-update': 'onBeforeUpdate', beforeUpdate: 'onBeforeUpdate',
  'before-unmount': 'onBeforeUnmount', beforeUnmount: 'onBeforeUnmount',
};

function vueEvent(file: string, prop: TemplateProp, node: TemplateNode, event: string): VaporRefusal {
  const hook = HOOK_OF[event] ?? 'onMounted';
  const handler = prop.loc.source.slice(prop.loc.source.indexOf('=') + 1).replace(/^["']|["']$/g, '') || 'handler';
  return {
    kind: 'vue-event', file, line: prop.loc.start.line, found: prop.loc.source,
    writeInstead: `ref="el" on the <${node.tag ?? 'element'}> in place of ${prop.loc.source}, and in <script setup>: `
      + `const el = useTemplateRef('el'); ${hook}(() => ${handler}(el.value)), with useTemplateRef and ${hook} from 'vue'.`,
    why: 'this app is pure Vapor, which fires @vue: lifecycle events on a component and never on an element.',
  };
}

// ── Scripts ───────────────────────────────────────────────────────────────────────────────────

/** The babel node fields this check reads. Typed loosely: babel's own types are not a dependency here. */
interface BabelNode {
  type: string;
  loc?: { start: { line: number } };
  [key: string]: unknown;
}

/** The Vue runtime exports this check refuses, with each one's message. */
const REFUSED_VUE_EXPORTS = {
  createApp: {
    kind: 'create-app' as const,
    writeInstead: "import { createVaporApp } from 'vue', then createVaporApp(App).mount('#app').",
    why: 'this app is pure Vapor, which mounts with createVaporApp.',
  },
  getCurrentInstance: {
    kind: 'get-current-instance' as const,
    writeInstead: "getCurrentScope() from 'vue' for the effect scope, or useAttrs(), useSlots(), useTemplateRef(), defineProps() and defineEmits() for what the instance held.",
    why: 'this app is pure Vapor, where getCurrentInstance() returns null.',
  },
};
type RefusedName = keyof typeof REFUSED_VUE_EXPORTS;
const isRefusedName = (n: unknown): n is RefusedName => typeof n === 'string' && n in REFUSED_VUE_EXPORTS;

function checkScript(file: string, code: string, lineOffset: number, lang: ScriptLang): VaporRefusal[] {
  let program: BabelNode;
  try {
    program = babelParse(code, {
      sourceType: 'module',
      plugins: parserPlugins(lang),
    }).program as unknown as BabelNode;
  } catch (e) {
    const line = (e as { loc?: { line: number } }).loc?.line ?? 1;
    return [unparsable(file, line + lineOffset, e)];
  }
  const lines = code.split('\n');
  const refusals: VaporRefusal[] = [];
  const lineOf = (n: BabelNode) => (n.loc?.start.line ?? 1) + lineOffset;
  const textOf = (n: BabelNode) => (lines[(n.loc?.start.line ?? 1) - 1] ?? '').trim();
  const refuse = (name: RefusedName, n: BabelNode) =>
    refusals.push({ ...REFUSED_VUE_EXPORTS[name], file, line: lineOf(n), found: textOf(n) });

  /** Local names bound to the whole `vue` module: `import * as V from 'vue'`, `const V = await import('vue')`. */
  const namespaces = new Set<string>();
  /** Local names bound to `getCurrentInstance`, refused where they are called. */
  const instanceGetters = new Set<string>();
  const parents = new Map<BabelNode, BabelNode>();
  walkNode(program, (node, parent) => { if (parent) parents.set(node, parent); });

  // First pass: what each import binds. `createApp` is refused where it is imported, since an
  // app mounts once; `getCurrentInstance` where it is called, since that is the line to rewrite.
  walkNode(program, (node) => {
    // import … from 'vue' | 'lucide-vue-next', and export … from either
    if (node.type === 'ImportDeclaration' || node.type === 'ExportNamedDeclaration' || node.type === 'ExportAllDeclaration') {
      const from = (node.source as { value?: string } | null)?.value;
      if (from === undefined) return;
      if (isLucideVue(from)) { refusals.push(lucide(file, lineOf(node), textOf(node), node)); return; }
      if (!isVueModule(from)) return;
      for (const spec of (node.specifiers as BabelNode[] | undefined) ?? []) {
        if (spec.type === 'ImportNamespaceSpecifier' || spec.type === 'ImportDefaultSpecifier') {
          namespaces.add((spec.local as { name: string }).name);
          continue;
        }
        // `import { createApp as boot }` and `export { createApp } from 'vue'` name it on the
        // left: `imported` on an import, `local` on a re-export.
        const named = (spec.imported ?? spec.local) as { name?: string; value?: string } | undefined;
        const name = named?.name ?? named?.value;
        if (name === 'createApp') refuse(name, node);
        if (name === 'getCurrentInstance') {
          // A re-export hands it to files this check reads separately, so it is refused here.
          if (node.type === 'ImportDeclaration') instanceGetters.add((spec.local as { name: string }).name);
          else refuse(name, node);
        }
      }
      return;
    }

    // import('vue') | import('lucide-vue-next')
    const dynamicFrom = dynamicImportSource(node);
    if (dynamicFrom === undefined) return;
    if (isLucideVue(dynamicFrom)) refusals.push(lucide(file, lineOf(node), textOf(node), undefined));
    if (!isVueModule(dynamicFrom)) return;
    // The statement holding the import names what it takes: a destructuring pattern, or a
    // member read on the awaited module. `const V = await import('vue')` binds a namespace.
    walkNode(enclosingStatement(node, parents), (inner) => {
      if (inner.type === 'VariableDeclarator' && (inner.id as BabelNode).type === 'Identifier' && containsNode(inner.init as BabelNode, node)) {
        namespaces.add((inner.id as { name: string }).name);
      }
      if (inner.type === 'ObjectProperty' || inner.type === 'Property') {
        const key = inner.key as { name?: string; value?: string };
        const name = key.name ?? key.value;
        if (name === 'createApp') refuse(name, inner);
        const bound = inner.value as { type: string; name?: string };
        if (name === 'getCurrentInstance' && bound.type === 'Identifier') instanceGetters.add(bound.name!);
      }
      const prop = memberName(inner);
      if (isRefusedName(prop) && containsNode(inner.object as BabelNode, node)) refuse(prop, inner);
    });
  });

  // Second pass: reads through a namespace, `V.createApp`, and calls of a bound getter, plain
  // `g()` or optional `g?.()`. `const h = g` binds `h` too, in source order.
  walkNode(program, (node) => {
    if (node.type === 'VariableDeclarator' && (node.id as BabelNode).type === 'Identifier') {
      const init = node.init as { type?: string; name?: string } | null;
      if (init?.type === 'Identifier' && instanceGetters.has(init.name!)) instanceGetters.add((node.id as { name: string }).name);
    }
    const prop = memberName(node);
    if (isRefusedName(prop) && namespaces.has(((node.object as { name?: string }) ?? {}).name ?? '')) refuse(prop, node);
    const isCall = node.type === 'CallExpression' || node.type === 'OptionalCallExpression';
    const callee = isCall ? (node.callee as { type: string; name?: string }) : undefined;
    if (callee?.type === 'Identifier' && instanceGetters.has(callee.name!)) refuse('getCurrentInstance', node);
  });
  return dedupe(refusals);
}

/** One refusal per kind and line: a statement can name the same construct twice. */
function dedupe(refusals: VaporRefusal[]): VaporRefusal[] {
  const seen = new Set<string>();
  return refusals.filter((r) => {
    const key = `${r.kind}\u0001${r.line}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function lucide(file: string, line: number, found: string, node: BabelNode | undefined): VaporRefusal {
  // Each named icon keeps the name the file uses for it, `import { Trash2 as Bin }` → `Bin`.
  const icons = ((node?.specifiers as BabelNode[] | undefined) ?? [])
    .filter((s) => s.type === 'ImportSpecifier' || s.type === 'ExportSpecifier')
    .map((s) => ({
      icon: ((s.imported ?? s.local) as { name?: string }).name,
      local: ((s.type === 'ExportSpecifier' ? s.exported : s.local) as { name?: string }).name,
    }))
    .filter((n): n is { icon: string; local: string } => !!n.icon && !!n.local && n.icon !== 'default');
  const imports = icons.length > 0
    ? icons.map((n) => `import ${n.local} from '~icons/lucide/${lucideFileName(n.icon)}'`).join('; ')
    : "import Trash2 from '~icons/lucide/trash-2', one default import per icon";
  return {
    kind: 'lucide-vue-next', file, line, found,
    writeInstead: `${imports}.`,
    why: "this app is pure Vapor, and lucide-vue-next's icons are virtual-DOM components it cannot draw.",
  };
}

/** `Trash2` → `trash-2`, `ImagePlus` → `image-plus`; `LucideX` and `XIcon` name the same icon as `X`. */
export function lucideFileName(name: string): string {
  const bare = name.replace(/^Lucide(?=[A-Z])/, '').replace(/(?<=.)Icon$/, '');
  return bare.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([a-zA-Z])(\d)/g, '$1-$2').toLowerCase();
}

/**
 * The refusal of a bundle that holds Vue's virtual-DOM renderer, for one of `findRenderer`'s hits:
 * `file` is the chunk, as `dist/assets/index-3f2a.js`, and `markers` the names it holds.
 */
export function vdomInBundle(file: string, markers: string[]): VaporRefusal {
  return {
    kind: 'vdom-in-bundle', file, line: 1, found: markers.join(', '),
    writeInstead: "import every Vue export from 'vue' itself, never through a local module that re-exports it or a dynamic import('vue'), and keep no root postcss.config.* or Tailwind @plugin module of your own",
    why: "this app is pure Vapor, and its bundle holds Vue's virtual-DOM renderer.",
  };
}

function unparsable(file: string, line: number, e: unknown): VaporRefusal {
  return {
    kind: 'unparsable', file, line, found: e instanceof Error ? e.message.split('\n')[0]! : String(e),
    writeInstead: 'source that parses: fix the syntax error this line reports.',
    why: 'this check reads parsed source, and refuses a file it cannot read.',
  };
}

// ── AST helpers ───────────────────────────────────────────────────────────────────────────────

/** The 1-based line of a character offset. */
function lineAt(source: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset; i++) if (source.charCodeAt(i) === 10) line++;
  return line;
}

function isNode(v: unknown): v is BabelNode {
  return typeof v === 'object' && v !== null && typeof (v as { type?: unknown }).type === 'string';
}

/** Visit every node under `root`, depth first, with its parent. */
function walkNode(root: BabelNode, visit: (node: BabelNode, parent: BabelNode | undefined) => void): void {
  (function go(node: BabelNode, parent: BabelNode | undefined) {
    visit(node, parent);
    for (const [key, value] of Object.entries(node)) {
      if (key === 'loc' || key === 'leadingComments' || key === 'trailingComments' || key === 'innerComments') continue;
      if (Array.isArray(value)) { for (const v of value) if (isNode(v)) go(v, node); }
      else if (isNode(value)) go(value, node);
    }
  })(root, undefined);
}

function containsNode(root: BabelNode | undefined, target: BabelNode): boolean {
  if (!root) return false;
  let found = false;
  walkNode(root, (n) => { if (n === target) found = true; });
  return found;
}

/** The module a dynamic `import('…')` names, or undefined for any other node. */
function dynamicImportSource(node: BabelNode): string | undefined {
  if (node.type === 'ImportExpression') return ((node.source as { value?: unknown }).value as string | undefined);
  if (node.type === 'CallExpression' && (node.callee as BabelNode).type === 'Import') {
    const arg = (node.arguments as BabelNode[])[0];
    return arg?.type === 'StringLiteral' ? (arg.value as string) : undefined;
  }
  return undefined;
}

/** The nearest statement or declaration holding `node`, found through `parents`. */
function enclosingStatement(node: BabelNode, parents: Map<BabelNode, BabelNode>): BabelNode {
  let at: BabelNode = node;
  for (let up = parents.get(at); up; up = parents.get(at)) {
    if (/Statement$|Declaration$/.test(at.type)) return at;
    at = up;
  }
  return at;
}

/** The property a member read names, `V.createApp` → `createApp`, or undefined. */
function memberName(node: BabelNode): string | undefined {
  if (node.type !== 'MemberExpression' && node.type !== 'OptionalMemberExpression') return undefined;
  const property = node.property as { type: string; name?: string; value?: string };
  if (node.computed) return property.type === 'StringLiteral' ? property.value : undefined;
  return property.name;
}
