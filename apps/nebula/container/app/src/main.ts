import { createVaporApp } from "vue";
import { createLumenizeUi } from "@lumenize/ui";
import "./style.css";
import App from "./App.vue";
import { store } from "./nebula";

// A pure Vapor app: the build compiles every component as Vapor, and the root mounts with
// `createVaporApp`. `createLumenizeUi` shows the page's toasts and sets its error handler. Keep
// this line.
createVaporApp(App).use(createLumenizeUi({ store })).mount("#app");
