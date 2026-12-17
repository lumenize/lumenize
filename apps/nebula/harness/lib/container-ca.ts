/**
 * The build-box image's one concession to a sandbox whose egress runs through a TLS-intercepting
 * proxy, such as Claude Code on the web: stage that proxy's CA into the image's build context, where
 * the Dockerfile's `ccr-ca.crt*` hook trusts it for the image's own `curl`, `apt` and `npm` steps.
 *
 * Such a sandbox publishes its bundle in `NODE_EXTRA_CA_CERTS` or `SSL_CERT_FILE`. With neither set
 * (GitHub Actions, a Mac with direct internet) this stages nothing and the hook stays inert, so no CA
 * ever reaches a deployed image: the deploy builds from a checkout where the file is absent and
 * gitignored. Call it before a boot that builds the image, and the returned cleanup once that boot
 * ends. Two boots at once would share the one file, which is harmless while both stage the same CA.
 */
import { copyFileSync, existsSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** `apps/nebula/container/ccr-ca.crt`, the path the Dockerfile's hook copies. Gitignored. */
const STAGED_CA_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '../../container/ccr-ca.crt');

export function stageContainerProxyCa(): () => void {
  const caSource = process.env.NODE_EXTRA_CA_CERTS || process.env.SSL_CERT_FILE;
  if (!caSource || !existsSync(caSource)) return () => {};
  copyFileSync(caSource, STAGED_CA_PATH);
  return () => rmSync(STAGED_CA_PATH, { force: true });
}
