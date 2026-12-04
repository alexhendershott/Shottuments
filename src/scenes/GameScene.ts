import Phaser from 'phaser';
import { CELL_EMPTY, CELL_HAZARD, CELL_SOLID, CELL_SOFT, type Cell } from '../sim/terrain';
import { CELL_SIZE_PX, SimController, TICK_MS, TICK_HZ } from '../sim';
import { blastMask, stairGeometry, tunnelGeometry } from '../sim/previews';
import { cyclePick, pickIdsAt } from '../sim/selection';
import type { Creature, JobId, LevelDef } from '../sim/types';
import { CAMPAIGN } from '../game/levels';
import { loadProgress, recordResult, saveProgress } from '../game/progress';
import type { StorageLike } from '../game/progress';
import { CreatureSprites } from '../game/creatureSprite';
import { audio } from './MenuScene';

/** Storage fallback when localStorage is unavailable (private mode, tests). */
function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
  };
}

/**
 * Thin render/input shell over the sim. No gameplay state lives here: every
 * value drawn is read from SimController.state each frame, and every input is
 * forwarded through the SimCommands interface. The scene's own fields hold UI
 * state only (hover, selection, armed job, scrub position) — state a sim
 * snapshot intentionally does not carry.
 */

const GAME_W = 640;
const GAME_H = 360;
/** HUD band along the bottom: one row of job buttons, one row of time controls. */
const HUD_Y = GAME_H - 50;
const HUD_H = 50;
/** Rewind scrub bar strip, above the HUD. */
const SCRUB_Y = HUD_Y - 16;
const SCRUB_H = 12;

const SPEED_STEPS = [1, 2, 4] as const;

const JOB_BUTTONS: Array<{ job: JobId; key: string; label: string }> = [
  { job: 'blocker', key: '1', label: 'BLK' },
  { job: 'builder', key: '2', label: 'BLD' },
  { job: 'basher', key: '3', label: 'BSH' },
  { job: 'miner', key: '4', label: 'MIN' },
  { job: 'digger', key: '5', label: 'DIG' },
  { job: 'climber', key: '6', label: 'CLM' },
  { job: 'floater', key: '7', label: 'FLT' },
  { job: 'demolition', key: '8', label: 'DEM' },
];

interface HudButton {
  rect: Phaser.Geom.Rectangle;
  action: () => void;
}

export class GameScene extends Phaser.Scene {
  private sim!: SimController;
  private level!: LevelDef;

  // Render mirrors (no gameplay state — rebuilt from sim.state each frame).
  private creatureLayer!: Phaser.GameObjects.Group;
  private terrainCanvas!: Phaser.Textures.CanvasTexture;
  private terrainCtx!: CanvasRenderingContext2D;
  // Render-side cache of the bitmap as last drawn. Diffing against it each
  // frame keeps redraws to the cells jobs actually changed — the sim itself
  // stays free of render concerns.
  private shadowCells?: Uint8Array;
  private waterRect!: Phaser.GameObjects.Rectangle;
  private overlayGfx!: Phaser.GameObjects.Graphics;
  private terrainDirty = false;

  // HUD objects.
  private hudButtons: HudButton[] = [];
  private jobCountTexts: Array<Phaser.GameObjects.Text | undefined> = [];
  private pauseLabel!: Phaser.GameObjects.Text;
  private speedLabel!: Phaser.GameObjects.Text;
  private statusText!: Phaser.GameObjects.Text;
  private flashText!: Phaser.GameObjects.Text;
  private scrubGfx!: Phaser.GameObjects.Graphics;

  // UI state only.
  private accumulator = 0;
  private speedIndex = 0;
  private hoverId: number | null = null;
  private selectedId: number | null = null;
  private armedJob: JobId | null = null;
  private scrubbing = false;
  private scrubTick = 0;
  /** Campaign index (0-4) or null for the demo level. */
  private levelIndex: number | null = null;
  /** Set once the level result has fired; guards double-fire. */
  private ended = false;
  /** Pre-level quota shown until the first spawn lands. */
  private quotaOverlay?: Phaser.GameObjects.Text;
  /** Previous sim stats, for sound-cue edges (rescue/death/blast). */
  private lastStats = { rescued: 0, lost: 0 };
  private creatureSprites!: CreatureSprites;

  constructor() {
    super('GameScene');
  }

  init(data: { level?: LevelDef; levelIndex?: number }): void {
    this.level = data.level ?? CAMPAIGN[0]!;
    this.levelIndex = data.levelIndex ?? null;
  }

  create(): void {
    this.sim = new SimController(this.level, 0x9e3779b9);
    this.creatureLayer = this.add.group();
    this.creatureSprites = new CreatureSprites(this);
    this.lastStats = { rescued: 0, lost: 0 };

    this.paintTerrain();
    this.buildHud();
    this.forwardKeyboard();
    this.forwardPointer();

    // Pre-level quota shown up front (criterion S5); fades once play starts.
    this.quotaOverlay = this.add
      .text(
        GAME_W / 2,
        GAME_H / 2 - 40,
        `${this.level.name}\nrescue ${this.level.quota} of ${this.level.hatch.count}`,
        {
          fontSize: '16px',
          color: '#d8e2f0',
          backgroundColor: '#141821dd',
          padding: { x: 14, y: 10 },
          align: 'center',
        },
      )
      .setOrigin(0.5)
      .setResolution(2);

    // District ambience (original WebAudio; inert until a user gesture).
    if (this.levelIndex !== null) {
      const district =
        this.levelIndex <= 1 ? 'gutter' : this.levelIndex <= 3 ? 'factory' : 'drawer';
      audio.startAmbience(district);
    }

    // Dev-only dogfooding hook: lets tests/debugging read sim + UI state.
    if (import.meta.env.DEV) {
      (window as unknown as Record<string, unknown>).__game = { sim: this.sim, scene: this };
    }
  }

  override update(_time: number, delta: number): void {
    // Fixed-timestep accumulator: the sim clock is decoupled from the render
    // clock so fast-forward and pause never distort simulation determinism.
    // Speed multipliers live inside sim.advance (several ticks per sim-slice);
    // rendering stays frame-rate independent either way.
    if (!this.scrubbing) {
      this.accumulator += delta;
      while (this.accumulator >= TICK_MS) {
        this.accumulator -= TICK_MS;
        this.sim.advance(1);
      }
    }
    if (this.terrainDirty) {
      this.redrawAllTerrain();
      this.terrainDirty = false;
    }
    this.repaintDirtyCells();
    this.checkLevelEnd();
    this.playStatCues();
    if (this.quotaOverlay && this.sim.state.stats.spawned > 0) {
      this.quotaOverlay.destroy();
      this.quotaOverlay = undefined;
    }
    this.mirrorCreatures();
    this.drawWater();
    this.drawOverlays();
    this.drawScrubBar();
    this.refreshHud();
  }

  // ------------------------------------------------------------------ shell

  /**
   * Level end: every creature accounted for (spawned = rescued + lost) or the
   * level timer expired. Campaign levels record progress and show results;
   * the demo level just flashes the outcome.
   */
  private checkLevelEnd(): void {
    if (this.levelIndex === null || this.ended) return;
    const st = this.sim.state;
    const allAccounted =
      st.spawnRemaining === 0 &&
      st.creatures.every((c) => c.state === 'dead' || c.state === 'rescued');
    const timedOut = this.level.timeLimitTicks > 0 && st.tick >= this.level.timeLimitTicks;
    if (!allAccounted && !timedOut) return;
    this.ended = true;

    const storage = this.registry.get('storage') as StorageLike | undefined;
    const progress = recordResult(
      loadProgress(storage ?? memoryStorage()),
      this.levelIndex,
      st.stats.rescued,
      this.level.quota,
    );
    if (storage) saveProgress(storage, progress);
    audio.stopAmbience();
    this.scene.start('ResultsScene', {
      levelIndex: this.levelIndex,
      rescued: st.stats.rescued,
      quotaMet: st.stats.rescued >= this.level.quota,
      progress,
    });
  }

  /** Rescue/death/blast sounds react to stat edges, not to every frame. */
  private playStatCues(): void {
    const st = this.sim.state.stats;
    if (st.rescued > this.lastStats.rescued) audio.play('rescue');
    if (st.lost > this.lastStats.lost) audio.play('death');
    this.lastStats = { rescued: st.rescued, lost: st.lost };
  }

  // ---------------------------------------------------------------- terrain

  private paintTerrain(): void {
    const terrain = this.sim.state.terrain;
    const canvasTex = this.textures.createCanvas(
      'terrain',
      terrain.width * CELL_SIZE_PX,
      terrain.height * CELL_SIZE_PX,
    );
    if (!canvasTex) throw new Error('Could not create terrain texture');
    this.terrainCanvas = canvasTex;
    this.terrainCtx = canvasTex.getContext();
    // Render-side cache of the bitmap as last drawn. Diffing against it each
    // frame keeps redraws to the cells jobs actually changed — the sim itself
    // stays free of render concerns.
    this.shadowCells = terrain.cells.slice();
    this.redrawAllTerrain();
    this.add.image(0, 0, 'terrain').setOrigin(0, 0);

    this.waterRect = this.add
      .rectangle(0, 0, terrain.width * CELL_SIZE_PX, 1, 0x3f7fbf, 0.4)
      .setOrigin(0, 0)
      .setVisible(false);

    this.overlayGfx = this.add.graphics();
    this.scrubGfx = this.add.graphics();
  }

  private redrawAllTerrain(): void {
    const terrain = this.sim.state.terrain;
    const ctx = this.terrainCtx;
    for (let cy = 0; cy < terrain.height; cy++) {
      for (let cx = 0; cx < terrain.width; cx++) {
        this.paintCell(ctx, cx, cy);
      }
    }
    this.terrainCanvas.refresh();
  }

  private drawWater(): void {
    const { waterLevel } = this.sim.state;
    const terrain = this.sim.state.terrain;
    if (waterLevel <= 0) {
      this.waterRect.setVisible(false);
      return;
    }
    const surfaceY = terrain.height * CELL_SIZE_PX - waterLevel;
    this.waterRect.setVisible(true);
    this.waterRect.setPosition(0, surfaceY);
    this.waterRect.setSize(terrain.width * CELL_SIZE_PX, waterLevel + 2);
  }

  /**
   * Redraw only the cells whose bitmap value changed since the last frame.
   * Terrain carving (dig, bash, mine, blast, build) lands here automatically.
   */
  private repaintDirtyCells(): void {
    if (!this.terrainCtx || !this.shadowCells) return;
    const terrain = this.sim.state.terrain;
    const canvasTex = this.textures.get('terrain') as Phaser.Textures.CanvasTexture | null;
    let dirty = false;
    for (let i = 0; i < terrain.cells.length; i++) {
      if (this.shadowCells[i] === terrain.cells[i]) continue;
      this.shadowCells[i] = terrain.cells[i]!;
      const cx = i % terrain.width;
      const cy = Math.floor(i / terrain.width);
      this.paintCell(this.terrainCtx, cx, cy);
      dirty = true;
    }
    if (dirty) canvasTex?.refresh();
  }

  private paintCell(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    const terrain = this.sim.state.terrain;
    const cell = terrain.cells[cy * terrain.width + cx] as Cell;
    ctx.fillStyle = CELL_COLORS[cell] ?? CELL_COLORS[CELL_EMPTY]!;
    ctx.fillRect(cx * CELL_SIZE_PX, cy * CELL_SIZE_PX, CELL_SIZE_PX, CELL_SIZE_PX);
  }

  // --------------------------------------------------------------- creatures

  private mirrorCreatures(): void {
    // CreatureSprites mirrors sim state into procedural pixel sprites;
    // rectangles hold no state of their own.
    this.creatureLayer.setVisible(false);
    this.creatureSprites.sync(this.sim.state.creatures, this.level.exit);
  }

  /** Overlay layer: hover, selection, facing, and armed-job preview geometry. */
  private drawOverlays(): void {
    const gfx = this.overlayGfx;
    gfx.clear();
    const creatures = this.sim.state.creatures;

    const selected =
      this.selectedId !== null ? creatures.find((c) => c.id === this.selectedId) : undefined;
    if (
      this.selectedId !== null &&
      (!selected || selected.state === 'dead' || selected.state === 'rescued')
    ) {
      // The selected creature is gone; the selection is void.
      this.selectedId = null;
      this.armedJob = null;
    }

    const hover = this.hoverId !== null ? creatures.find((c) => c.id === this.hoverId) : undefined;
    if (hover) {
      // Hover highlight + facing, shown before the player commits.
      gfx.lineStyle(1, 0xffffff, 0.9);
      gfx.strokeRect(hover.x - 5, hover.y - 11, 10, 12);
      this.drawFacingArrow(gfx, hover, 0xffffff, 0.9);
    }

    if (selected) {
      gfx.lineStyle(2, 0x66ff99, 1);
      gfx.strokeRect(selected.x - 6, selected.y - 12, 12, 14);
      this.drawFacingArrow(gfx, selected, 0x66ff99, 1);
    }

    if (selected && this.armedJob) this.drawPreview(gfx, selected);
  }

  private drawFacingArrow(
    gfx: Phaser.GameObjects.Graphics,
    c: { x: number; y: number; dir: -1 | 1 },
    color: number,
    alpha: number,
  ): void {
    gfx.lineStyle(1, color, alpha);
    gfx.beginPath();
    gfx.moveTo(c.x, c.y - 5);
    gfx.lineTo(c.x + c.dir * 9, c.y - 5);
    gfx.lineTo(c.x + c.dir * 6, c.y - 8);
    gfx.moveTo(c.x + c.dir * 9, c.y - 5);
    gfx.lineTo(c.x + c.dir * 6, c.y - 2);
    gfx.strokePath();
  }

  /** Preview the armed job's exact geometry at the selected creature (S4). */
  private drawPreview(gfx: Phaser.GameObjects.Graphics, selected: Creature): void {
    const mask =
      this.armedJob === 'builder'
        ? stairGeometry(selected)
        : this.armedJob === 'basher' || this.armedJob === 'miner'
          ? tunnelGeometry(selected, this.armedJob)
          : this.armedJob === 'demolition'
            ? blastMask(selected)
            : null;
    if (!mask) return;

    const isBlast = this.armedJob === 'demolition';
    const fill = isBlast ? 0xff8844 : 0x44ff88;
    const alpha = isBlast ? 0.45 : 0.35;
    for (const cell of mask.cells) {
      gfx.fillStyle(
        fill,
        cell.x === mask.origin.x && cell.y === mask.origin.y ? alpha + 0.25 : alpha,
      );
      gfx.fillRect(cell.x * CELL_SIZE_PX, cell.y * CELL_SIZE_PX, CELL_SIZE_PX, CELL_SIZE_PX);
    }
    // Outline the committed region so its extent is exact.
    gfx.lineStyle(1, fill, 0.9);
    for (const cell of mask.cells) {
      gfx.strokeRect(cell.x * CELL_SIZE_PX, cell.y * CELL_SIZE_PX, CELL_SIZE_PX, CELL_SIZE_PX);
    }
  }

  private creatureById(id: number | null) {
    if (id === null) return undefined;
    return this.sim.state.creatures.find((c) => c.id === id);
  }

  // --------------------------------------------------------------------- HUD

  private buildHud(): void {
    // Backdrop band.
    this.add.rectangle(0, HUD_Y, GAME_W, HUD_H, 0x0c101a, 0.92).setOrigin(0, 0);

    // Job buttons: 8 across, each shows its key, label, and remaining supply.
    const btnW = 58;
    const btnH = 22;
    JOB_BUTTONS.forEach((jb, i) => {
      const x = 6 + i * (btnW + 4);
      const rect = new Phaser.Geom.Rectangle(x, HUD_Y + 4, btnW, btnH);
      this.add
        .rectangle(x, HUD_Y + 4, btnW, btnH, 0x1e2a3f)
        .setOrigin(0, 0)
        .setStrokeStyle(1, 0x3f5378);
      this.add
        .text(x + 4, HUD_Y + 7, jb.key, { fontSize: '9px', color: '#8fa3c0' })
        .setResolution(2);
      const label = this.add
        .text(x + 13, HUD_Y + 7, `${jb.label} ×${this.sim.state.inventory[jb.job]}`, {
          fontSize: '10px',
          color: '#d8e2f0',
        })
        .setResolution(2);
      this.jobCountTexts[i] = label;
      this.hudButtons.push({
        rect,
        action: () => this.armJob(jb.job),
      });
    });

    // Time controls on their own row.
    const tcY = HUD_Y + 28;
    this.pauseLabel = this.add
      .text(96, tcY + 3, 'PAUSE', { fontSize: '11px', color: '#d8e2f0' })
      .setResolution(2);
    this.hudButtons.push({
      rect: new Phaser.Geom.Rectangle(92, tcY, 50, 20),
      action: () => this.togglePause(),
    });

    this.speedLabel = this.add
      .text(156, tcY + 3, '1x', { fontSize: '11px', color: '#d8e2f0' })
      .setResolution(2);
    this.hudButtons.push({
      rect: new Phaser.Geom.Rectangle(152, tcY, 30, 20),
      action: () => this.cycleSpeed(),
    });

    this.add.text(192, tcY + 3, 'STEP', { fontSize: '11px', color: '#d8e2f0' }).setResolution(2);
    this.hudButtons.push({
      rect: new Phaser.Geom.Rectangle(188, tcY, 40, 20),
      action: () => this.sim.step(),
    });

    this.add.text(238, tcY + 3, 'RESTART', { fontSize: '11px', color: '#d8e2f0' }).setResolution(2);
    this.hudButtons.push({
      rect: new Phaser.Geom.Rectangle(234, tcY, 60, 20),
      action: () => this.restart(),
    });

    this.add
      .text(296, tcY + 3, 'Space pause · . step · F speed · Tab select · Enter assign · ← rewind', {
        fontSize: '9px',
        color: '#5d6f8e',
      })
      .setResolution(2);

    // Status line: quota progress + clock + paused state (top of play area).
    this.statusText = this.add
      .text(GAME_W - 6, 6, '', { fontSize: '10px', color: '#8fa3c0' })
      .setOrigin(1, 0)
      .setResolution(2);

    this.flashText = this.add
      .text(GAME_W / 2, GAME_H / 2, '', { fontSize: '14px', color: '#ffd47f' })
      .setOrigin(0.5)
      .setResolution(2);
  }

  private refreshHud(): void {
    const st = this.sim.state;
    JOB_BUTTONS.forEach((jb, i) => {
      const text = this.jobCountTexts[i];
      if (text) text.setText(`${jb.label} ×${st.inventory[jb.job]}`);
    });
    const seconds = Math.floor(st.tick / TICK_HZ);
    const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    const armed = this.armedJob ? ` · ${this.armedJob.toUpperCase()} armed` : '';
    const paused = this.sim.isPaused() ? ' · PAUSED' : '';
    this.statusText.setText(
      `Rescued ${st.stats.rescued}/${this.level.quota} · T ${clock}${armed}${paused}`,
    );
    this.pauseLabel.setText(this.sim.isPaused() ? 'PLAY' : 'PAUSE');
    this.speedLabel.setText(`${SPEED_STEPS[this.speedIndex]}x`);
  }

  private flash(message: string): void {
    this.flashText.setText(message);
    this.time.delayedCall(900, () => this.flashText.setText(''));
  }

  private drawScrubBar(): void {
    const gfx = this.scrubGfx;
    gfx.clear();
    const ticks = this.sim.ringTicks();
    gfx.fillStyle(0x0c101a, 0.92);
    gfx.fillRect(0, SCRUB_Y, GAME_W, SCRUB_H);
    gfx.lineStyle(1, 0x3f5378, 1);
    gfx.strokeRect(0, SCRUB_Y, GAME_W, SCRUB_H);
    if (ticks.length < 2) {
      gfx.fillStyle(0x3f5378, 0.6);
      gfx.fillRect(GAME_W / 2 - 24, SCRUB_Y + 4, 48, SCRUB_H - 8);
      return;
    }
    const min = ticks[0]!;
    const max = ticks[ticks.length - 1]!;
    const toX = (tick: number) => 8 + ((tick - min) / Math.max(1, max - min)) * (GAME_W - 16);
    // Rewind range: faint for the full ring, bright for rewind points.
    for (const t of ticks) {
      gfx.fillStyle(0x66ff99, 0.55);
      gfx.fillRect(toX(t) - 1, SCRUB_Y + 2, 2, SCRUB_H - 4);
    }
    const headX = toX(
      this.scrubbing ? Math.min(Math.max(this.scrubTick, min), max) : this.sim.state.tick,
    );
    gfx.fillStyle(0xffd47f, 1);
    gfx.fillRect(headX - 2, SCRUB_Y + 1, 4, SCRUB_H - 2);
  }

  // ------------------------------------------------------------------ input

  private forwardKeyboard(): void {
    const kb = this.input.keyboard;
    if (!kb) return;
    kb.on('keydown-SPACE', () => this.togglePause());
    kb.on('keydown-PERIOD', () => this.sim.step());
    kb.on('keydown-F', () => this.cycleSpeed());
    kb.on('keydown-R', () => this.restart());
    kb.on('keydown-ESC', () => {
      this.selectedId = null;
      this.armedJob = null;
    });
    const digitKeys: Array<[string, JobId]> = JOB_BUTTONS.map((jb) => [
      `keydown-${['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT'][JOB_BUTTONS.indexOf(jb)]}`,
      jb.job,
    ]);
    for (const [key, job] of digitKeys) kb.on(key, () => this.armJob(job));
    kb.on('keydown-TAB', () => this.cycleSelectAll());
    kb.on('keydown-ENTER', () => {
      if (this.armedJob && this.selectedId !== null) this.commitJob(this.selectedId, this.armedJob);
    });
    kb.on('keydown-LEFT', () => this.rewindOnePoint());
  }

  // Keyboard selection: cycle through all living creatures in x order.
  private cycleSelectAll(): void {
    const alive = this.sim.state.creatures
      .filter((c) => c.state !== 'dead' && c.state !== 'rescued')
      .map((c) => c.id);
    if (alive.length === 0) return;
    this.selectedId = cyclePick(alive, this.selectedId);
  }

  private rewindOnePoint(): void {
    const ticks = this.sim.ringTicks();
    const prev = ticks.filter((t) => t < this.sim.state.tick).pop();
    if (prev === undefined) return;
    this.sim.rewindTo(prev);
    this.terrainDirty = true;
  }

  private togglePause(): void {
    if (this.sim.isPaused()) this.sim.resume();
    else this.sim.pause();
  }

  private cycleSpeed(): void {
    this.speedIndex = (this.speedIndex + 1) % SPEED_STEPS.length;
    this.sim.setSpeed(SPEED_STEPS[this.speedIndex]!);
  }

  private armJob(job: JobId): void {
    if (this.armedJob === job) {
      this.armedJob = null;
      return;
    }
    this.armedJob = job;
  }

  private restart(): void {
    this.sim.restart();
    this.selectedId = null;
    this.armedJob = null;
    this.hoverId = null;
    this.speedIndex = 0;
    this.terrainDirty = true;
    this.ended = false;
    this.lastStats = { rescued: 0, lost: 0 };
  }

  private forwardPointer(): void {
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (this.scrubbing) {
        this.scrubTick = this.scrubTickFromX(pointer.x);
        this.rewindLive();
        return;
      }
      // Hover shows the first (lowest-id) pick; only clicks cycle, not moves.
      const stack = pickIdsAt(this.sim.state.creatures, pointer.x, pointer.y);
      this.hoverId = pointer.y < SCRUB_Y && stack.length > 0 ? stack[0]! : null;
    });

    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      // HUD button hit-testing (manual, so nothing interactive owns state).
      for (const btn of this.hudButtons) {
        if (Phaser.Geom.Rectangle.Contains(btn.rect, pointer.x, pointer.y)) {
          btn.action();
          return;
        }
      }
      if (pointer.y >= SCRUB_Y && pointer.y < SCRUB_Y + SCRUB_H) {
        this.scrubbing = true;
        this.scrubTick = this.scrubTickFromX(pointer.x);
        this.rewindLive();
        return;
      }
      if (pointer.y >= SCRUB_Y) return; // HUD band is button-only.

      // Play area: pick a creature. With a job armed, clicking the selected
      // creature (or its stack) commits; otherwise clicks cycle through
      // overlapping creatures.
      const stack = pickIdsAt(this.sim.state.creatures, pointer.x, pointer.y);
      if (stack.length === 0) {
        this.selectedId = null;
        this.armedJob = null;
        return;
      }
      if (this.armedJob && this.selectedId !== null && stack.includes(this.selectedId)) {
        this.commitJob(this.selectedId, this.armedJob);
        return;
      }
      const base =
        this.selectedId !== null && stack.includes(this.selectedId) ? this.selectedId : null;
      const picked = cyclePick(stack, base);
      if (picked === null) return;
      this.selectedId = picked;
    });

    this.input.on('pointerup', () => {
      this.scrubbing = false;
    });
  }

  private scrubTickFromX(x: number): number {
    const ticks = this.sim.ringTicks();
    if (ticks.length === 0) return 0;
    const min = ticks[0]!;
    const max = ticks[ticks.length - 1]!;
    const clamped = Math.min(Math.max(x, 8), GAME_W - 8);
    return Math.round(min + ((clamped - 8) / (GAME_W - 16)) * (max - min));
  }

  /** Live rewind during a scrub drag; rewinding pauses the sim. */
  private rewindLive(): void {
    const restored = this.sim.rewindTo(this.scrubTick);
    if (restored !== null) {
      this.sim.pause();
      this.terrainDirty = true;
    }
  }

  /** The one place input turns into a sim mutation: the command interface. */
  private commitJob(creatureId: number | null, job: JobId): void {
    if (creatureId === null) return;
    const ok = this.sim.assignJob(creatureId, job);
    if (!ok) {
      const alive = this.creatureById(creatureId);
      this.flash(
        this.sim.state.inventory[job] <= 0
          ? `No ${job} supply left`
          : alive
            ? 'Cannot assign that job'
            : 'Creature unavailable',
      );
      return;
    }
    this.terrainDirty = true; // assignments are rewind points; keep renderer in lockstep
    this.armedJob = null;
  }
}

const CELL_COLORS: Record<Cell, string> = {
  [CELL_EMPTY]: '#1c2230',
  [CELL_SOLID]: '#8a93a6',
  [CELL_SOFT]: '#b08a5a',
  [CELL_HAZARD]: '#d64545',
};

/** Placeholder level so the shell renders before the campaign PR lands. */
export const DEMO_LEVEL: LevelDef = {
  name: 'Shell Demo',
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
  hatch: { x: 24, y: 24, intervalTicks: 60, count: 5 },
  exit: { x: 440, y: 40, w: 24, h: 24 },
  quota: 1,
  waterRiseDelayTicks: 0,
  waterRiseIntervalTicks: 60,
  inventory: {
    builder: 2,
    digger: 1,
    blocker: 2,
    basher: 1,
    miner: 1,
    climber: 2,
    floater: 2,
    demolition: 1,
  },
  timeLimitTicks: 60 * 120,
};
