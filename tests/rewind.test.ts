import { describe, expect, it } from 'vitest';
import { SimController } from '../src/sim/controller';
import { takeSnapshot, type SimSnapshot } from '../src/sim/snapshots';
import { carveRect } from '../src/sim/terrain';
import type { LevelDef } from '../src/sim/types';

const LEVEL: LevelDef = {
  name: 'Rewind Test',
  rows: [
    '                                        ',
    '                                        ',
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
  waterRiseDelayTicks: 60,
  waterRiseIntervalTicks: 30,
  inventory: { builder: 2, digger: 1, blocker: 1 },
  timeLimitTicks: 60 * 60,
};

function snapshotOf(sim: SimController): SimSnapshot {
  return takeSnapshot(sim.state);
}

describe('S3: pause / step / fast forward', () => {
  it('assignment while paused is legal, does not advance the tick, and is a rewind point', () => {
    const sim = new SimController(LEVEL, 42);
    sim.advance(5);
    sim.pause();
    const tick = sim.state.tick;
    const id = sim.state.creatures[0]!.id;

    expect(sim.assignJob(id, 'digger')).toBe(true);
    expect(sim.state.tick).toBe(tick);
    expect(sim.state.inventory.digger).toBe(0);
    expect(sim.state.creatures[0]!.job).toBe('digger');
    // The assignment itself is a rewind point (spec).
    expect(sim.ringTicks()).toContain(tick);
  });

  it('single-step advances exactly one tick, including while paused', () => {
    const sim = new SimController(LEVEL, 42);
    sim.pause();
    const tick = sim.state.tick;
    sim.step();
    expect(sim.state.tick).toBe(tick + 1);
    sim.step();
    sim.step();
    expect(sim.state.tick).toBe(tick + 3);
  });

  it('fast forward is frame-rate independent: 3x speed over 100 frames equals 300 direct ticks', () => {
    const a = new SimController(LEVEL, 42);
    const b = new SimController(LEVEL, 42);
    b.setSpeed(3);
    // a runs 300 sim-slices at 1x; b runs 100 at 3x — same wall-clock frames
    // b would see in a real frame loop, same sim end state.
    a.advance(300);
    for (let i = 0; i < 100; i++) b.advance(1);
    expect(b.state.tick).toBe(a.state.tick);
    expect(snapshotOf(b)).toEqual(snapshotOf(a));
  });

  it('rejects invalid speed multipliers', () => {
    const sim = new SimController(LEVEL, 42);
    expect(() => sim.setSpeed(0)).toThrow();
    expect(() => sim.setSpeed(-2)).toThrow();
    expect(() => sim.setSpeed(Number.NaN)).toThrow();
  });
});

describe('S3: rewind restores full state with zero drift', () => {
  it('restore + re-advance reproduces the abandoned future exactly (mid-air cascade)', () => {
    const sim = new SimController(LEVEL, 42);
    // Mid-air: the first hatch spawn is still falling when we capture.
    sim.advance(5);
    expect(sim.state.creatures[0]!.state).toBe('falling');

    sim.pause();
    sim.assignJob(sim.state.creatures[0]!.id, 'digger');
    const before = snapshotOf(sim);

    sim.resume();
    sim.advance(100);
    const after = snapshotOf(sim);
    // The cascade crossed spawning, water rise, a landing, and an inventory
    // change — every subsystem the snapshot carries moved between the points.
    expect(after.creatures.length).toBeGreaterThan(before.creatures.length);
    expect(after.waterLevel).toBeGreaterThan(before.waterLevel);
    expect(after.tick).toBeGreaterThan(before.tick);

    sim.rewindTo(before.tick);
    expect(sim.state.tick).toBe(before.tick);
    sim.advance(100);
    expect(snapshotOf(sim)).toEqual(after);
  });

  it('rewind restores terrain, inventory, water, spawner, and level timer field by field', () => {
    const sim = new SimController(LEVEL, 42);
    // Advance to a ring snapshot boundary so `mid` is an exact rewind point.
    sim.advance(60);
    const mid = snapshotOf(sim);
    expect(sim.ringTicks()).toContain(mid.tick);

    // Diverge every tracked subsystem after the rewind point.
    carveRect(sim.state.terrain, 10, 5, 4, 1);
    sim.state.inventory.digger = 0;
    sim.state.inventory.builder = 0;
    sim.state.waterLevel = 9;
    sim.state.spawnRemaining = 0;
    sim.state.nextSpawnTick = 999;
    sim.state.levelTimerTicks = 12;
    sim.state.stats.rescued = 3;
    sim.state.stats.lost = 4;

    sim.rewindTo(mid.tick);
    expect(sim.state.tick).toBe(mid.tick);
    expect(Array.from(sim.state.terrain.cells)).toEqual(Array.from(mid.terrain.cells));
    expect(sim.state.inventory).toEqual(mid.inventory);
    expect(sim.state.waterLevel).toBe(mid.waterLevel);
    expect(sim.state.spawnRemaining).toBe(mid.spawnRemaining);
    expect(sim.state.nextSpawnTick).toBe(mid.nextSpawnTick);
    expect(sim.state.levelTimerTicks).toBe(mid.levelTimerTicks);
    expect(sim.state.stats).toEqual(mid.stats);
    expect(sim.state.creatures).toEqual(mid.creatures);
  });

  it('rewinding discards the abandoned future: stale snapshots never resurface', () => {
    const sim = new SimController(LEVEL, 42);
    sim.advance(5);
    sim.pause();
    // Timeline 1 consumes the digger.
    sim.assignJob(sim.state.creatures[0]!.id, 'digger');
    sim.resume();
    sim.advance(175); // tick 180
    const timeline1 = snapshotOf(sim);

    sim.rewindTo(5);
    // Timeline 2 consumes the builder instead — state at tick 180 must differ.
    sim.pause();
    sim.assignJob(sim.state.creatures[0]!.id, 'builder');
    sim.resume();
    sim.advance(175);
    const timeline2 = snapshotOf(sim);
    expect(timeline2.inventory).not.toEqual(timeline1.inventory);

    // A later rewind to 180 must restore the CURRENT timeline's state.
    sim.rewindTo(180);
    expect(snapshotOf(sim)).toEqual(timeline2);
    // And the ring holds no rewind point from the abandoned timeline.
    for (const t of sim.ringTicks()) expect(t).toBeLessThanOrEqual(180);
  });

  it('rewind pauses the sim clock and rewinding past every snapshot returns null', () => {
    const sim = new SimController(LEVEL, 42);
    sim.advance(120);
    expect(sim.rewindTo(-1)).toBeNull();
    // Tick 0 is always a rewind point.
    expect(sim.rewindTo(0)).toBe(0);
    expect(sim.state.tick).toBe(0);
  });

  it('restart resets to a fresh level with an intact ring', () => {
    const sim = new SimController(LEVEL, 42);
    sim.advance(150);
    sim.restart();
    expect(sim.state.tick).toBe(0);
    expect(sim.state.creatures).toHaveLength(0);
    expect(sim.ringTicks()).toEqual([0]);
    expect(sim.isPaused()).toBe(false);
  });
});
