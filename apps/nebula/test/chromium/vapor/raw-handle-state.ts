/** What `raw-handle-release.test.ts` hands its fixtures: the Client, and what each subscribes to in setup. */
import type { QueryDescriptor } from '@lumenize/resources/frontend';

export const rawHandle: { client?: any; query?: QueryDescriptor; todoId?: string } = {};
