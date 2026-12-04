import { cloneTerrain, type TerrainData } from './terrain';
import type { Creature, ExtraSpawnState, SimState } from './types';

/**
 * A deep-copied, self-contained copy of the complete sim state. Every field is
 * a value or a fresh array — restoring it must never alias live sim state.
 */
export interface SimSnapshot {
  tick: number;
  terrain: TerrainData;
  creatures: Creature[];
  spawnRemaining: number;
  nextSpawnTick: number;
  extraSpawns: ExtraSpawnState[];
  nextCreatureId: number;
  waterLevel: number;
  levelTimerTicks: number;
  inventory: SimState['inventory'];
  rngState: number;
  stats: SimState['stats'];
}

export function takeSnapshot(state: SimState): SimSnapshot {
  return {
    tick: state.tick,
    terrain: cloneTerrain(state.terrain),
    creatures: state.creatures.map((c) => ({ ...c })),
    spawnRemaining: state.spawnRemaining,
    nextSpawnTick: state.nextSpawnTick,
    extraSpawns: state.extraSpawns.map((s) => ({ ...s })),
    nextCreatureId: state.nextCreatureId,
    waterLevel: state.waterLevel,
    levelTimerTicks: state.levelTimerTicks,
    inventory: { ...state.inventory },
    rngState: state.rngState,
    stats: { ...state.stats },
  };
}

export function restoreSnapshot(state: SimState, snap: SimSnapshot): void {
  state.tick = snap.tick;
  state.terrain = cloneTerrain(snap.terrain);
  state.creatures = snap.creatures.map((c) => ({ ...c }));
  state.spawnRemaining = snap.spawnRemaining;
  state.nextSpawnTick = snap.nextSpawnTick;
  state.extraSpawns = snap.extraSpawns.map((s) => ({ ...s }));
  state.nextCreatureId = snap.nextCreatureId;
  state.waterLevel = snap.waterLevel;
  state.levelTimerTicks = snap.levelTimerTicks;
  state.inventory = { ...snap.inventory };
  state.rngState = snap.rngState;
  state.stats = { ...snap.stats };
}

/**
 * Bounded ring of snapshots. Every snapshot is a full deep copy — delta
 * compression is a later optimization if the memory bound fails (see spec).
 */
export class SnapshotRing {
  private readonly buffer: Array<SimSnapshot | undefined>;
  private head = 0;
  private size = 0;

  constructor(public readonly capacity: number) {
    if (capacity < 1) throw new Error('SnapshotRing capacity must be >= 1');
    this.buffer = new Array<SimSnapshot | undefined>(capacity);
  }

  push(snap: SimSnapshot): void {
    this.buffer[this.head] = snap;
    this.head = (this.head + 1) % this.capacity;
    this.size = Math.min(this.size + 1, this.capacity);
  }

  /** Snapshot with the largest tick at or before `tick`, or undefined. */
  findAtOrBefore(tick: number): SimSnapshot | undefined {
    let best: SimSnapshot | undefined;
    for (const snap of this.buffer) {
      if (snap && snap.tick <= tick && (best === undefined || snap.tick > best.tick)) {
        best = snap;
      }
    }
    return best;
  }

  get length(): number {
    return this.size;
  }

  clear(): void {
    this.buffer.fill(undefined);
    this.head = 0;
    this.size = 0;
  }

  /**
   * Discard every snapshot strictly after `tick` (the abandoned future).
   * Rewind semantics for this game: the discarded timeline is NOT retained
   * for re-simulation — after rewinding, advancing writes a fresh timeline
   * over the ring. Without this, stale post-rewind snapshots would resurface
   * and pollute later rewind targets.
   */
  truncateAfter(tick: number): void {
    for (let i = 0; i < this.buffer.length; i++) {
      const snap = this.buffer[i];
      if (snap && snap.tick > tick) this.buffer[i] = undefined;
    }
    this.size = this.buffer.filter((snap) => snap !== undefined).length;
    // Compaction is unnecessary: findAtOrBefore scans the whole buffer, and
    // pushes keep advancing `head` cyclically.
  }

  /** Ticks of all retained snapshots, ascending. Used by the rewind scrub bar. */
  ticks(): number[] {
    const ticks: number[] = [];
    for (const snap of this.buffer) if (snap) ticks.push(snap.tick);
    return ticks.sort((a, b) => a - b);
  }
}
