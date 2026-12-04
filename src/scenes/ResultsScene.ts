/**
 * ResultsScene — quota flow (criterion S5).
 *
 * Shows the rescue count against the quota the level declared up front;
 * meeting it offers the next level (unlock already recorded by GameScene),
 * every level can be replayed from here or from level select to chase a
 * 100% save.
 */

import Phaser from 'phaser';
import { CAMPAIGN } from '../game/levels';
import type { ProgressData } from '../game/progress';
import { audio } from './MenuScene';

export interface ResultsData {
  levelIndex: number;
  rescued: number;
  quotaMet: boolean;
  /** Progress as it stood after GameScene recorded this result. */
  progress: ProgressData;
}

export class ResultsScene extends Phaser.Scene {
  /** Shadows Phaser's DataManager — renamed to avoid the base-class clash. */
  private results!: ResultsData;

  constructor() {
    super('ResultsScene');
  }

  init(data: ResultsData): void {
    this.results = data;
  }

  create(): void {
    const W = this.scale.width;
    const d = this.results;
    const level = CAMPAIGN[d.levelIndex]!;
    const best = d.progress.levels[d.levelIndex]!.bestRescued;
    this.cameras.main.setBackgroundColor('#141821');

    const title = d.quotaMet ? 'ALL HOME — QUOTA MET' : 'QUOTA FAILED';
    this.add
      .text(W / 2, 70, title, {
        fontSize: '26px',
        color: d.quotaMet ? '#8fd48f' : '#d48f8f',
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setResolution(2);

    this.add
      .text(W / 2, 110, level.name, { fontSize: '14px', color: '#d8e2f0' })
      .setOrigin(0.5)
      .setResolution(2);
    this.add
      .text(W / 2, 138, `rescued ${d.rescued} / quota ${level.quota} of ${level.hatch.count}`, {
        fontSize: '13px',
        color: '#8fa3c0',
      })
      .setOrigin(0.5)
      .setResolution(2);
    this.add
      .text(W / 2, 160, `best this level: ${best}`, {
        fontSize: '11px',
        color: '#5d6f8e',
      })
      .setOrigin(0.5)
      .setResolution(2);

    const mkButton = (label: string, x: number, y: number, action: () => void): void => {
      const rect = this.add.rectangle(x, y, 150, 30, 0x1e2a3f);
      rect.setStrokeStyle(1, 0x3f5378);
      rect.setInteractive({ useHandCursor: true }).on('pointerup', () => {
        audio.play('uiMove');
        action();
      });
      this.add
        .text(x, y, label, { fontSize: '12px', color: '#d8e2f0' })
        .setOrigin(0.5)
        .setResolution(2);
    };

    // Replay always works — chasing a 100% save is a first-class flow.
    mkButton('REPLAY (R)', W / 2 - 170, 220, () => {
      this.scene.start('GameScene', { levelIndex: d.levelIndex });
    });

    // Meeting the quota advances the player.
    const hasNext = d.quotaMet && d.levelIndex + 1 < CAMPAIGN.length;
    mkButton(hasNext ? 'NEXT LEVEL' : 'NEXT (locked)', W / 2, 220, () => {
      if (!hasNext) return;
      this.scene.start('GameScene', { levelIndex: d.levelIndex + 1 });
    });
    if (!hasNext) {
      this.add.rectangle(W / 2, 220, 150, 30, 0x000000, 0.4);
    }

    mkButton('LEVEL SELECT', W / 2 + 170, 220, () => {
      this.scene.start('MenuScene');
    });

    // Instant replay: R from the results, no menus.
    this.input.keyboard?.once('keydown-R', () => {
      this.scene.start('GameScene', { levelIndex: d.levelIndex });
    });
  }
}
