import { defineConfig, type Plugin } from "vite";
import vue from "@vitejs/plugin-vue";
import Icons from "unplugin-icons/vite";
import tailwindcss from "@tailwindcss/vite";
import swc from "unplugin-swc";

// vite 8 bundles with ROLLDOWN (Rust), not rollup+esbuild — which is why the build is
// 4-5.8x faster once a user-developer adds real libraries (measured: `echarts` 11.5-15.5s
// -> 2.8s; four heavy libs 18.5s -> 3.4s. experiments/computer-vfs-build/RESULTS.md).
//
// ⚠️ BUT rolldown/oxc does NOT transform TC39 stage-3 decorators. It emits them VERBATIM
// and THE BUILD STILL EXITS 0 — the artifact only fails when a browser parses it. The
// generated app reaches decorators through `./nebula` -> `@lumenize/resources/frontend` ->
// NebulaClient, whose mesh-callable methods carry `@mesh()`. So this plugin is REQUIRED,
// not an optimization; without it the preview silently ships a SyntaxError.
//
// ⚠️⚠️ `exclude` defaults to /node_modules/, and the vendored frontend IS a dependency —
// so the default would skip exactly the code that needs transforming, silently, at exit 0.
// That is why the default is overridden below. Do not "simplify" this away.
//
// `tsconfigFile: false` keeps swc from reading the `tsconfig.json` nearest each file, which is the
// Workspace's own when the model wrote one: its `jsx` or `experimentalDecorators` would change how
// the bundle compiles. Every option swc needs is set below.
const swcDecorators = swc.vite({
  tsconfigFile: false,
  include: /\.ts$/,
  // Transform our own source AND the vendored @lumenize frontend; leave every other
  // dependency on the fast path (they carry no decorators).
  exclude: [/[/\\]node_modules[/\\](?!@lumenize[/\\])/],
  jsc: {
    parser: { syntax: "typescript", decorators: true },
    transform: { decoratorVersion: "2022-03" },
    target: "es2022",
  },
});

// What every app's `src/style.css` needs, added here so that no edit to that file can lose it. When
// these lines sat in the file, Studio's model dropped some of them in 3 of the 22 apps it gave a
// theme, and those pages lost their styling (experiments/studio-app-looks/RESULTS.md).
//
// The file may still load either one with options of its own, and then those stand. A line with no
// options is replaced. For daisyUI that matters: with none it also loads its stock dark theme, which
// replaces the app's own colors on a computer set to dark mode. An app that wants a dark theme
// declares one.
//
// Tailwind scans only the Workspace, so `@lumenize/ui`'s source is named. The last build's bundle
// holds every class it used, so a build that scanned `dist` would keep them.
const PLATFORM_SOURCES = `@source "../../node_modules/@lumenize/ui/src";\n@source not "../dist";\n`;
const appStyles: Plugin = {
  name: "lumenize-app-styles",
  enforce: "pre",
  transform(code, id) {
    if (!id.endsWith("/src/style.css") || id.includes("/node_modules/")) return;
    const own = code.replace(/@import\s+["']tailwindcss["']\s*;|@plugin\s+["']daisyui["']\s*;/g, "");
    const live = own.replace(/\/\*[\s\S]*?\*\//g, "");
    const tailwind = /@import\s+["']tailwindcss["']/.test(live) ? "" : `@import "tailwindcss";\n`;
    const daisyui = /@plugin\s+["']daisyui["']/.test(live) ? "" : `@plugin "daisyui" {\n  themes: light --default;\n}\n`;
    return { code: tailwind + daisyui + PLATFORM_SOURCES + own, map: null };
  },
};

// NO baked path prefix — `base: './'` emits RELATIVE asset URLs, and the Galaxy's
// serve injects `<base href="/app/{u}.{g}.{s}/">` into index.html as it serves it, so
// relative URLs resolve against the prefix the document was ACTUALLY served from. One
// build is valid at any mount prefix (the published one-copy serve, a future custom
// domain's `/`) — a baked prefix and the injection would fight. Neither half works
// alone: vite's default `/` emits root-absolute URLs that fall to Studio's Assets
// bucket and SPA-fallback into a silent white screen, and a bare `'./'` breaks on
// deep links without the injected <base> (a shared `/invoices/42` resolves assets
// against the document path). There is deliberately NO server block: this scaffold is
// only ever `vite build` in the ephemeral build box — no dev server, no HMR.
//
// The image owns this file: it bakes it at `/app-config/vite.config.ts`, and the build job runs
// `vite build --config` on that copy, with the Workspace as vite's root. A `vite.config.ts` the
// model writes into the Workspace is never read.
//
// Every app is a pure Vapor app. `features.vapor` compiles every `<script setup>` component and
// every template-only component as Vapor, whatever the file says. An icon is an import such as
// `~icons/lucide/house`, which `unplugin-icons` compiles into a Vapor component from
// `@iconify-json/lucide`'s data.
export default defineConfig({
  base: "./",
  plugins: [appStyles, swcDecorators, vue({ features: { vapor: true } }), Icons({ compiler: "vue-vapor" }), tailwindcss()],
});
