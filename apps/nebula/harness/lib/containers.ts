import { spawnSync } from 'node:child_process';

/**
 * Stop the containers a killed `wrangler dev` leaves running. `pkill -9` takes workerd down before
 * it can stop its containers, so every container scenario a sweep kills leaves a
 * `cloudflare/proxy-everything` sidecar up, and a pile of them hangs `apps/nebula`'s vitest run
 * after its last test. It then removes every such container that has exited, which a stop leaves
 * behind: 1,062 had piled up over a few sweeps by 2026-12-02. Only containers a Nebula
 * `wrangler dev` named (`workerd-nebula-…`) are touched; with no Docker running there are none.
 * Returns how many it stopped.
 */
export function stopOrphanedContainers(): number {
  const listed = spawnSync('docker', ['ps', '-q', '--filter', 'name=workerd-nebula-'], { encoding: 'utf8' });
  const ids = (listed.stdout ?? '').split('\n').filter(Boolean);
  if (ids.length > 0) spawnSync('docker', ['stop', ...ids], { stdio: 'ignore' });
  const exited = spawnSync('docker', ['ps', '-aq', '--filter', 'name=workerd-nebula-', '--filter', 'status=exited'], { encoding: 'utf8' });
  const gone = (exited.stdout ?? '').split('\n').filter(Boolean);
  if (gone.length > 0) spawnSync('docker', ['rm', ...gone], { stdio: 'ignore' });
  return ids.length;
}
