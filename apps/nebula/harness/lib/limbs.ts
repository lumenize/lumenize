/** Run each limb by name, and fail at the end with every one that failed. */
export function limbs(): { limb(name: string, body: () => Promise<void>): Promise<void>; finish(): void } {
  const failures: string[] = [];
  return {
    limb: async (name, body) => {
      try {
        await body();
        console.log(`  ✓ ${name}`);
      } catch (err) {
        failures.push(`${name}: ${(err as Error).message}`);
        console.log(`  ✗ ${name}: ${(err as Error).message}`);
      }
    },
    finish: () => { if (failures.length) throw new Error(`${failures.length} limb(s) failed:\n  ${failures.join('\n  ')}`); },
  };
}

/**
 * Print whether the real model did what the guidance asks, and never fail on it: what it writes is
 * its own choice. A line ends the run with how many it did not.
 */
export function reported(scenario: string): { report(limb: string, did: boolean, seen: string): void; finish(): void } {
  const missed: string[] = [];
  let count = 0;
  return {
    report: (limb, did, seen) => {
      count++;
      if (!did) missed.push(limb);
      console.log(`  ${did ? '✓' : '⚠️ NOT'} (reported) — ${limb}: ${seen}`);
    },
    finish: () => { console.log(`[${scenario}] ${count - missed.length} of ${count} reported limbs held${missed.length ? `; not: ${missed.join(' · ')}` : ''}`); },
  };
}
