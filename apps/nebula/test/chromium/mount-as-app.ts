/** A component mounted as a generated app mounts its root, by `createVaporApp` into a host of its own. */
import { createVaporApp, type Plugin } from 'vue';

/** One mounted root. `unmount` takes the app and its host away, and does nothing a second time. */
export interface MountedApp {
  host: HTMLElement;
  unmount(): void;
}

const live = new Set<MountedApp>();

export function mountAsApp(
  component: Parameters<typeof createVaporApp>[0], { props, plugin }: { props?: Record<string, unknown>; plugin?: Plugin } = {},
): MountedApp {
  const host = document.createElement('div');
  host.id = `app-${crypto.randomUUID()}`;
  document.body.appendChild(host);
  const app = createVaporApp(component, props);
  if (plugin) app.use(plugin);
  app.mount(`#${host.id}`);
  const mounted: MountedApp = {
    host,
    unmount() {
      if (!live.delete(mounted)) return;
      app.unmount();
      host.remove();
    },
  };
  live.add(mounted);
  return mounted;
}

/** Unmount every root a test left mounted, for an `afterEach`. */
export function unmountAll(): void {
  for (const mounted of [...live]) mounted.unmount();
}
