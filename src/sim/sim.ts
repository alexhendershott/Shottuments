import {
  cellAt,
  isDiggable,
  isLethal,
  isSupporting,
  setCell,
  terrainFromRows,
  CELL_SOLID,
  CELL_EMPTY,
  type TerrainData,
} from './terrain';
import {
  BASH_APPROACH_CELLS,
  BASH_DEPTH_CELLS,
  BASH_INTERVAL_TICKS,
  BUILD_BRICK_D_CELLS,
  BUILD_BRICK_H_CELLS,
  BUILD_INTERVAL_TICKS,
  BUILD_MAX_STEPS,
  DEMOLITION_FUSE_TICKS,
  DIG_DEPTH_CELLS,
  DIG_INTERVAL_TICKS,
  MINE_DEPTH_CELLS,
  MINE_INTERVAL_TICKS,
  detonate,
} from './jobs';
import { emptyInventory, type Creature, type JobId, type LevelDef, type SimState } from './types';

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
/** Descent speed cap for a floater (px/tick) — slow enough to survive any fall. */
export const FLOATER_MAX_VY = 1;
/** Pixels a climber ascends per tick while on a wall. */
export const CLIMB_SPEED = 0.5;

/** Creature hitbox half-width in px. */
const HALF_W = 3;
/** Distance a walker keeps from a blocker before turning, in px. */
const BLOCKER_CLEARANCE_PX = 4;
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
    extraSpawns: (level.extraHatches ?? []).map((h) => ({
      remaining: h.count,
      nextTick: 0,
    })),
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
      jobTicks: 0,
      buildSteps: 0,
    });
    state.spawnRemaining--;
    state.stats.spawned++;
    state.nextSpawnTick = state.tick + level.hatch.intervalTicks;
  }

  // --- Extra hatch spawners (multi-hatch levels) ---
  if (level.extraHatches) {
    for (let i = 0; i < level.extraHatches.length; i++) {
      const hatch = level.extraHatches[i]!;
      const spawnState = state.extraSpawns[i]!;
      if (spawnState.remaining > 0 && state.tick >= spawnState.nextTick) {
        state.creatures.push({
          id: state.nextCreatureId++,
          x: hatch.x,
          y: hatch.y,
          dir: 1,
          state: 'falling',
          vy: 0,
          fallStartY: hatch.y,
          job: null,
          climber: false,
          floater: false,
          jobTicks: 0,
          buildSteps: 0,
        });
        spawnState.remaining--;
        state.stats.spawned++;
        spawnState.nextTick = state.tick + hatch.intervalTicks;
      }
    }
  }

  // --- Creatures ---
  for (let i = 0; i < state.creatures.length; i++) {
    const c = state.creatures[i]!;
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
    } else if (c.state === 'climbing') {
      tickClimbing(state, c);
    } else if (isJobState(c.state)) {
      tickJob(state, c);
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

// ------------------------------------------------------------------
// Jobs
//
// Each job is a small state machine over the creature's `state` and
// `jobTicks`. Terrain edits go through the bitmap first; the renderer
// mirrors the changed cells.
// ------------------------------------------------------------------

const JOB_STATES: ReadonlySet<Creature['state']> = new Set([
  'blocking',
  'building',
  'bashing',
  'mining',
  'digging',
  'countdown',
]);

export function isJobState(s: Creature['state']): boolean {
  return JOB_STATES.has(s);
}

function cellOf(px: number): number {
  return Math.floor(px / CELL_SIZE_PX);
}

/**
 * Carve only soft (diggable) cells in a rectangle to EMPTY — basher, miner,
 * and digger never cut solid rock. Returns the changed coordinates for the
 * renderer's dirty region.
 */
function carveSoftRect(
  terrain: TerrainData,
  x0: number,
  y0: number,
  w: number,
  h: number,
): Array<{ x: number; y: number }> {
  const changed: Array<{ x: number; y: number }> = [];
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (!isDiggable(cellAt(terrain, x, y))) continue;
      setCell(terrain, x, y, CELL_EMPTY);
      changed.push({ x, y });
    }
  }
  return changed;
}

/**
 * Advance one tick of the creature's active job. Called instead of the
 * walking/falling movement while the job state holds.
 */
function tickJob(state: SimState, c: Creature): void {
  switch (c.state) {
    case 'blocking':
      tickBlocking(state, c);
      break;
    case 'building':
      tickBuilding(state, c);
      break;
    case 'bashing':
      tickBashing(state, c);
      break;
    case 'mining':
      tickMining(state, c);
      break;
    case 'digging':
      tickDigging(state, c);
      break;
    case 'countdown':
      tickCountdown(state, c);
      break;
  }
}

/**
 * Blocker: stands in place; walkers reaching it turn around. Freed when the
 * ground under it disappears (it falls and rejoins the crowd) — handled by
 * the ground check below, not by the blocker itself.
 */
function tickBlocking(state: SimState, c: Creature): void {
  c.jobTicks++;
  // Ground gone: the blocker becomes a faller again.
  if (!isSolidAtPx(state.terrain, c.x, c.y + 1)) {
    c.state = 'falling';
    c.vy = 0;
    c.fallStartY = c.y;
    c.job = null;
  }
}

/**
 * Builder: places one brick every BUILD_INTERVAL_TICKS, stepping up as it
 * goes. A ceiling at head height interrupts the build (creature turns back).
 * After BUILD_MAX_STEPS bricks the creature turns back to walking.
 */
function tickBuilding(state: SimState, c: Creature): void {
  c.jobTicks++;
  if (c.jobTicks % BUILD_INTERVAL_TICKS !== 0) return;

  const cx = cellOf(c.x);
  const footCellY = cellOf(c.y);
  // Brick sits ahead of the creature at its foot row: standing on a surface
  // row B puts the foot cell at B-1, so the next brick lands one row higher
  // than the previous brick's top — a 1-cell rise walkers can follow.
  const brickY = footCellY;
  const brickX = c.dir === 1 ? cx + 1 : cx - BUILD_BRICK_D_CELLS;

  // Ceiling interrupt: after stepping onto this brick the creature's body
  // (and head) would occupy the rows above it — if solid terrain is there,
  // the build cannot continue and the creature turns back.
  const aheadCol = cx + c.dir;
  const bodyAfterStep = cellAt(state.terrain, aheadCol, brickY - 1);
  const headAfterStep = cellAt(state.terrain, aheadCol, brickY - 2);
  if (isSupporting(bodyAfterStep) || isSupporting(headAfterStep)) {
    c.state = 'walking';
    c.job = null;
    c.jobTicks = 0;
    c.buildSteps = 0;
    c.dir = (c.dir * -1) as -1 | 1;
    return;
  }

  // Fill the brick cells with solid terrain.
  for (let y = brickY; y < brickY + BUILD_BRICK_H_CELLS; y++) {
    for (let x = brickX; x < brickX + BUILD_BRICK_D_CELLS; x++) {
      setCell(state.terrain, x, y, CELL_SOLID);
    }
  }

  c.buildSteps++;
  // Step up onto the brick just placed.
  c.y = brickY * CELL_SIZE_PX - 0.01;
  c.x += c.dir * BUILD_BRICK_D_CELLS * CELL_SIZE_PX * 0.5;

  if (c.buildSteps >= BUILD_MAX_STEPS) {
    c.state = 'walking';
    c.job = null;
    c.jobTicks = 0;
    c.buildSteps = 0;
  }
}

/**
 * Basher: tunnels horizontally through soft terrain, one stroke every
 * BASH_INTERVAL_TICKS. Between strokes it walks toward soft terrain it can
 * see (BASH_APPROACH_CELLS ahead); if none is in sight it gives up and
 * rejoins the crowd. The floor row stays intact so it can walk through its
 * own tunnel.
 */
function tickBashing(state: SimState, c: Creature): void {
  c.jobTicks++;
  const cx = cellOf(c.x);
  // Tunnel spans the head and body rows; the floor row below stays intact.
  const cy = cellOf(c.y - 1);

  if (c.jobTicks % BASH_INTERVAL_TICKS === 0) {
    const aheadX = c.dir === 1 ? cx + 1 : cx - BASH_DEPTH_CELLS;
    const changed = carveSoftRect(state.terrain, aheadX, cy - 1, BASH_DEPTH_CELLS, 2);
    if (changed.length > 0) {
      c.x += c.dir * BASH_DEPTH_CELLS * CELL_SIZE_PX;
      return;
    }
  }

  // Nothing carved this stroke: close on soft terrain in sight, but never
  // walk into solid rock — the stroke opens the tunnel.
  if (softAhead(state.terrain, cx, cy, c.dir, BASH_APPROACH_CELLS)) {
    const wallAhead = isSolidAtPx(state.terrain, c.x + c.dir * (HALF_W + 1), c.y - 1);
    if (!wallAhead) {
      const nx = c.x + c.dir * WALK_SPEED;
      if (nx >= 0 && nx <= state.terrain.width * CELL_SIZE_PX) {
        c.x = nx;
        const groundY = findGroundY(state.terrain, c.x, c.y - 1);
        if (groundY !== undefined && groundY - c.y <= CELL_SIZE_PX) c.y = groundY;
      }
    }
    return;
  }

  // Nothing soft in sight: give up and rejoin the crowd.
  c.state = 'walking';
  c.job = null;
  c.jobTicks = 0;
}

/** True when diggable terrain lies within `cells` cells ahead at body rows. */
function softAhead(
  terrain: TerrainData,
  cx: number,
  cy: number,
  dir: -1 | 1,
  cells: number,
): boolean {
  for (let i = 1; i <= cells; i++) {
    for (const row of [cy - 1, cy]) {
      if (isDiggable(cellAt(terrain, cx + dir * i, row))) return true;
    }
  }
  return false;
}

/**
 * Miner: cuts diagonally downward, one stroke every MINE_INTERVAL_TICKS,
 * advancing MINE_DEPTH_CELLS cells and descending MINE_RISE_CELLS cells per
 * stroke. Carves the body row ahead plus the descent below it, then lets
 * gravity settle the creature into the cut.
 */
function tickMining(state: SimState, c: Creature): void {
  c.jobTicks++;
  if (c.jobTicks % MINE_INTERVAL_TICKS !== 0) return;

  const cx = cellOf(c.x);
  const cy = cellOf(c.y - 1); // body row
  const aheadX = c.dir === 1 ? cx + 1 : cx - MINE_DEPTH_CELLS;

  // Carve the body row ahead and the row below it (the diagonal descent).
  const changed =
    carveSoftRect(state.terrain, aheadX, cy, MINE_DEPTH_CELLS, 1).length +
    carveSoftRect(state.terrain, aheadX, cy + 1, MINE_DEPTH_CELLS, 1).length;
  if (changed === 0) {
    c.state = 'walking';
    c.job = null;
    c.jobTicks = 0;
    return;
  }
  c.x += c.dir * MINE_DEPTH_CELLS * CELL_SIZE_PX;
  // Drop into the carved descent; gravity settles the exact landing and
  // land() resumes the mine — the job persists until no soft terrain is
  // left ahead.
  c.state = 'falling';
  c.vy = 0;
  c.fallStartY = c.y;
}

/**
 * Digger: cuts straight down through soft terrain, one stroke every
 * DIG_INTERVAL_TICKS. Stops when the ground below is not diggable.
 */
function tickDigging(state: SimState, c: Creature): void {
  c.jobTicks++;
  if (c.jobTicks % DIG_INTERVAL_TICKS !== 0) return;

  const cx = cellOf(c.x);
  const cy = cellOf(c.y);
  const below = cellAt(state.terrain, cx, cy + 1);
  if (!isDiggable(below)) {
    c.state = 'walking';
    c.job = null;
    c.jobTicks = 0;
    return;
  }

  carveSoftRect(state.terrain, cx, cy + 1, 1, DIG_DEPTH_CELLS);
  c.y += DIG_DEPTH_CELLS * CELL_SIZE_PX;
}

/**
 * Demolition: a visible countdown, then a blast carving BLAST_MASK around
 * the creature's cell. The blast also kills the creature.
 */
function tickCountdown(state: SimState, c: Creature): void {
  c.jobTicks++;
  if (c.jobTicks < DEMOLITION_FUSE_TICKS) return;

  const cx = cellOf(c.x);
  const cy = cellOf(c.y - 1);
  detonate(state.terrain, cx, cy);
  kill(state, c);
}

/** Job id → the creature state its state machine runs in. */
const JOB_TO_STATE: Record<JobId, Creature['state']> = {
  blocker: 'blocking',
  builder: 'building',
  basher: 'bashing',
  miner: 'mining',
  digger: 'digging',
  climber: 'walking',
  floater: 'walking',
  demolition: 'countdown',
};

/**
 * Apply a job assignment the controller accepted. Permanent abilities take
 * effect immediately; timed jobs enter their state machine on the next tick
 * — unless the creature is mid-air, in which case the job arms on landing
 * (nothing can build or dig while falling).
 */
export function applyJobAssignment(state: SimState, c: Creature, job: JobId): void {
  c.job = job;
  c.jobTicks = 0;
  c.buildSteps = 0;
  switch (job) {
    case 'climber':
      c.climber = true;
      return;
    case 'floater':
      c.floater = true;
      return;
    default:
      // Timed jobs arm on the next footfall if the creature is falling.
      if (c.state === 'falling') return; // armed by land()
      c.state = JOB_TO_STATE[job]!;
      return;
  }
}

function tickFalling(state: SimState, c: Creature): void {
  c.vy += GRAVITY;
  // Floater: umbrella caps descent speed — a slow, survivable drift down.
  if (c.floater) c.vy = Math.min(c.vy, FLOATER_MAX_VY);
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
  // A job assigned mid-air arms on landing.
  if (c.job) {
    c.state = JOB_TO_STATE[c.job]!;
    c.jobTicks = 0;
  }
}

/**
 * Climber: ascend the wall face until the top is level with the creature,
 * then step onto it and walk on. Falls resume if the wall disappears.
 */
function tickClimbing(state: SimState, c: Creature): void {
  const wallX = c.x + c.dir * (HALF_W + 1);
  // Wall gone (dug away): fall.
  if (!isSolidAtPx(state.terrain, wallX, c.y - 1)) {
    c.state = 'falling';
    c.vy = 0;
    c.fallStartY = c.y;
    return;
  }
  // Top of the wall: the cell above the current head position is clear and
  // the wall no longer blocks at the new head height — step onto it.
  const ny = c.y - CLIMB_SPEED;
  if (!isSolidAtPx(state.terrain, wallX, ny - 1)) {
    c.y = ny;
    c.state = 'walking';
    return;
  }
  c.y = ny;
  if (c.y < 0) {
    // Climbed off the top of the map.
    kill(state, c);
  }
}

/** True when a blocker stands just ahead of the walker at ground level. */
function blockerAhead(state: SimState, c: Creature): boolean {
  const probeX = c.x + c.dir * (HALF_W + BLOCKER_CLEARANCE_PX);
  for (const other of state.creatures) {
    if (other === c || other.state !== 'blocking') continue;
    if (
      Math.abs(other.x - probeX) <= BLOCKER_CLEARANCE_PX &&
      Math.abs(other.y - c.y) < CELL_SIZE_PX * 2
    ) {
      return true;
    }
  }
  return false;
}

function tickWalking(state: SimState, c: Creature): void {
  const nx = c.x + c.dir * WALK_SPEED;

  // Off the side of the map is lost.
  if (nx < 0 || nx > state.terrain.width * CELL_SIZE_PX) {
    kill(state, c);
    return;
  }

  // A blocker ahead turns the walker around (the blocker's whole purpose).
  if (blockerAhead(state, c)) {
    c.dir = (c.dir * -1) as -1 | 1;
    return;
  }

  // Wall ahead at body height: step up one cell (stairs), climb (climber),
  // or turn around.
  if (isSolidAtPx(state.terrain, nx + c.dir * HALF_W, c.y - 1)) {
    const raisedY = c.y - CELL_SIZE_PX;
    if (!isSolidAtPx(state.terrain, nx + c.dir * HALF_W, raisedY - 1)) {
      const stepY = findGroundY(state.terrain, nx + c.dir * HALF_W, raisedY - 1);
      if (stepY !== undefined && c.y - stepY <= CELL_SIZE_PX) {
        c.x = nx;
        c.y = stepY;
        return;
      }
    }
    if (c.climber) {
      c.state = 'climbing';
      return;
    }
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
