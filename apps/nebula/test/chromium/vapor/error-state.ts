/** What `vue-error-handler.test.ts` drives the throwing fixtures with. */
import { ref } from 'vue';

export const renderError = new Error('thrown in a first render');
export const updateError = new Error('thrown in an update');
export const breakIt = ref(false);
