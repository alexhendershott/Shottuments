/**
 * Saved progress — localStorage persistence for campaign progress, best
 * rescue counts, and instant-replay state (criterion S7).
 *
 * The repository takes a Storage-like backend so tests can run the exact
 * same round-trip against an in-memory stub the browser runs against
 * localStorage. Only plain JSON value data is stored, and nothing here
 * imports the sim.
 */

/** Saved state for one level index (0-based campaign order). */
export interface LevelProgress {
  /** True once the level's quota has been met at least once. */
  cleared: boolean;
  /** Best rescue count achieved, 0 when never played to a result. */
  bestRescued: number;
}

export interface ProgressData {
  /** Highest level index available to play (all indices <= it are open). */
  unlockedIndex: number;
  levels: LevelProgress[];
}

export const CAMPAIGN_LEVEL_COUNT = 5;

export function emptyProgress(): ProgressData {
  return {
    unlockedIndex: 0,
    levels: Array.from({ length: CAMPAIGN_LEVEL_COUNT }, () => ({
      cleared: false,
      bestRescued: 0,
    })),
  };
}

/** Minimal Storage surface (localStorage satisfies it; tests pass a stub). */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const PROGRESS_KEY = 'lemmings2026.progress.v1';

/** Load saved progress; corrupt or missing data yields fresh progress. */
export function loadProgress(storage: StorageLike): ProgressData {
  const raw = storage.getItem(PROGRESS_KEY);
  if (raw === null) return emptyProgress();
  try {
    const parsed = JSON.parse(raw) as Partial<ProgressData>;
    const fresh = emptyProgress();
    const parsedLevels = parsed.levels;
    if (
      typeof parsed.unlockedIndex !== 'number' ||
      !Array.isArray(parsedLevels) ||
      parsedLevels.length !== CAMPAIGN_LEVEL_COUNT
    ) {
      return fresh;
    }
    const levels = fresh.levels.map((lvl, i) => {
      const saved = parsedLevels[i]!;
      return {
        cleared: saved.cleared === true,
        bestRescued:
          typeof saved.bestRescued === 'number' && Number.isFinite(saved.bestRescued)
            ? Math.max(0, Math.floor(saved.bestRescued))
            : 0,
      };
    });
    return {
      unlockedIndex: Math.min(
        Math.max(0, Math.floor(parsed.unlockedIndex)),
        CAMPAIGN_LEVEL_COUNT - 1,
      ),
      levels,
    };
  } catch {
    // Corrupted save: start fresh rather than crash the shell.
    return emptyProgress();
  }
}

/** Persist progress; throws only if storage itself is unavailable. */
export function saveProgress(storage: StorageLike, data: ProgressData): void {
  storage.setItem(PROGRESS_KEY, JSON.stringify(data));
}

/**
 * Record a finished level. Meeting the quota clears it and unlocks the next
 * (criterion S5); the best rescue count always tracks the maximum.
 */
export function recordResult(
  data: ProgressData,
  levelIndex: number,
  rescued: number,
  quota: number,
): ProgressData {
  if (levelIndex < 0 || levelIndex >= CAMPAIGN_LEVEL_COUNT) {
    throw new RangeError(`levelIndex ${levelIndex} outside campaign`);
  }
  const levels = data.levels.map((lvl, i) =>
    i === levelIndex
      ? {
          cleared: lvl.cleared || rescued >= quota,
          bestRescued: Math.max(lvl.bestRescued, rescued),
        }
      : lvl,
  );
  // Meeting the quota unlocks the next level; clearing a later-opened level
  // never re-locks anything (unlock front is a high-water mark).
  const unlockedIndex =
    rescued >= quota
      ? Math.min(Math.max(data.unlockedIndex, levelIndex + 1), CAMPAIGN_LEVEL_COUNT - 1)
      : data.unlockedIndex;
  return { unlockedIndex, levels };
}
