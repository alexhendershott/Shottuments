import { describe, expect, it } from 'vitest';
import { SimController } from '../src/sim/controller';
import { createSimState, tickSim, CELL_SIZE_PX } from '../src/sim/sim';
import {
  BLAST_MASK,
  BLAST_RADIUS_CELLS,
  BUILD_INTERVAL_TICKS,
  BUILD_MAX_STEPS,
  DEMOLITION_FUSE_TICKS,
} from '../src/sim/jobs';
import { CELL_EMPTY, CELL_SOLID, CELL_SOFT, cellAt } from '../src/sim/terrain';
import type { Creature, LevelDef } from '../src/sim/types';

/**
 * Fixture levels for the per-job suites. Each level isolates one job
 * behavior; the sim is driven only through the command interface or
 * tickSim — never by mutating state directly.
 */

const FULL_INVENTORY = {
  blocker: 2,
  builder: 2,
  basher: 2,
  miner: 2,
  digger: 2,
  climber: 2,
  floater: 2,
  demolition: 2,
};

/** Flat soft floor, open sky: digger, builder, basher-give-up, demolition. */
const FLAT_LEVEL: LevelDef = {
  name: 'Flat Fixture',
  rows: [
    '                                        ',
    '                                        ',
    '                                        ',
    '                                        ',
    '                                        ',
    '                                        ',
    '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
    '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  ],
  hatch: { x: 100, y: 40, intervalTicks: 30, count: 3 },
  exit: { x: 300, y: 40, w: 24, h: 16 },
  quota: 1,
  waterRiseDelayTicks: 0,
  waterRiseIntervalTicks: 60,
  inventory: FULL_INVENTORY,
  timeLimitTicks: 60 * 60,
};

/** Soft wall on a deep floor: basher, miner, climber, blocker bounce. */
const WALL_LEVEL: LevelDef = {
  name: 'Wall Fixture',
  rows: [
    '                                        ',
    '                                        ',
    '                                        ',
    '                                        ',
    '          %%%%                          ',
    '          %%%%                          ',
    '          %%%%                          ',
    '          %%%%                          ',
    '          %%%%                          ',
    '          %%%%                          ',
    '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
    '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  ],
  hatch: { x: 24, y: 40, intervalTicks: 30, count: 2 },
  exit: { x: 300, y: 72, w: 24, h: 16 },
  quota: 1,
  waterRiseDelayTicks: 0,
  waterRiseIntervalTicks: 60,
  inventory: FULL_INVENTORY,
  timeLimitTicks: 60 * 60,
};

/** Solid ceiling 2 rows above the floor: the build cannot get past brick 3. */
const CEILING_LEVEL: LevelDef = {
  name: 'Ceiling Fixture',
  rows: [
    '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
    '                                        ',
    '                                        ',
    '                                        ',
    '                                        ',
    '                                        ',
    '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
    '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  ],
  hatch: { x: 100, y: 40, intervalTicks: 30, count: 1 },
  exit: { x: 300, y: 40, w: 24, h: 16 },
  quota: 1,
  waterRiseDelayTicks: 0,
  waterRiseIntervalTicks: 60,
  inventory: FULL_INVENTORY,
  timeLimitTicks: 60 * 60,
};

/** Ledge with a deep pit: lethal falls and the floater. */
const PIT_LEVEL: LevelDef = {
  name: 'Pit Fixture',
  rows: [
    '                                        ',
    '                                        ',
    '                                        ',
    '                                        ',
    '                                        ',
    '                                        ',
    '%%%%%%%%%%      %%%%%%%%%%%%%%%%%%%%%%%%',
    '%%%%%%%%%%      %%%%%%%%%%%%%%%%%%%%%%%%',
    '%%%%%%%%%%      %%%%%%%%%%%%%%%%%%%%%%%%',
    '%%%%%%%%%%      %%%%%%%%%%%%%%%%%%%%%%%%',
    '%%%%%%%%%%      %%%%%%%%%%%%%%%%%%%%%%%%',
    '%%%%%%%%%%      %%%%%%%%%%%%%%%%%%%%%%%%',
    '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  ],
  hatch: { x: 24, y: 40, intervalTicks: 30, count: 1 },
  exit: { x: 300, y: 40, w: 24, h: 16 },
  quota: 1,
  waterRiseDelayTicks: 0,
  waterRiseIntervalTicks: 60,
  inventory: FULL_INVENTORY,
  timeLimitTicks: 60 * 60,
};

function stepUntil(sim: SimController, predicate: () => boolean, maxTicks: number): boolean {
  for (let i = 0; i < maxTicks; i++) {
    if (predicate()) return true;
    sim.step();
  }
  return predicate();
}

function firstCreature(sim: SimController): Creature {
  const c = sim.state.creatures[0];
  if (!c) throw new Error('no creature spawned');
  return c;
}

/** Step until the first creature has landed from the hatch drop. */
function awaitLanded(sim: SimController): Creature {
  stepUntil(
    sim,
    () => {
      const c = sim.state.creatures[0];
      return !!c && c.state === 'walking';
    },
    300,
  );
  return firstCreature(sim);
}

describe('S1: blocker', () => {
  it('stands in place and turns walkers around', () => {
    const sim = new SimController(WALL_LEVEL, 7);
    sim.step(); // spawn the blocker
    const blocker = awaitLanded(sim);
    expect(sim.assignJob(blocker.id, 'blocker')).toBe(true);
    expect(blocker.state).toBe('blocking');

    // The second creature spawns 30 ticks later at the same spot, walks
    // right, bounces off the wall (flip 1), walks back into the blocker
    // (flip 2). Two direction flips prove the blocker turned a walker.
    const walker = () => sim.state.creatures[1];
    let lastDir = 1;
    let flips = 0;
    const turned = stepUntil(
      sim,
      () => {
        const w = walker();
        if (!w) return false; // second creature not spawned yet
        if (w.dir !== lastDir) {
          flips++;
          lastDir = w.dir;
        }
        return flips >= 2;
      },
      900,
    );
    expect(turned).toBe(true);
    expect(blocker.state).toBe('blocking');
  });

  it('is freed when the ground under it is dug away', () => {
    const sim = new SimController(WALL_LEVEL, 7);
    sim.step();
    const blocker = awaitLanded(sim);
    sim.assignJob(blocker.id, 'blocker');
    expect(blocker.state).toBe('blocking');

    // The digger spawns at the same hatch column and digs the shaft the
    // blocker stands over; the blocker drops.
    const freed = stepUntil(
      sim,
      () => {
        const digger = sim.state.creatures[1];
        if (digger && digger.state === 'walking' && digger.job === null) {
          sim.assignJob(digger.id, 'digger');
        }
        return blocker.state !== 'blocking';
      },
      900,
    );
    expect(freed).toBe(true);
    expect(['falling', 'walking', 'digging']).toContain(blocker.state);
  });
});

describe('S1: builder', () => {
  it('places staircase bricks one step at a time into the bitmap', () => {
    const sim = new SimController(FLAT_LEVEL, 7);
    sim.step();
    const builder = awaitLanded(sim);
    sim.assignJob(builder.id, 'builder');

    const built = stepUntil(sim, () => builder.buildSteps >= 1, BUILD_INTERVAL_TICKS * 3);
    expect(built).toBe(true);
    // The brick sits just below the builder's feet, ahead of it: solid cells
    // in the bitmap where there was empty air.
    const brickX = Math.floor(builder.x / CELL_SIZE_PX) - 1;
    const brickY = Math.floor(builder.y / CELL_SIZE_PX) + 1;
    expect(cellAt(sim.state.terrain, brickX, brickY)).toBe(CELL_SOLID);
  });

  it('a ceiling interrupts the build and the creature turns back', () => {
    const sim = new SimController(CEILING_LEVEL, 7);
    sim.step();
    const builder = awaitLanded(sim);
    const initialDir = builder.dir;
    sim.assignJob(builder.id, 'builder');

    // The ceiling stops the build well before the max brick count.
    const interrupted = stepUntil(
      sim,
      () => builder.state !== 'building' && builder.job === null,
      BUILD_INTERVAL_TICKS * (BUILD_MAX_STEPS + 2),
    );
    expect(interrupted).toBe(true);
    expect(builder.state).toBe('walking');
    expect(builder.dir).toBe(-initialDir as -1 | 1);
    // Bricks were placed before the interrupt (the staircase exists).
    const solids = [...sim.state.terrain.cells].filter((v) => v === CELL_SOLID).length;
    expect(solids).toBeGreaterThan(0);
    expect(solids).toBeLessThan(BUILD_MAX_STEPS * 4);
  });

  it('stops building after the max brick count', () => {
    const sim = new SimController(FLAT_LEVEL, 7);
    sim.step();
    const builder = awaitLanded(sim);
    sim.assignJob(builder.id, 'builder');

    const done = stepUntil(
      sim,
      () => builder.state !== 'building',
      BUILD_INTERVAL_TICKS * (BUILD_MAX_STEPS + 2),
    );
    expect(done).toBe(true);
    expect(builder.buildSteps).toBe(0); // reset on completion
    expect(builder.state).toBe('walking');
  });
});

describe('S1: basher', () => {
  it('tunnels horizontally through soft terrain, preserving the floor', () => {
    const sim = new SimController(WALL_LEVEL, 7);
    sim.step();
    const basher = awaitLanded(sim);
    sim.assignJob(basher.id, 'basher');

    // Carves into the wall at body height.
    const carved = stepUntil(
      sim,
      () => {
        const cx = Math.floor(basher.x / CELL_SIZE_PX);
        const cy = Math.floor(basher.y / CELL_SIZE_PX) - 1;
        return cellAt(sim.state.terrain, cx + 1, cy) === CELL_EMPTY && basher.x > 80;
      },
      900,
    );
    expect(carved).toBe(true);
    expect(basher.state).not.toBe('dead');
    // The floor row under the tunnel is intact: the basher stands on terrain.
    const floorRow = Math.floor(basher.y / CELL_SIZE_PX) + 1;
    expect(cellAt(sim.state.terrain, Math.floor(basher.x / CELL_SIZE_PX), floorRow)).not.toBe(
      CELL_EMPTY,
    );
  });

  it('stops bashing when no soft terrain remains ahead', () => {
    const sim = new SimController(FLAT_LEVEL, 7);
    sim.step();
    const basher = awaitLanded(sim);
    sim.assignJob(basher.id, 'basher');
    // Open sky at body height: nothing to bash, it rejoins the crowd.
    const gaveUp = stepUntil(sim, () => basher.state !== 'bashing', 120);
    expect(gaveUp).toBe(true);
    expect(basher.state).toBe('walking');
  });
});

describe('S1: miner', () => {
  it('cuts diagonally downward through soft terrain', () => {
    const sim = new SimController(WALL_LEVEL, 7);
    sim.step();
    const miner = awaitLanded(sim);
    sim.assignJob(miner.id, 'miner');
    const startY = miner.y;

    const descended = stepUntil(sim, () => miner.y > startY + CELL_SIZE_PX, 900);
    expect(descended).toBe(true);
    expect(miner.state).not.toBe('dead');
  });
});

describe('S1: digger', () => {
  it('cuts a straight vertical shaft through soft terrain', () => {
    const sim = new SimController(FLAT_LEVEL, 7);
    sim.step();
    const digger = awaitLanded(sim);
    sim.assignJob(digger.id, 'digger');
    const startY = digger.y;

    const descended = stepUntil(sim, () => digger.y > startY + CELL_SIZE_PX, 120);
    expect(descended).toBe(true);

    // The shaft is straight: the start column is carved at both floor rows.
    const cx = Math.floor(digger.x / CELL_SIZE_PX);
    expect(cellAt(sim.state.terrain, cx, 6)).toBe(CELL_EMPTY);
    expect(cellAt(sim.state.terrain, cx, 7)).toBe(CELL_EMPTY);
    // ...and the column beside it is untouched floor.
    expect(cellAt(sim.state.terrain, cx + 1, 6)).toBe(CELL_SOFT);
  });

  it('stops digging when the ground below is not diggable', () => {
    const sim = new SimController(FLAT_LEVEL, 7);
    sim.step();
    const digger = awaitLanded(sim);
    sim.assignJob(digger.id, 'digger');
    const startY = digger.y;

    // Digs through both soft rows, then stops (nothing below but the map edge).
    const done = stepUntil(sim, () => digger.state !== 'digging', 600);
    expect(done).toBe(true);
    expect(digger.state).toBe('walking');
    expect(digger.y).toBeGreaterThan(startY);
  });
});

describe('S1: blocker/digger interaction', () => {
  it('dig under a blocker frees it and the crowd flows again', () => {
    const sim = new SimController(FLAT_LEVEL, 7);
    sim.step();
    const blocker = awaitLanded(sim);
    sim.assignJob(blocker.id, 'blocker');

    const freed = stepUntil(
      sim,
      () => {
        const digger = sim.state.creatures[1];
        if (digger && digger.state === 'walking' && digger.job === null) {
          sim.assignJob(digger.id, 'digger');
        }
        return blocker.state !== 'blocking';
      },
      900,
    );
    expect(freed).toBe(true);
  });
});

describe('S2: climber and floater are permanent', () => {
  it('climber persists across ticks and lets the creature scale a wall', () => {
    const sim = new SimController(WALL_LEVEL, 7);
    sim.step();
    const scout = awaitLanded(sim);
    sim.assignJob(scout.id, 'climber');
    expect(scout.climber).toBe(true);

    // Walk into the wall and climb it.
    const climbing = stepUntil(sim, () => scout.state === 'climbing', 900);
    expect(climbing).toBe(true);

    // Still a climber many ticks later.
    for (let i = 0; i < 50; i++) sim.step();
    expect(scout.climber).toBe(true);
  });

  it('floater persists across ticks and survives a lethal-height fall', () => {
    const sim = new SimController(PIT_LEVEL, 7);
    sim.step();
    const scout = awaitLanded(sim);
    sim.assignJob(scout.id, 'floater');
    expect(scout.floater).toBe(true);

    // Walks off the ledge into the pit; a floater survives any fall.
    const survived = stepUntil(sim, () => scout.state === 'walking' && scout.y > 90, 900);
    expect(survived).toBe(true);
    expect(scout.state).not.toBe('dead');
    expect(scout.floater).toBe(true);
  });

  it('climber + floater scout combo: both flags coexist', () => {
    const sim = new SimController(WALL_LEVEL, 7);
    sim.step();
    const scout = awaitLanded(sim);
    sim.assignJob(scout.id, 'climber');
    sim.assignJob(scout.id, 'floater');
    expect(scout.climber).toBe(true);
    expect(scout.floater).toBe(true);
  });
});

describe('S2: demolition', () => {
  it('counts down visibly, then carves exactly the blast mask', () => {
    const sim = new SimController(FLAT_LEVEL, 7);
    sim.step();
    const bomber = awaitLanded(sim);
    sim.assignJob(bomber.id, 'demolition');
    expect(bomber.state).toBe('countdown');

    // After the fuse: dead, and the mask is carved.
    for (let i = 0; i < DEMOLITION_FUSE_TICKS; i++) sim.step();
    expect(bomber.state).toBe('dead');

    const cx = Math.floor(bomber.x / CELL_SIZE_PX);
    const cy = Math.floor(bomber.y / CELL_SIZE_PX) - 1;
    for (const { dx, dy } of BLAST_MASK) {
      const cell = cellAt(sim.state.terrain, cx + dx, cy + dy);
      if (cell === undefined) continue; // mask extends past the map edge
      expect(cell).toBe(CELL_EMPTY);
    }
  });

  it('blast mask is a defined circle of radius BLAST_RADIUS_CELLS', () => {
    expect(BLAST_MASK.length).toBeGreaterThan(0);
    for (const { dx, dy } of BLAST_MASK) {
      expect(Math.sqrt(dx * dx + dy * dy)).toBeLessThanOrEqual(BLAST_RADIUS_CELLS + 1e-9);
    }
    // Corner cells of the bounding square are outside a circle.
    const corner = BLAST_MASK.find(
      (m) => m.dx === BLAST_RADIUS_CELLS && m.dy === BLAST_RADIUS_CELLS,
    );
    expect(corner).toBeUndefined();
  });

  it('blast carves nothing outside the mask', () => {
    const sim = new SimController(FLAT_LEVEL, 7);
    sim.step();
    const bomber = awaitLanded(sim);
    sim.assignJob(bomber.id, 'demolition');
    for (let i = 0; i < DEMOLITION_FUSE_TICKS + 5; i++) sim.step();

    const cx = Math.floor(bomber.x / CELL_SIZE_PX);
    const cy = Math.floor(bomber.y / CELL_SIZE_PX) - 1;
    for (let y = 0; y < 6; y++) {
      for (let x = 0; x < sim.state.terrain.width; x++) {
        const inMask = BLAST_MASK.some((m) => m.dx === x - cx && m.dy === y - cy);
        if (!inMask) {
          // Sky rows outside the mask are untouched empty air.
          expect(cellAt(sim.state.terrain, x, y)).toBe(CELL_EMPTY);
        }
      }
    }
  });
});

describe('death and rescue rules', () => {
  it('a long fall without floater kills', () => {
    const state = createSimState(PIT_LEVEL, 7);
    state.creatures.push({
      id: 1,
      x: 100,
      y: 40,
      dir: 1,
      state: 'falling',
      vy: 0,
      fallStartY: 40,
      job: null,
      climber: false,
      floater: false,
      jobTicks: 0,
      buildSteps: 0,
    });
    state.stats.spawned = 1;
    // The pit floor is ~56px below the ledge: past MAX_SAFE_FALL_PX.
    for (let i = 0; i < 300; i++) tickSim(state, PIT_LEVEL);
    expect(state.creatures[0]!.state).toBe('dead');
  });

  it('hazard contact kills', () => {
    const hazardRows = [...FLAT_LEVEL.rows];
    hazardRows[5] = '                    ^^                  ';
    const state = createSimState({ ...FLAT_LEVEL, rows: hazardRows }, 7);
    state.creatures.push({
      id: 1,
      x: 140,
      y: 47.99,
      dir: 1,
      state: 'walking',
      vy: 0,
      fallStartY: 47.99,
      job: null,
      climber: false,
      floater: false,
      jobTicks: 0,
      buildSteps: 0,
    });
    state.stats.spawned = 1;
    for (let i = 0; i < 120; i++) tickSim(state, { ...FLAT_LEVEL, rows: hazardRows });
    expect(state.creatures[0]!.state).toBe('dead');
  });

  it('a creature that leaves the map is lost', () => {
    // Exit moved out of the walk path so the creature reaches the map edge.
    const noExit: LevelDef = { ...PIT_LEVEL, exit: { x: 0, y: 0, w: 1, h: 1 } };
    const state = createSimState(noExit, 7);
    state.creatures.push({
      id: 1,
      x: 300,
      y: 47.99,
      dir: 1,
      state: 'walking',
      vy: 0,
      fallStartY: 47.99,
      job: null,
      climber: false,
      floater: false,
      jobTicks: 0,
      buildSteps: 0,
    });
    state.stats.spawned = 1;
    for (let i = 0; i < 120; i++) tickSim(state, noExit);
    expect(state.creatures[0]!.state).toBe('dead');
    expect(state.stats.lost).toBe(1);
  });

  it('a creature that walks into the exit is rescued and counts toward quota', () => {
    const state = createSimState(FLAT_LEVEL, 7);
    state.creatures.push({
      id: 1,
      x: 310,
      y: 47.99,
      dir: 1,
      state: 'walking',
      vy: 0,
      fallStartY: 47.99,
      job: null,
      climber: false,
      floater: false,
      jobTicks: 0,
      buildSteps: 0,
    });
    state.stats.spawned = 1;
    for (let i = 0; i < 10; i++) tickSim(state, FLAT_LEVEL);
    expect(state.creatures[0]!.state).toBe('rescued');
    expect(state.stats.rescued).toBe(1);
  });
});

describe('S2: jobs through the command interface only', () => {
  it('assigning a permanent job is a rewind point and rewinds cleanly', () => {
    const sim = new SimController(PIT_LEVEL, 7);
    sim.step();
    const scout = awaitLanded(sim);
    sim.assignJob(scout.id, 'floater');
    const afterAssignTick = sim.state.tick;

    for (let i = 0; i < 100; i++) sim.step();
    expect(sim.rewindTo(afterAssignTick)).not.toBeNull();
    const restored = sim.state.creatures.find((c) => c.id === scout.id);
    expect(restored).toBeDefined();
    expect(restored!.floater).toBe(true);
  });

  it('job inventory is consumed per assignment and exhausts', () => {
    const sim = new SimController(FLAT_LEVEL, 7);
    sim.step();
    const creature = awaitLanded(sim);
    expect(sim.assignJob(creature.id, 'demolition')).toBe(true);
    expect(sim.state.inventory.demolition).toBe(1); // 2 - 1
    // Reassigning the same creature consumes the last one.
    expect(sim.assignJob(creature.id, 'demolition')).toBe(true);
    expect(sim.state.inventory.demolition).toBe(0);
    // Inventory empty: further assignment is refused.
    expect(sim.assignJob(creature.id, 'demolition')).toBe(false);
  });
});
