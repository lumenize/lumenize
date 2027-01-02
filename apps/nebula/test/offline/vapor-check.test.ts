/**
 * The Vapor check's refusals and messages (`container/compiler/vapor-check.ts`).
 *
 * Each refusal is a construct that compiles under Vapor and then does nothing or the wrong thing.
 * What each one does in a browser is measured in `test/chromium/vapor-constructs.test.ts`; this
 * file checks that the check finds each one, at the right line, in every form an import can take,
 * and that its message carries a replacement and a reason.
 *
 * In-lane rather than `/live` because the check is a pure function of parsed source: each case is
 * one call with a string, and no running system holds anything it reads. `npm run audit:vapor`
 * runs the same module over Studio's own source.
 */
import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { babelParse } from '@vue/compiler-sfc';
import {
  checkVaporSource, checkVaporTree, formatRefusal, lucideFileName, vaporSourceFiles, type VaporRefusal, type VaporRefusalKind,
} from '../../container/compiler/vapor-check';

/** The refusals of one kind in `source`, read as `file`. */
const found = (file: string, source: string, kind?: VaporRefusalKind): VaporRefusal[] =>
  checkVaporSource(file, source).filter((r) => kind === undefined || r.kind === kind);

/** Each refusal's message: a replacement to paste, and a reason of one line. */
function expectTeaches(r: VaporRefusal) {
  const text = formatRefusal(r);
  const [where, writeInstead, why, ...rest] = text.split('\n');
  expect(where, 'the first line names the file, the line and what was found').toBe(`${r.file}:${r.line}  ${r.found}`);
  expect(writeInstead, 'the second line is the replacement').toMatch(/^  Write instead:  \S/);
  expect(why, 'the third line is the reason, in one line').toMatch(/^  Why: this app is pure Vapor\b.*\S$/);
  expect(rest, 'nothing follows the reason').toEqual([]);
}

describe('the Options API', () => {
  it("refuses a .vue whose only script is a plain <script>, with the message the task file shows", () => {
    const source = `<script lang="ts">\nexport default { data() { return { tasks: [] }; } };\n</script>\n<template><ul></ul></template>\n`;
    const [r, ...more] = found('src/TaskList.vue', source);
    expect(more).toEqual([]);
    expect(r!.kind, 'the Options API is refused').toBe('options-api');
    expect(formatRefusal(r!)).toBe(
      "src/TaskList.vue:1  <script lang=\"ts\">\n"
      + "  Write instead:  <script setup lang=\"ts\">, with ref(), computed() and onMounted() from 'vue'.\n"
      + '  Why: this app is pure Vapor, which has no Options API.',
    );
    expectTeaches(r!);
  });

  it('reads a <script> tag written over several lines as one line', () => {
    const source = `<script\n  lang="ts"\n>\nexport default {};\n</script>\n<template><p></p></template>`;
    const [r] = found('src/Wide.vue', source);
    expect(r!.writeInstead, 'the tag is one line in the message').toBe(`<script setup lang="ts">, with ref(), computed() and onMounted() from 'vue'.`);
    expectTeaches(r!);
  });

  it('finds the plain <script> at its own line', () => {
    const source = `<template><p>hi</p></template>\n\n<script>\nexport default {};\n</script>\n`;
    expect(found('src/Late.vue', source).map((r) => [r.kind, r.line])).toEqual([['options-api', 3]]);
  });

  it('passes a <script setup>, and a plain <script> beside one', () => {
    expect(found('src/A.vue', `<script setup lang="ts">\nconst n = 1;\n</script>\n<template><p>{{ n }}</p></template>`)).toEqual([]);
    expect(found('src/B.vue', `<script lang="ts">\nexport const shared = 1;\n</script>\n<script setup lang="ts">\nconst n = 1;\n</script>\n<template><p>{{ n }}</p></template>`)).toEqual([]);
  });
});

describe('v-memo', () => {
  it('refuses it at its line, and says to delete it', () => {
    const source = `<script setup lang="ts">\nconst k = 1;\n</script>\n<template>\n  <div>\n    <span v-memo="[k]">{{ k }}</span>\n  </div>\n</template>\n`;
    const rs = found('src/Memo.vue', source);
    expect(rs.map((r) => [r.kind, r.line, r.found]), 'v-memo is refused at its line').toEqual([['v-memo', 6, 'v-memo="[k]"']]);
    const r = rs[0];
    expect(r!.writeInstead, 'the replacement says to delete it').toBe('nothing: delete v-memo="[k]".');
    expectTeaches(r!);
  });
});

describe('an @vue: lifecycle event', () => {
  const source = `<script setup lang="ts">\nimport Child from './Child.vue';\nfunction seen(el?: unknown) {}\n</script>\n<template>\n  <section>\n    <b @vue:mounted="seen">el</b>\n    <Child @vue:mounted="seen" />\n  </section>\n</template>\n`;

  it('refuses it on a plain element, with the hook that replaces it', () => {
    const rs = found('src/Events.vue', source);
    expect(rs.map((r) => [r.kind, r.line, r.found]), '@vue: on an element is refused').toEqual([['vue-event', 7, '@vue:mounted="seen"']]);
    expect(rs[0]!.writeInstead).toContain("useTemplateRef('el')");
    expect(rs[0]!.writeInstead).toContain('onMounted(() => seen(el.value))');
    expectTeaches(rs[0]!);
  });

  it('passes it on a component, where Vapor fires it', () => {
    // Line 8 holds the component's event; the chromium fixture measures that it fires.
    expect(found('src/Events.vue', source).some((r) => r.line === 8), "the component's event is not refused").toBe(false);
  });

  it('names the hook each event stands for', () => {
    const rs = found('src/U.vue', `<template><b @vue:before-unmount="bye"></b><i @vue:updated="up"></i></template>`);
    expect(rs.map((r) => r.writeInstead.match(/(on[A-Z]\w+)\(\(\)/)?.[1])).toEqual(['onBeforeUnmount', 'onUpdated']);
  });
});

describe('getCurrentInstance()', () => {
  const kind = 'get-current-instance';

  it('refuses each call, at the call, in a .vue and in a .ts', () => {
    const vue = `<script setup lang="ts">\nimport { getCurrentInstance } from 'vue';\nconst i = getCurrentInstance();\n</script>\n<template><p></p></template>`;
    expect(found('src/I.vue', vue, kind).map((r) => [r.line, r.found]), 'a call is refused at the call').toEqual([[3, 'const i = getCurrentInstance();']]);
    const ts = `import { getCurrentInstance } from 'vue';\n\nexport function owner() {\n  return getCurrentInstance();\n}\n`;
    const rs = found('src/owner.ts', ts, kind);
    expect(rs.map((r) => r.line)).toEqual([4]);
    expectTeaches(rs[0]!);
  });

  it('refuses the aliased, namespace, re-exported and dynamically imported forms', () => {
    expect(found('a.ts', `import { getCurrentInstance as gci } from 'vue';\ngci();`, kind).map((r) => r.line)).toEqual([2]);
    expect(found('b.ts', `import * as V from 'vue';\nV.getCurrentInstance();`, kind).map((r) => r.line)).toEqual([2]);
    expect(found('c.ts', `export { getCurrentInstance } from 'vue';`, kind).map((r) => r.line)).toEqual([1]);
    expect(found('d.ts', `const { getCurrentInstance: g } = await import('vue');\n\ng();`, kind).map((r) => r.line)).toEqual([3]);
    expect(found('e.ts', `const V = await import('vue');\nV.getCurrentInstance();`, kind).map((r) => r.line)).toEqual([2]);
  });

  it('refuses an optional call, and a call through a second name', () => {
    expect(found('g.ts', `import { getCurrentInstance } from 'vue';\ngetCurrentInstance?.();`, kind).map((r) => r.line), 'an optional call is refused').toEqual([2]);
    expect(found('h.ts', `import { getCurrentInstance } from 'vue';\nconst g = getCurrentInstance;\ng();`, kind).map((r) => r.line), 'a call through a second name is refused').toEqual([3]);
  });

  it('passes an import nobody calls', () => {
    expect(found('f.ts', `import { getCurrentInstance } from 'vue';\nexport const x = 1;`, kind)).toEqual([]);
  });
});

describe('createApp', () => {
  const kind = 'create-app';

  it('refuses the import, in a .ts and in a .vue', () => {
    const ts = `import { createApp } from 'vue';\nimport App from './App.vue';\n\ncreateApp(App).mount('#app');\n`;
    const rs = found('src/main.ts', ts, kind);
    expect(rs.map((r) => [r.line, r.found]), 'the createApp import is refused').toEqual([[1, "import { createApp } from 'vue';"]]);
    expect(rs[0]!.writeInstead).toBe("import { createVaporApp } from 'vue', then createVaporApp(App).mount('#app').");
    expectTeaches(rs[0]!);
    const vue = `<script setup lang="ts">\nimport { ref } from 'vue';\nimport { createApp } from 'vue';\n</script>\n<template><p></p></template>`;
    expect(found('src/Mount.vue', vue, kind).map((r) => r.line)).toEqual([3]);
  });

  it('refuses the aliased, namespace, re-exported and dynamically imported forms', () => {
    expect(found('a.ts', `import { createApp as boot } from 'vue';`, kind).map((r) => r.line)).toEqual([1]);
    expect(found('b.ts', `import * as V from 'vue';\n\nV.createApp(App).mount('#app');`, kind).map((r) => r.line)).toEqual([3]);
    expect(found('c.ts', `export { createApp } from 'vue';`, kind).map((r) => r.line)).toEqual([1]);
    expect(found('d.ts', `const { createApp } = await import('vue');`, kind).map((r) => r.line)).toEqual([1]);
    expect(found('e.ts', `\nconst app = (await import('vue')).createApp(App);`, kind).map((r) => r.line)).toEqual([2]);
    expect(found('f.ts', `import { createApp } from '@vue/runtime-dom';`, kind).map((r) => r.line)).toEqual([1]);
  });

  it('passes createVaporApp', () => {
    expect(found('src/main.ts', `import { createVaporApp } from 'vue';\ncreateVaporApp(App).mount('#app');`)).toEqual([]);
  });
});

describe('lucide-vue-next', () => {
  const kind = 'lucide-vue-next';

  it('refuses the import, and names an ~icons import for each icon', () => {
    const ts = `import { ref } from 'vue';\nimport { Trash2, ImagePlus } from 'lucide-vue-next';\n`;
    const rs = found('src/icons.ts', ts, kind);
    expect(rs.map((r) => r.line), 'the lucide-vue-next import is refused').toEqual([2]);
    expect(rs[0]!.writeInstead).toBe("import Trash2 from '~icons/lucide/trash-2'; import ImagePlus from '~icons/lucide/image-plus'.");
    expectTeaches(rs[0]!);
    const vue = `<script setup lang="ts">\nimport { House } from 'lucide-vue-next';\n</script>\n<template><House class="size-4" /></template>`;
    expect(found('src/Home.vue', vue, kind).map((r) => [r.line, r.writeInstead])).toEqual([[2, "import House from '~icons/lucide/house'."]]);
  });

  it('refuses the aliased, namespace, re-exported and dynamically imported forms', () => {
    expect(found('a.ts', `import { Trash2 as Bin } from 'lucide-vue-next';`, kind).map((r) => r.writeInstead))
      .toEqual(["import Bin from '~icons/lucide/trash-2'."]);
    expect(found('b.ts', `import * as L from 'lucide-vue-next';`, kind).map((r) => r.line)).toEqual([1]);
    expect(found('c.ts', `export { House } from 'lucide-vue-next';`, kind).map((r) => r.line)).toEqual([1]);
    expect(found('d.ts', `\nconst { House } = await import('lucide-vue-next');`, kind).map((r) => r.line)).toEqual([2]);
    expect(found('e.ts', `import House from 'lucide-vue-next/dist/esm/icons/house';`, kind).map((r) => r.line)).toEqual([1]);
  });

  it('kebab-cases a component name to its icon file', () => {
    expect(['Trash2', 'ImagePlus', 'LucideHouse', 'HouseIcon', 'Loader2', 'ArrowUpRight'].map(lucideFileName))
      .toEqual(['trash-2', 'image-plus', 'house', 'house', 'loader-2', 'arrow-up-right']);
  });
});

describe('what is not refused', () => {
  it('passes each word in a comment and in a string', () => {
    const ts = [
      "// import { createApp } from 'vue'; getCurrentInstance(); lucide-vue-next",
      "/* v-memo @vue:mounted import { House } from 'lucide-vue-next' */",
      "const a = \"import { createApp } from 'vue'\";",
      "const b = `getCurrentInstance() from 'lucide-vue-next'`;",
      "export { a, b };",
    ].join('\n');
    expect(checkVaporSource('src/words.ts', ts), 'nothing in a script comment or string is refused').toEqual([]);
    const vue = `<script setup lang="ts">\n// createApp, getCurrentInstance()\nconst s = 'v-memo';\n</script>\n<template>\n  <!-- <b @vue:mounted="x" v-memo="[1]"></b> -->\n  <p title="v-memo @vue:mounted">{{ 'getCurrentInstance()' }}</p>\n</template>`;
    expect(checkVaporSource('src/Words.vue', vue), 'nothing in a template comment or attribute is refused').toEqual([]);
  });
});

describe('what the check parses', () => {
  // The build parses each script with the plugins compiler-sfc picks for its language, so source
  // the build accepts reaches the check's own rules, never the refusal of a file it cannot read.
  // `using` and import attributes need no plugin in the @babel/parser 7.29 compiler-sfc depends on,
  // so their limb guards a change of parser rather than a line of the check.
  it('parses decorators, using and import attributes in TypeScript, and JSX in .tsx and .jsx', () => {
    const decorated = `import { mesh } from '@lumenize/mesh';\nexport class Echo {\n  @mesh() echo(s: string) { return s; }\n}\n`;
    expect(checkVaporSource('src/echo.ts', decorated), 'a decorator in a .ts is read').toEqual([]);
    expect(checkVaporSource('src/Echo.vue', `<script setup lang="ts">\nclass A { @dec() m() {} }\n</script>\n<template><p></p></template>`), 'a decorator in a .vue is read').toEqual([]);
    expect(checkVaporSource('src/res.ts', `export function f() {\n  using r = open();\n}\nimport data from './d.json' with { type: 'json' };`), 'using and import attributes are read').toEqual([]);
    expect(checkVaporSource('src/Tag.tsx', `export const Tag = (p: { n: string }) => <b>{p.n}</b>;`), 'JSX in a .tsx is read').toEqual([]);
    expect(checkVaporSource('src/Tag.jsx', `export const Tag = (p) => <b>{p.n}</b>;`), 'JSX in a .jsx is read').toEqual([]);
  });

  it('refuses a file it cannot parse, at the line, with what to do', () => {
    const [r, ...more] = checkVaporSource('src/broken.ts', `export const a = 1;\nconst = 2;\n`);
    expect(more).toEqual([]);
    expect([r!.kind, r!.line], 'a syntax error is refused at its line').toEqual(['unparsable', 2]);
    const [, writeInstead, why, ...rest] = formatRefusal(r!).split('\n');
    expect(writeInstead, 'the replacement says to fix the syntax').toBe('  Write instead:  source that parses: fix the syntax error this line reports.');
    expect(why, 'the reason is one line').toBe('  Why: this check reads parsed source, and refuses a file it cannot read.');
    expect(rest).toEqual([]);
  });
});

describe('the walk over a tree', () => {
  it('reads each .vue and script under the directory, skipping node_modules, dist and .d.ts, and names each from the root', () => {
    const root = mkdtempSync(join(tmpdir(), 'vapor-tree-'));
    try {
      const files: Record<string, string> = {
        'src/App.vue': '<script setup lang="ts">\n</script>\n<template><p></p></template>',
        'src/main.ts': "import { createApp } from 'vue';",
        'src/types.d.ts': "import { createApp } from 'vue';",
        'src/sub/Tag.tsx': "import { createApp } from 'vue';",
        'src/node_modules/x/index.js': "import { createApp } from 'vue';",
        'src/dist/index.js': "import { createApp } from 'vue';",
        'src/style.css': 'p {}',
        'other/main.ts': "import { createApp } from 'vue';",
      };
      for (const [path, source] of Object.entries(files)) {
        mkdirSync(join(root, path, '..'), { recursive: true });
        writeFileSync(join(root, path), source);
      }
      expect(vaporSourceFiles(root), 'the files the walk reads').toEqual(['src/App.vue', 'src/main.ts', 'src/sub/Tag.tsx']);
      expect(checkVaporTree(root).map((r) => r.file), 'each refusal is named from the root').toEqual(['src/main.ts', 'src/sub/Tag.tsx']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('what the module imports', () => {
  it('imports only what the build box resolves at /build and the workspace resolves here', () => {
    // The generated-app build runs this module inside the build box, where only
    // `container/compiler/package.json`'s dependencies are installed beside it.
    const dir = join(import.meta.dirname, '../../container/compiler');
    const deps = Object.keys(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).dependencies);
    const program = babelParse(readFileSync(join(dir, 'vapor-check.ts'), 'utf8'), { sourceType: 'module', plugins: ['typescript'] }).program;
    const specifiers = program.body.flatMap((s) => (s.type === 'ImportDeclaration' || s.type === 'ExportNamedDeclaration' || s.type === 'ExportAllDeclaration') && s.source ? [s.source.value] : []);
    expect(specifiers.length, 'the parse found the imports').toBeGreaterThan(0);
    // The Dockerfile copies the compiler's directory whole, so a sibling module resolves there too.
    const stray = specifiers.filter((s) => !s.startsWith('node:') && !s.startsWith('./')
      && !deps.includes(s.split('/').slice(0, s.startsWith('@') ? 2 : 1).join('/')));
    expect(stray, 'an import the build box cannot resolve').toEqual([]);
  });
});
