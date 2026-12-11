import { createVaporApp } from "vue";
import { createLumenizeUi } from "@lumenize/ui";
import "./style.css";
import App from "./App.vue";
import { nebula } from "./nebula";

// TEMP → target: `createVaporApp(App)` with no directive. The build compiles `App.vue` as Vapor, but
// `vue-tsc` 3.3.14 types every `.vue` default export as a virtual-DOM `DefineComponent`, even with
// `vueCompilerOptions.vapor`. The directive goes the day `vue-tsc` types it as Vapor: the call then
// type-checks, and `vue-tsc` fails the unused directive with TS2578.
// @ts-expect-error TS2345: vue-tsc types a Vapor-compiled `.vue` as a virtual-DOM component
const app = createVaporApp(App);
// A page that is not a scope's host has no store, so it shows no toasts.
if (nebula) app.use(createLumenizeUi({ store: nebula.store }));
app.mount("#app");
