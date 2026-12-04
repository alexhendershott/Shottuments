import { describe, expect, it } from 'vitest';
import { CAMPAIGN } from '../src/game/levels';
import { SOLUTIONS, evaluate } from '../src/game/solutions';

/** One solution per campaign level, in order (S6). */
describe('campaign solutions', () => {
  it('covers every campaign level in order', () => {
    expect(SOLUTIONS.length).toBe(CAMPAIGN.length);
    SOLUTIONS.forEach((s, i) => expect(s.level).toBe(CAMPAIGN[i]));
  });

  it('every level: scripted solution meets the quota', () => {
    SOLUTIONS.forEach((s, i) => {
      const result = evaluate(s);
      expect(
        result.quotaMet,
        `level ${i + 1} (${s.level.name}) rescued ${result.rescued}, quota ${s.quota}`,
      ).toBe(true);
    });
  });

  it('every level: scripted solution achieves the full save', () => {
    SOLUTIONS.forEach((s, i) => {
      const result = evaluate(s);
      expect(
        result.fullSave,
        `level ${i + 1} (${s.level.name}) rescued ${result.rescued}, full save ${s.fullSave}`,
      ).toBe(true);
    });
  });

  it('level 1 is finishable on instinct in under 60s of game time (S6)', () => {
    const result = evaluate(SOLUTIONS[0]!);
    expect(result.quotaMet).toBe(true);
    // The last rescue landing is when the level was won; the level runs to
    // its time limit afterwards only because the script lets stragglers walk.
    expect(result.lastRescueTick).toBeLessThan(60 * 60);
  });

  it('declared quotas are achievable numbers (at least 1, at most the hatch count)', () => {
    CAMPAIGN.forEach((level) => {
      const capacity =
        level.hatch.count + (level.extraHatches?.reduce((n, h) => n + h.count, 0) ?? 0);
      expect(level.quota).toBeGreaterThan(0);
      expect(level.quota).toBeLessThanOrEqual(capacity);
    });
  });
});
