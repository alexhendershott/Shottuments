import { cellAt, isLethal, isSupporting, terrainFromRows, type TerrainData } from './terrain';
import { emptyInventory, type Creature, type LevelDef, type SimState } from './types';

/** Fixed simulation timestep in Hz. */
export const TICK_HZ = 60;
export const TICK_MS = 1000 / TICK_HZ;

/** Size of a terrain cell in px. */
export const CELL_SIZE_PX = 8;
/** Pixels a walker covers per tick. */
export const WALK_SPEED = 0.5;
/** Gravity in px/tick². */
export const GRAVITY = 0.25;
/** Falls longer than this many pixels are lethal without floater. */
export const MAX_SAFE_FALL_PX = 40;

/** Creature hitbox half-width in px. */
const HALF_W = 3;
/** Creature height in px (foot at y, head at y - HEIGHT). */
const HEIGHT = 8;

function cellAtPx(terrain: TerrainData, x: number, y: number) {
  return cellAt(terrain, Math.floor(x / CELL_SIZE_PX), Math.floor(y / CELL_SIZE_PX));
}

function isSolidAtPx(terrain: TerrainData, x: number, y: number): boolean {
  return isSupporting(cellAtPx(terrain, x, y));
}

function isLethalAtPx(terrain: TerrainData, x: number, y: number): boolean {
  return isLethal(cellAtPx(terrain, x, y));
}

/** True when any cell overlapping the creature's body is lethal. */
function bodyTouchesLethal(terrain: TerrainData, c: Creature): boolean {
  for (let dy = 0; dy <= HEIGHT; dy += 4) {
    if (isLethalAtPx(terrain, c.x, c.y - dy)) return true;
  }
  return false;
}

export function createSimState(level: LevelDef, seed: number): SimState {
  const inventory = emptyInventory();
  for (const job of Object.keys(level.inventory) as Array<keyof typeof inventory>) {
    inventory[job] = level.inventory[job] ?? 0;
  }
  return {
    tick: 0,
    terrain: terrainFromRows(level.rows),
    creatures: [],
    spawnRemaining: level.hatch.count,
    nextSpawnTick: 0,
    nextCreatureId: 1,
    waterLevel: 0,
    levelTimerTicks: level.timeLimitTicks,
    inventory,
    // PR1 movement is fully deterministic; the seeded stream is reserved for
    // job behaviors landing in the next PR. The state is snapshotted either way.
    rngState: seed >>> 0,
    stats: { spawned: 0, rescued: 0, lost: 0 },
  };
}

function terrainHeightPx(terrain: TerrainData): number {
  return terrain.height * CELL_SIZE_PX;
}

/** Advance the simulation exactly one tick. Mutates `state` in place. */
export function tickSim(state: SimState, level: LevelDef): void {
  state.tick++;

  // --- Spawner ---
  if (state.spawnRemaining > 0 && state.tick >= state.nextSpawnTick) {
    state.creatures.push({
      id: state.nextCreatureId++,
      x: level.hatch.x,
      y: level.hatch.y,
      dir: 1,
      state: 'falling',
      vy: 0,
      fallStartY: level.hatch.y,
      job: null,
      climber: false,
      floater: false,
    });
    state.spawnRemaining--;
    state.stats.spawned++;
    state.nextSpawnTick = state.tick + level.hatch.intervalTicks;
  }

  // --- Creatures ---
  for (const c of state.creatures) {
    if (c.state === 'rescued' || c.state === 'dead') continue;

    // Water: a creature whose feet are below the water line drowns.
    const waterY = terrainHeightPx(state.terrain) - state.waterLevel;
    if (state.waterLevel > 0 && c.y >= waterY) {
      kill(state, c);
      continue;
    }

    if (bodyTouchesLethal(state.terrain, c)) {
      kill(state, c);
      continue;
    }

    // Exit: foot position inside the exit zone rescues.
    const exit = level.exit;
    if (c.x >= exit.x && c.x < exit.x + exit.w && c.y >= exit.y && c.y < exit.y + exit.h) {
      c.state = 'rescued';
      state.stats.rescued++;
      continue;
    }

    if (c.state === 'falling') {
      tickFalling(state, c);
    } else {
      tickWalking(state, c);
    }
  }

  // --- Water ---
  if (level.waterRiseDelayTicks > 0 && state.tick > level.waterRiseDelayTicks) {
    if ((state.tick - level.waterRiseDelayTicks) % level.waterRiseIntervalTicks === 0) {
      state.waterLevel += 1;
    }
  }

  // --- Level timer ---
  if (state.levelTimerTicks > 0) state.levelTimerTicks--;
}

function kill(state: SimState, c: Creature): void {
  c.state = 'dead';
  state.stats.lost++;
}

function tickFalling(state: SimState, c: Creature): void {
  c.vy += GRAVITY;
  const steps = Math.max(1, Math.ceil(c.vy));
  const stepSize = c.vy / steps;
  for (let i = 0; i < steps; i++) {
    const ny = c.y + stepSize;
    if (isSolidAtPx(state.terrain, c.x, ny)) {
      // Landed.
      c.y = Math.floor(ny / CELL_SIZE_PX) * CELL_SIZE_PX - 0.01;
      land(state, c);
      return;
    }
    c.y = ny;
    if (c.y > terrainHeightPx(state.terrain)) {
      // Fell out of the map.
      kill(state, c);
      return;
    }
  }
}

function land(state: SimState, c: Creature): void {
  const fallDistance = c.y - c.fallStartY;
  if (fallDistance > MAX_SAFE_FALL_PX && !c.floater) {
    kill(state, c);
    return;
  }
  c.state = 'walking';
  c.vy = 0;
  c.fallStartY = c.y;
}

function tickWalking(state: SimState, c: Creature): void {
  const nx = c.x + c.dir * WALK_SPEED;

  // Off the side of the map is lost.
  if (nx < 0 || nx > state.terrain.width * CELL_SIZE_PX) {
    kill(state, c);
    return;
  }

  // Wall ahead at body height: turn around.
  if (isSolidAtPx(state.terrain, nx + c.dir * HALF_W, c.y - 1)) {
    c.dir = (c.dir * -1) as -1 | 1;
    return;
  }
  c.x = nx;

  // Ground: follow the surface down small steps, fall off larger ones.
  const groundY = findGroundY(state.terrain, c.x, c.y - 1);
  if (groundY === undefined) {
    c.state = 'falling';
    c.vy = 0;
    c.fallStartY = c.y;
  } else if (groundY - c.y <= CELL_SIZE_PX) {
    c.y = groundY;
  } else {
    c.state = 'falling';
    c.vy = 0;
    c.fallStartY = c.y;
  }
}

/** Scan downward from yFrom for the first supporting surface; undefined if none. */
function findGroundY(terrain: TerrainData, x: number, yFrom: number): number | undefined {
  const maxY = terrain.height * CELL_SIZE_PX;
  for (let y = Math.max(0, Math.floor(yFrom)); y < maxY; y++) {
    if (isSolidAtPx(terrain, x, y)) return y;
  }
  return undefined;
}
