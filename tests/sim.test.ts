import { describe, expect, it } from 'vitest';
import { SimController } from '../src/sim/controller';
import { createSimState, tickSim, TICK_HZ } from '../src/sim/sim';
import type { SimState } from '../src/sim/types';
import { TEST_LEVEL } from './snapshots.test';

function deepEqualState(a: SimState, b: SimState): boolean {
  return (
    a.tick === b.tick &&
    a.terrain.cells.every((v, i) => v === b.terrain.cells[i]) &&
    JSON.stringify(a.creatures) === JSON.stringify(b.creatures) &&
    a.spawnRemaining === b.spawnRemaining &&
    a.nextSpawnTick === b.nextSpawnTick &&
    a.nextCreatureId === b.nextCreatureId &&
    a.waterLevel === b.waterLevel &&
    a.levelTimerTicks === b.levelTimerTicks &&
    JSON.stringify(a.inventory) === JSON.stringify(b.inventory) &&
    a.rngState === b.rngState &&
    JSON.stringify(a.stats) === JSON.stringify(b.stats)
  );
}

describe('snapshot/restore equivalence', () => {
  it('serialize at T, advance K, restore, re-advance — identical states', () => {
    const a = createSimState(TEST_LEVEL, 123);
    const b = createSimState(TEST_LEVEL, 123);

    // Advance both to tick T.
    for (let i = 0; i < 200; i++) tickSim(a, TEST_LEVEL);
    const snap = structuredClone({
      tick: a.tick,
      terrain: { width: a.terrain.width, height: a.terrain.height, cells: [...a.terrain.cells] },
      creatures: a.creatures,
      spawnRemaining: a.spawnRemaining,
      nextSpawnTick: a.nextSpawnTick,
      nextCreatureId: a.nextCreatureId,
      waterLevel: a.waterLevel,
      levelTimerTicks: a.levelTimerTicks,
      inventory: a.inventory,
      rngState: a.rngState,
      stats: a.stats,
    });

    // Advance a further K ticks; restore b to T then advance the same K.
    for (let i = 0; i < 150; i++) tickSim(a, TEST_LEVEL);
    b.terrain = {
      width: snap.terrain.width,
      height: snap.terrain.height,
      cells: new Uint8Array(snap.terrain.cells),
    };
    b.creatures = snap.creatures.map((c) => ({ ...c }));
    b.tick = snap.tick;
    b.spawnRemaining = snap.spawnRemaining;
    b.nextSpawnTick = snap.nextSpawnTick;
    b.nextCreatureId = snap.nextCreatureId;
    b.waterLevel = snap.waterLevel;
    b.levelTimerTicks = snap.levelTimerTicks;
    b.inventory = { ...snap.inventory };
    b.rngState = snap.rngState;
    b.stats = { ...snap.stats };

    for (let i = 0; i < 150; i++) tickSim(b, TEST_LEVEL);
    expect(deepEqualState(a, b)).toBe(true);
  });

  it('mid-air restore: creature falling is restored exactly', () => {
    // Per-tick snapshots so the rewind lands exactly on the mid-air moment.
    const sim = new SimController(TEST_LEVEL, 123, {
      snapshotIntervalTicks: 1,
      ringCapacity: 1000,
    });
    // Step until some creature is mid-air (falling from the hatch).
    let falling = undefined;
    for (let i = 0; i < 200 && !falling; i++) {
      sim.step();
      falling = sim.state.creatures.find((c) => c.state === 'falling');
    }
    expect(falling).toBeDefined();

    const midAirTick = sim.state.tick;
    const midAir = structuredClone({
      x: falling!.x,
      y: falling!.y,
      vy: falling!.vy,
      fallStartY: falling!.fallStartY,
      state: falling!.state,
    });

    // Advance past the landing.
    for (let i = 0; i < 120; i++) sim.step();
    expect(sim.state.tick).toBeGreaterThan(midAirTick + 100);

    // Rewind to the mid-air moment and compare.
    expect(sim.rewindTo(midAirTick)).not.toBeNull();
    const restored = sim.state.creatures.find((c) => c.id === falling!.id);
    expect(restored).toBeDefined();
    expect(restored!.x).toBe(midAir.x);
    expect(restored!.y).toBe(midAir.y);
    expect(restored!.vy).toBe(midAir.vy);
    expect(restored!.fallStartY).toBe(midAir.fallStartY);
    expect(restored!.state).toBe(midAir.state);
  });

  it('full-state rewind restores terrain, counters, timer, and inventory', () => {
    const sim = new SimController(TEST_LEVEL, 123, { snapshotIntervalTicks: 10 });
    for (let i = 0; i < 100; i++) sim.step();

    const earlyTick = sim.state.tick;
    const early = structuredClone({
      tick: sim.state.tick,
      waterLevel: sim.state.waterLevel,
      levelTimerTicks: sim.state.levelTimerTicks,
      inventory: { ...sim.state.inventory },
      stats: { ...sim.state.stats },
      spawnRemaining: sim.state.spawnRemaining,
    });

    for (let i = 0; i < 300; i++) sim.step();
    sim.state.inventory.digger -= 1; // simulate a spent tool
    sim.state.stats.lost += 1;

    expect(sim.rewindTo(earlyTick)).not.toBeNull();
    expect(sim.state.tick).toBe(early.tick);
    expect(sim.state.waterLevel).toBe(early.waterLevel);
    expect(sim.state.levelTimerTicks).toBe(early.levelTimerTicks);
    expect(sim.state.inventory).toEqual(early.inventory);
    expect(sim.state.stats).toEqual(early.stats);
    expect(sim.state.spawnRemaining).toBe(early.spawnRemaining);
  });

  it('rewind past the ring horizon returns null', () => {
    const sim = new SimController(TEST_LEVEL, 123, {
      snapshotIntervalTicks: 10,
      ringCapacity: 3,
    });
    for (let i = 0; i < 200; i++) sim.step();
    expect(sim.rewindTo(0)).toBeNull();
  });
});

describe('command interface', () => {
  it('pause freezes the sim; step advances exactly one tick', () => {
    const sim = new SimController(TEST_LEVEL, 123);
    sim.pause();
    sim.advance(10);
    expect(sim.state.tick).toBe(0);

    sim.step();
    expect(sim.state.tick).toBe(1);
    sim.step();
    expect(sim.state.tick).toBe(2);
  });

  it('assignJob works while paused and reserves inventory', () => {
    const sim = new SimController(TEST_LEVEL, 123);
    sim.step(); // spawn first creature
    sim.pause();
    const creature = sim.state.creatures[0]!;
    const before = sim.state.inventory.digger;
    expect(sim.assignJob(creature.id, 'digger')).toBe(true);
    expect(sim.state.inventory.digger).toBe(before - 1);
    expect(sim.state.tick).toBe(1); // still paused
  });

  it('assignJob rejects unknown creatures and empty inventory', () => {
    const sim = new SimController(TEST_LEVEL, 123);
    sim.step();
    expect(sim.assignJob(9999, 'digger')).toBe(false);
    const creature = sim.state.creatures[0]!;
    sim.state.inventory.digger = 0;
    expect(sim.assignJob(creature.id, 'digger')).toBe(false);
  });

  it('setSpeed validates input', () => {
    const sim = new SimController(TEST_LEVEL, 123);
    expect(() => sim.setSpeed(0)).toThrow();
    expect(() => sim.setSpeed(-1)).toThrow();
    expect(() => sim.setSpeed(NaN)).toThrow();
    sim.setSpeed(4);
    expect(sim.getSpeed()).toBe(4);
  });

  it('restart resets to a fresh state', () => {
    const sim = new SimController(TEST_LEVEL, 123);
    for (let i = 0; i < 100; i++) sim.step();
    sim.restart();
    expect(sim.state.tick).toBe(0);
    expect(sim.state.creatures).toHaveLength(0);
    expect(sim.state.stats.spawned).toBe(0);
  });
});

describe('auto-player stub', () => {
  it('runs scripted actions through the command interface', async () => {
    const { runAutoPlayer } = await import('../src/sim/autoPlayer');
    const sim = new SimController(TEST_LEVEL, 123);
    // Wait for a spawn, then assign.
    for (let i = 0; i < 5; i++) sim.step();
    const creature = sim.state.creatures[0]!;
    runAutoPlayer(sim, [{ tick: 5, creatureId: creature.id, job: 'digger' }], 100);
    expect(sim.state.creatures[0]!.job).toBe('digger');
  });
});

describe('sim constants', () => {
  it('runs at 60 Hz', () => {
    expect(TICK_HZ).toBe(60);
  });
});
