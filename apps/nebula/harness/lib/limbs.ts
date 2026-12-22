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
