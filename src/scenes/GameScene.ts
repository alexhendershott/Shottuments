import Phaser from 'phaser';
import { CELL_EMPTY, CELL_HAZARD, CELL_SOLID, CELL_SOFT, type Cell } from '../sim/terrain';
import { CELL_SIZE_PX, SimController, TICK_MS } from '../sim';
import type { LevelDef } from '../sim/types';

/**
 * Thin render/input shell over the sim. No gameplay state lives here: every
 * value drawn is read from SimController.state each frame, and every input is
 * forwarded through the SimCommands interface.
 */
export class GameScene extends Phaser.Scene {
  private sim!: SimController;
  private level!: LevelDef;
  private creatureLayer!: Phaser.GameObjects.Group;
  private terrainImage!: Phaser.GameObjects.Image;

  constructor() {
    super('GameScene');
  }

  init(data: { level?: LevelDef }): void {
    this.level = data.level ?? DEMO_LEVEL;
  }

  create(): void {
    this.sim = new SimController(this.level, 0x9e3779b9);
    this.creatureLayer = this.add.group();

    this.paintTerrain();
    this.forwardInput();
  }

  override update(_time: number, delta: number): void {
    // Fixed-timestep accumulator: the sim clock is decoupled from the render
    // clock so fast-forward and pause never distort simulation determinism.
    this.accumulator = (this.accumulator ?? 0) + delta;
    while (this.accumulator >= TICK_MS) {
      this.accumulator -= TICK_MS;
      this.sim.advance(1);
    }
    this.mirrorCreatures();
  }

  private accumulator?: number;

  private paintTerrain(): void {
    const terrain = this.sim.state.terrain;
    const canvasTex = this.textures.createCanvas(
      'terrain',
      terrain.width * CELL_SIZE_PX,
      terrain.height * CELL_SIZE_PX,
    );
    if (!canvasTex) throw new Error('Could not create terrain texture');
    const ctx = canvasTex.getContext();
    this.redrawTerrain(ctx, terrain.width, terrain.height);
    canvasTex.refresh();
    this.terrainImage = this.add.image(0, 0, 'terrain').setOrigin(0, 0);
  }

  private redrawTerrain(
    ctx: CanvasRenderingContext2D,
    widthCells: number,
    heightCells: number,
  ): void {
    const terrain = this.sim.state.terrain;
    for (let cy = 0; cy < heightCells; cy++) {
      for (let cx = 0; cx < widthCells; cx++) {
        const cell = terrain.cells[cy * widthCells + cx] as Cell;
        ctx.fillStyle = CELL_COLORS[cell] ?? CELL_COLORS[CELL_EMPTY]!;
        ctx.fillRect(cx * CELL_SIZE_PX, cy * CELL_SIZE_PX, CELL_SIZE_PX, CELL_SIZE_PX);
      }
    }
  }

  private mirrorCreatures(): void {
    const creatures = this.sim.state.creatures;
    // Reconcile sprite count with sim state; sprites hold no state of their own.
    while (this.creatureLayer.getLength() < creatures.length) {
      const rect = this.add.rectangle(0, 0, 6, 8, 0x7fd4ff);
      this.creatureLayer.add(rect);
    }
    this.creatureLayer.getChildren().forEach((sprite, i) => {
      const c = creatures[i];
      const rect = sprite as Phaser.GameObjects.Rectangle;
      if (!c || c.state === 'dead' || c.state === 'rescued') {
        rect.setVisible(false);
        return;
      }
      rect.setVisible(true);
      rect.setPosition(c.x, c.y - 4);
      rect.setFillStyle(c.state === 'falling' ? 0xffd47f : 0x7fd4ff);
    });
  }

  private forwardInput(): void {
    this.input.keyboard?.on('keydown-SPACE', () => {
      if (this.sim.isPaused()) this.sim.resume();
      else this.sim.pause();
    });
    this.input.keyboard?.on('keydown-PERIOD', () => this.sim.step());
    this.input.keyboard?.on('keydown-R', () => this.sim.restart());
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
  inventory: { builder: 2, digger: 1 },
  timeLimitTicks: 60 * 120,
};
