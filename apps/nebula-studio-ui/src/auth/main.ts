import { createVaporApp } from "vue";
import "../style.css";
import AuthApp from "./AuthApp.vue";

// TEMP → target: `createVaporApp(AuthApp)` with no directive. The build compiles `AuthApp.vue` as
// Vapor, but `vue-tsc` 3.3.14 types every `.vue` default export as a virtual-DOM `DefineComponent`,
// even with `vueCompilerOptions.vapor`. The directive goes the day `vue-tsc` types it as Vapor: the
// call then type-checks, and `vue-tsc` fails the unused directive with TS2578.
// @ts-expect-error TS2345: vue-tsc types a Vapor-compiled `.vue` as a virtual-DOM component
createVaporApp(AuthApp).mount("#auth-app");
