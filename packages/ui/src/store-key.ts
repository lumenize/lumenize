import type { InjectionKey } from 'vue';
import type { NebulaStore } from '@lumenize/resources/frontend';

/**
 * The page's store, which `createLumenizeUi` provides to every component of the app it is installed
 * in. A component that needs the page's Client, as `FileImage` does, injects it and asks `clientOf`.
 */
export const LUMENIZE_STORE: InjectionKey<NebulaStore> = Symbol('lumenize-store');
