import { createApp } from "vue";
import { createLumenizeUi } from "@lumenize/ui";
import "./style.css";
import App from "./App.vue";
import { store } from "./nebula";

// `createLumenizeUi` shows the page's toasts and sets its error handler. Keep this line.
createApp(App).use(createLumenizeUi({ store })).mount("#app");
