import { restoreSnapshot, takeSnapshot, SnapshotRing } from './snapshots';
import { createSimState, tickSim } from './sim';
import type { JobId, LevelDef, SimState } from './types';

/**
 * The single mutation path for the simulation. Input, HUD, tests, and the
 * scripted auto-player all go through here — nothing else may touch SimState.
 */
export interface SimCommands {
  /** Assign a job to a creature (legal while paused; takes effect next tick). */
  assignJob(creatureId: number, job: JobId): boolean;
  pause(): void;
  resume(): void;
  isPaused(): boolean;
  /** Advance exactly one tick (implies resume-then-pause semantics for tests). */
  step(): void;
  /** Sim ticks advanced per frame when unpaused. */
  setSpeed(multiplier: number): void;
  getSpeed(): number;
  /** Restore the newest snapshot at or before `tick`; returns the tick or null. */
  rewindTo(tick: number): number | null;
  restart(): void;
  /** Run `ticks` sim ticks now (respecting pause). */
  advance(ticks: number): void;
  readonly state: SimState;
}

export interface SimControllerOptions {
  /** Ticks between automatic ring snapshots. */
  snapshotIntervalTicks?: number;
  /** Ring depth in snapshots (bounded memory; tested in CI). */
  ringCapacity?: number;
}

export const DEFAULT_SNAPSHOT_INTERVAL = 60;
export const DEFAULT_RING_CAPACITY = 300;

export class SimController implements SimCommands {
  private level: LevelDef;
  private simState: SimState;
  private paused = false;
  private speed = 1;
  private readonly ring: SnapshotRing;
  private readonly snapshotInterval: number;

  constructor(level: LevelDef, seed: number, options: SimControllerOptions = {}) {
    this.level = level;
    this.simState = createSimState(level, seed);
    this.snapshotInterval = options.snapshotIntervalTicks ?? DEFAULT_SNAPSHOT_INTERVAL;
    this.ring = new SnapshotRing(options.ringCapacity ?? DEFAULT_RING_CAPACITY);
    this.ring.push(takeSnapshot(this.simState));
  }

  get state(): SimState {
    return this.simState;
  }

  get ringLength(): number {
    return this.ring.length;
  }

  assignJob(creatureId: number, job: JobId): boolean {
    // Job behaviors land in the jobs & terrain PR; PR1 records the command and
    // reserves inventory so the command path is exercised end to end.
    const c = this.simState.creatures.find((c) => c.id === creatureId);
    if (!c || c.state === 'dead' || c.state === 'rescued') return false;
    if (this.simState.inventory[job] <= 0) return false;
    this.simState.inventory[job]--;
    c.job = job;
    // Every assignment is a rewind point (spec).
    this.ring.push(takeSnapshot(this.simState));
    return true;
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
  }

  isPaused(): boolean {
    return this.paused;
  }

  step(): void {
    this.tickOnce();
  }

  setSpeed(multiplier: number): void {
    if (!Number.isFinite(multiplier) || multiplier <= 0) {
      throw new Error(`Invalid speed multiplier: ${multiplier}`);
    }
    this.speed = multiplier;
  }

  getSpeed(): number {
    return this.speed;
  }

  rewindTo(tick: number): number | null {
    const snap = this.ring.findAtOrBefore(tick);
    if (!snap) return null;
    restoreSnapshot(this.simState, snap);
    // Rewind future semantics: DISCARD the abandoned timeline. Snapshots
    // newer than the restored tick are dropped so they can never resurface
    // as rewind targets after the player re-advances. (The alternative —
    // keeping the abandoned future and re-simulating over it — is rejected:
    // it doubles ring memory and risks stale-state resurrection.)
    this.ring.truncateAfter(snap.tick);
    return snap.tick;
  }

  /** Ticks of every rewind point in the ring, ascending (scrub bar model). */
  ringTicks(): number[] {
    return this.ring.ticks();
  }

  restart(): void {
    this.simState = createSimState(this.level, this.simState.rngState);
    this.ring.clear();
    this.ring.push(takeSnapshot(this.simState));
    this.paused = false;
    this.speed = 1;
  }

  /** Frame driver: advance the sim clock by the configured speed when unpaused. */
  advance(ticks: number): void {
    for (let i = 0; i < ticks; i++) {
      if (this.paused) return;
      const whole = Math.floor(this.speed);
      const frac = this.speed - whole;
      // Whole ticks every frame; fractional speed accumulates via tick skipping.
      for (let t = 0; t < whole; t++) this.tickOnce();
      if (frac > 0 && (i % Math.round(1 / frac) === 0 || frac >= 1)) this.tickOnce();
    }
  }

  private tickOnce(): void {
    tickSim(this.simState, this.level);
    if (this.simState.tick % this.snapshotInterval === 0) {
      this.ring.push(takeSnapshot(this.simState));
    }
  }
}
