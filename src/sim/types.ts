import type { TerrainData } from './terrain';

/**
 * Job ids are part of the snapshot format. PR1 ships the ids and inventory
 * accounting only; job behaviors land in the jobs & terrain PR.
 */
export const JOB_IDS = [
  'blocker',
  'builder',
  'basher',
  'miner',
  'digger',
  'climber',
  'floater',
  'demolition',
] as const;

export type JobId = (typeof JOB_IDS)[number];

export type Inventory = Record<JobId, number>;

export function emptyInventory(): Inventory {
  return {
    blocker: 0,
    builder: 0,
    basher: 0,
    miner: 0,
    digger: 0,
    climber: 0,
    floater: 0,
    demolition: 0,
  };
}

/**
 * Active job states. A creature enters one when a job is assigned and leaves
 * it when the job finishes (terrain ran out, ceiling interrupt, blast, ...),
 * returning to the walking/falling crowd.
 */
export type CreatureState =
  | 'walking'
  | 'falling'
  | 'climbing'
  | 'blocking'
  | 'building'
  | 'bashing'
  | 'mining'
  | 'digging'
  | 'countdown'
  | 'rescued'
  | 'dead';

export interface Creature {
  id: number;
  /** Position in pixels; the foot center of the creature. */
  x: number;
  y: number;
  /** -1 = left, 1 = right. */
  dir: -1 | 1;
  state: CreatureState;
  /** Vertical velocity in px/tick while falling. */
  vy: number;
  /** Y where the current fall began; fall distance decides survival. */
  fallStartY: number;
  /** Job assigned this life. Permanent jobs (climber/floater) persist. */
  job: JobId | null;
  climber: boolean;
  floater: boolean;
  /**
   * Ticks spent in the current job state. Counts up for build/dig/bash/mine
   * strokes; counts down as the demolition fuse.
   */
  jobTicks: number;
  /** Bricks placed by the current builder stint. */
  buildSteps: number;
}

export interface Hatch {
  x: number;
  y: number;
  /** Ticks between spawns. */
  intervalTicks: number;
  /** Total creatures the hatch releases. */
  count: number;
}

export interface ExitZone {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LevelDef {
  name: string;
  /** Level-authoring rows: ' '=empty, '#'=solid, '%'=soft, '^'=hazard. */
  rows: string[];
  hatch: Hatch;
  /**
   * Additional release points (Two Way Traffic). They spawn after the
   * primary hatch each tick, in array order.
   */
  extraHatches?: Hatch[];
  exit: ExitZone;
  quota: number;
  /** Ticks before the water starts rising; 0 = no water this level. */
  waterRiseDelayTicks: number;
  /** Ticks between water rises once started. */
  waterRiseIntervalTicks: number;
  inventory: Partial<Inventory>;
  /** Sim ticks before the level times out. */
  timeLimitTicks: number;
}

export interface SimStats {
  spawned: number;
  rescued: number;
  lost: number;
}

/** Snapshot-friendly spawn bookkeeping for one extra hatch. */
export interface ExtraSpawnState {
  remaining: number;
  nextTick: number;
}

/**
 * The complete simulation state. Everything here is plain serializable data —
 * no engine objects, no closures, no references into Phaser. This is the
 * contract the snapshot engine relies on.
 */
export interface SimState {
  tick: number;
  terrain: TerrainData;
  creatures: Creature[];
  /** Creatures the hatch still owes. */
  spawnRemaining: number;
  /** Tick of the next scheduled spawn. */
  nextSpawnTick: number;
  /** Spawn bookkeeping for level.extraHatches, parallel to that array. */
  extraSpawns: ExtraSpawnState[];
  nextCreatureId: number;
  /** Water height in px measured from the bottom of the map. */
  waterLevel: number;
  levelTimerTicks: number;
  inventory: Inventory;
  rngState: number;
  stats: SimStats;
}
