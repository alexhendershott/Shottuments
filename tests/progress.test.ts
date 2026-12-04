import { describe, expect, it } from 'vitest';
import {
  emptyProgress,
  loadProgress,
  recordResult,
  saveProgress,
  PROGRESS_KEY,
  CAMPAIGN_LEVEL_COUNT,
  type StorageLike,
} from '../src/game/progress';

/** In-memory Storage stub — the same surface localStorage satisfies. */
function stubStorage(): StorageLike & { dump(): string; put(raw: string): void } {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    dump: () => map.get(PROGRESS_KEY) ?? '',
    put: (raw) => void map.set(PROGRESS_KEY, raw),
  };
}

/** S7: saved progress, best rescue counts survive a reload round-trip. */
describe('progress persistence', () => {
  it('fresh storage yields empty progress with level 0 open', () => {
    const store = stubStorage();
    const p = loadProgress(store);
    expect(p.unlockedIndex).toBe(0);
    expect(p.levels).toHaveLength(CAMPAIGN_LEVEL_COUNT);
    expect(p.levels.every((l) => !l.cleared && l.bestRescued === 0)).toBe(true);
  });

  it('round-trips through save/load with best counts intact', () => {
    const store = stubStorage();
    let p = loadProgress(store);
    p = recordResult(p, 0, 7, 5); // clears level 0, unlocks 1
    p = recordResult(p, 0, 9, 5); // better run later
    saveProgress(store, p);

    // Simulated reload: a brand-new load from the same storage.
    const reloaded = loadProgress(store);
    expect(reloaded.unlockedIndex).toBe(1);
    expect(reloaded.levels[0]).toEqual({ cleared: true, bestRescued: 9 });
  });

  it('under-quota results record a best but unlock nothing', () => {
    let p = emptyProgress();
    p = recordResult(p, 0, 2, 5);
    expect(p.unlockedIndex).toBe(0);
    expect(p.levels[0]).toEqual({ cleared: false, bestRescued: 2 });
  });

  it('clearing a later level never re-locks earlier ones', () => {
    let p = emptyProgress();
    p = recordResult(p, 0, 5, 5);
    p = recordResult(p, 1, 5, 5);
    expect(p.unlockedIndex).toBe(2);
    // An old replay of level 0 leaves the unlock front where it was.
    p = recordResult(p, 0, 5, 5);
    expect(p.unlockedIndex).toBe(2);
  });

  it('the final level cannot unlock past the campaign end', () => {
    let p = emptyProgress();
    p = recordResult(p, CAMPAIGN_LEVEL_COUNT - 1, 9, 5);
    expect(p.unlockedIndex).toBe(CAMPAIGN_LEVEL_COUNT - 1);
    expect(p.levels[CAMPAIGN_LEVEL_COUNT - 1]!.cleared).toBe(true);
  });

  it('corrupt or malformed saves fall back to fresh progress', () => {
    const store = stubStorage();
    store.put('not json at all');
    expect(loadProgress(store).unlockedIndex).toBe(0);

    store.put(JSON.stringify({ unlockedIndex: 'x', levels: [] }));
    expect(loadProgress(store).unlockedIndex).toBe(0);

    store.put(JSON.stringify({ unlockedIndex: 2, levels: [{ cleared: true }] }));
    expect(loadProgress(store).levels).toHaveLength(CAMPAIGN_LEVEL_COUNT);
  });

  it('negative or junk numbers in saves are clamped, not trusted', () => {
    const store = stubStorage();
    store.put(
      JSON.stringify({
        unlockedIndex: 99,
        levels: Array.from({ length: CAMPAIGN_LEVEL_COUNT }, () => ({
          cleared: 'yes',
          bestRescued: -5,
        })),
      }),
    );
    const p = loadProgress(store);
    expect(p.unlockedIndex).toBe(CAMPAIGN_LEVEL_COUNT - 1);
    expect(p.levels[0]).toEqual({ cleared: false, bestRescued: 0 });
  });
});
