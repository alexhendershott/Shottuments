import { describe, expect, it } from 'vitest';
import { SnapshotRing, takeSnapshot, restoreSnapshot } from '../src/sim/snapshots';
import { createSimState, tickSim } from '../src/sim/sim';
import type { LevelDef } from '../src/sim/types';

export const TEST_LEVEL: LevelDef = {
  name: 'Test Level',
  rows: [
    '                                        ',
    '                              ^^^^      ',
    '                                        ',
    '                                        ',
    '                    %%%%%%              ',
    '          %%%%%%%%%%%%%%%%%%%%          ',
    '########################################',
    '########################################',
  ],
  hatch: { x: 24, y: 24, intervalTicks: 30, count: 4 },
  exit: { x: 320, y: 40, w: 24, h: 16 },
  quota: 2,
  waterRiseDelayTicks: 0,
  waterRiseIntervalTicks: 60,
  inventory: { builder: 2, digger: 1, blocker: 1 },
  timeLimitTicks: 60 * 60,
};

describe('snapshot ring buffer', () => {
  it('is bounded by capacity', () => {
    const state = createSimState(TEST_LEVEL, 42);
    const ring = new SnapshotRing(3);
    for (let i = 0; i < 10; i++) {
      state.tick = i;
      ring.push(takeSnapshot(state));
    }
    expect(ring.length).toBe(3);
    // Only the newest snapshots survive.
    expect(ring.findAtOrBefore(9)?.tick).toBe(9);
    expect(ring.findAtOrBefore(7)?.tick).toBe(7);
    expect(ring.findAtOrBefore(6)).toBeUndefined();
  });

  it('rejects zero capacity', () => {
    expect(() => new SnapshotRing(0)).toThrow();
  });

  it('returns the newest snapshot at or before the requested tick', () => {
    const state = createSimState(TEST_LEVEL, 42);
    const ring = new SnapshotRing(10);
    for (const t of [10, 20, 30]) {
      state.tick = t;
      ring.push(takeSnapshot(state));
    }
    expect(ring.findAtOrBefore(35)?.tick).toBe(30);
    expect(ring.findAtOrBefore(20)?.tick).toBe(20);
    expect(ring.findAtOrBefore(19)?.tick).toBe(10);
    expect(ring.findAtOrBefore(5)).toBeUndefined();
  });
});

describe('snapshot restore isolation', () => {
  it('restoring does not alias live state', () => {
    const state = createSimState(TEST_LEVEL, 7);
    tickSim(state, TEST_LEVEL);
    const snap = takeSnapshot(state);

    restoreSnapshot(state, snap);
    const creatureCount = snap.creatures.length;
    state.creatures.push({
      id: 999,
      x: 0,
      y: 0,
      dir: 1,
      state: 'walking',
      vy: 0,
      fallStartY: 0,
      job: null,
      climber: false,
      floater: false,
      jobTicks: 0,
      buildSteps: 0,
    });
    state.terrain.cells[0] = 99;

    // The snapshot must be untouched by mutations to the restored state.
    expect(snap.creatures).toHaveLength(creatureCount);
    expect(snap.terrain.cells[0]).toBe(0);
  });
});
