/**
 * What the setup page shows, decided in functions a test can call rather than in the order of its
 * template's branches.
 */
import type { HostWaitPhase } from './use-host-wait';

/**
 * What the page on an account's or an app's host draws:
 *  - `connecting`: until the client connects. With no session it has already sent the page to log in.
 *  - `preview`: the app being built, in its Studio.
 *  - `setup`: the wait for a new app, where an account's page was opened at `/setup/crm`. `settingUp`
 *    is that path's app, `null` for a path that names none, and `undefined` on any other path.
 *  - `universe`: the account's page.
 */
export type StageMode = 'connecting' | 'preview' | 'setup' | 'universe';

export function stageModeOf({ connected, workspace, settingUp }: {
  connected: boolean; workspace: boolean; settingUp: string | null | undefined;
}): StageMode {
  if (!connected) return 'connecting';
  if (workspace) return 'preview';
  return settingUp === undefined ? 'universe' : 'setup';
}

/**
 *  - `checking`: whether the app exists, or whether its host already answers, is not known yet.
 *  - `no-such-app`: the account has none by that name.
 *  - `waiting`: the host does not answer yet.
 *  - `gone-wrong`: it has not answered for so long that the setup has failed.
 *  - `ready`: the host answered, and going there is left to the person.
 *  - `leaving`: the host answered, and the page goes there by itself.
 */
export type SetupStage = 'checking' | 'no-such-app' | 'waiting' | 'gone-wrong' | 'ready' | 'leaving';

/**
 * Whether the account holds the app its path names: `undefined` until the account's list has
 * arrived. `app` is `null` when the path held no slug, which names no app whatever the list says.
 */
export function appExists(account: string, app: string | null, apps: readonly { scope: string }[] | undefined): boolean | undefined {
  if (app === null) return false;
  return apps?.some((a) => a.scope === `${account}.${app}`);
}

/**
 * `busy`: something is typed or chosen and not saved, or one of the page's own forms is open.
 * `asked`: the page has already said that the app is ready, so it goes on waiting for the person even
 * once they have cleared what they typed.
 */
export function setupStage({ exists, phase, busy, asked }: {
  exists: boolean | undefined; phase: HostWaitPhase; busy: boolean; asked: boolean;
}): SetupStage {
  if (exists === false) return 'no-such-app';
  if (exists === undefined || phase === 'asking') return 'checking';
  if (phase === 'waiting') return 'waiting';
  if (phase === 'overdue') return 'gone-wrong';
  return phase === 'late' || busy || asked ? 'ready' : 'leaving';
}
