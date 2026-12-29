/**
 * @lumenize/ui — the components our pages and a generated app both use. A page installs it in one
 * line, before it mounts: `createApp(App).use(createLumenizeUi({ store })).mount('#app')`.
 */
import { createVaporApp, type Plugin } from 'vue';
import { addPlatformToast, notePageError, type NebulaStore } from '@lumenize/resources/frontend';
import ToastList from './ToastList.vue';
import { LUMENIZE_STORE } from './store-key';

export { default as AppChat } from './AppChat.vue';
export { default as ChatPost } from './ChatPost.vue';
export { default as ProfilePicture } from './ProfilePicture.vue';
export { default as TurnLine } from './TurnLine.vue';
export type { Shown } from './chat-people';
export { default as Modal } from './Modal.vue';
export { default as FileImage } from './FileImage.vue';
export { loadFileImages, MissingFileImagesError } from './file-images';
export { default as FileLink } from './FileLink.vue';
export { default as MessageInput } from './MessageInput.vue';
export { LUMENIZE_STORE } from './store-key';

/**
 * What {@link createLumenizeUi} takes. Nothing in this repo names it outside this file: it is
 * exported so an app that builds the options apart from the call can type them.
 */
export interface LumenizeUiOptions {
  /** The store whose `lmz.toasts` the page shows. */
  store: NebulaStore;
}

/**
 * The Vue plugin a page installs. It provides `store` to every component, which `FileImage` and `FileLink` read.
 * It sets the app's `errorHandler`, which adds a toast that offers a reload and logs
 * `[lumenize] uncaught` with the Error, since Vue logs nothing itself once a handler is set. The
 * Error also joins the page's log, where a page keeps one. It mounts the toast list as an app of its
 * own, in a container beside `#app`, so a throw in the page's own render still shows.
 */
export function createLumenizeUi({ store }: LumenizeUiOptions): Plugin {
  return {
    install(app) {
      app.provide(LUMENIZE_STORE, store);
      app.config.errorHandler = (err) => {
        addPlatformToast(store, { message: 'Something on this page broke.', color: 'error', reload: true });
        console.error('[lumenize] uncaught', err);
        notePageError('uncaught in a component', err);
      };
      const host = document.createElement('div');
      host.id = 'lumenize-ui';
      document.body.appendChild(host);
      // TEMP → target: no directive. vue-tsc types every `.vue` default export as a virtual-DOM
      // component, a `<script setup vapor>` one included, so the call fails TS2345. The directive
      // goes the day vue-tsc types it as Vapor, which then fails the unused directive with TS2578.
      // @ts-expect-error TS2345: vue-tsc types a Vapor-compiled `.vue` as a virtual-DOM component
      createVaporApp(ToastList, { store }).mount(host);
    },
  };
}
