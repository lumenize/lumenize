import { createVaporApp, type VaporComponent } from "vue";
import "../style.css";
import AuthApp from "./AuthApp.vue";

// TEMP → target: `createVaporApp(AuthApp)` with no cast. The build compiles `AuthApp.vue` as Vapor,
// but `vue-tsc` 3.3.14 types every `.vue` default export as a virtual-DOM `DefineComponent`, even
// with `vueCompilerOptions.vapor`, and the changelogs through 3.4.1 name no change to it. So the mount
// names the type the runtime receives.
createVaporApp(AuthApp as VaporComponent).mount("#auth-app");
