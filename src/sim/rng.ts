/**
 * Deterministic seeded RNG whose entire state is one 32-bit number, so a
 * snapshot of the sim state reproduces the exact same future random sequence.
 * Mulberry32 — small, fast, good enough distribution for gameplay.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
