/**
 * MenuScene — title + level select in the miniature-city language.
 *
 * Original artwork drawn procedurally (a little skyline of ordinary objects:
 * a rain gutter, a clock face, a kitchen drawer) and original layout. Shows
 * saved progress: which districts are open, best rescue counts, clear marks.
 */

import Phaser from 'phaser';
import { CAMPAIGN } from '../game/levels';
import { loadProgress, saveProgress, type ProgressData, type StorageLike } from '../game/progress';
import { AudioEngine } from '../game/audio';

export interface LevelRequest {
  index: number;
  levelIndex: number;
}

/** Persistent audio engine shared across scenes (module singleton). */
export const audio = new AudioEngine();

export class MenuScene extends Phaser.Scene {
  private storage!: StorageLike;
  private progress!: ProgressData;

  constructor() {
    super('MenuScene');
  }

  init(): void {
    this.storage = this.registry.get('storage') as StorageLike;
    this.progress = loadProgress(this.storage);
  }

  create(): void {
    const W = this.scale.width;
    this.cameras.main.setBackgroundColor('#141821');

    // Skyline of the miniature city: gutter, clock, drawer handle — original
    // shapes, drawn as flat silhouettes. Kept below the level cards.
    const skyline = this.add.graphics();
    skyline.fillStyle(0x232c3f, 1);
    skyline.fillRect(0, 306, W, 54); // rooftops band
    skyline.fillStyle(0x2c3852, 1);
    skyline.fillRect(40, 318, 90, 18); // gutter
    skyline.fillStyle(0x3f7fbf, 0.7);
    skyline.fillRect(40, 318, 90, 3); // rainwater in the gutter
    skyline.fillStyle(0x2c3852, 1);
    skyline.fillCircle(320, 330, 22); // clock face
    skyline.lineStyle(3, 0x8fa3c0, 1);
    skyline.strokeCircle(320, 330, 22);
    skyline.lineStyle(2, 0xd8e2f0, 1);
    skyline.lineBetween(320, 330, 320, 318); // hand
    skyline.lineBetween(320, 330, 330, 334); // hand
    skyline.fillStyle(0x2c3852, 1);
    skyline.fillRect(500, 322, 104, 14); // drawer
    skyline.fillStyle(0xb08a5a, 1);
    skyline.fillRect(540, 326, 24, 6); // handle

    this.add
      .text(W / 2, 60, 'LEMMINGS 2026', {
        fontSize: '40px',
        color: '#d8e2f0',
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setResolution(2);
    this.add
      .text(W / 2, 100, 'a miniature city needs saving', {
        fontSize: '13px',
        color: '#8fa3c0',
      })
      .setOrigin(0.5)
      .setResolution(2);

    // Level select: one card per level. Locked levels name their district
    // but are dim; open levels show best rescues and a clear star.
    CAMPAIGN.forEach((level, i) => {
      const open = i <= this.progress.unlockedIndex;
      const y = 140 + i * 34;
      const card = this.add.rectangle(W / 2, y, 420, 30, open ? 0x1e2a3f : 0x161d2b);
      card.setStrokeStyle(1, open ? 0x3f5378 : 0x232c3f);
      card.setInteractive({ useHandCursor: open }).on('pointerup', () => {
        if (!open) return;
        audio.unlock();
        audio.play('uiMove');
        this.scene.start('GameScene', { levelIndex: i, level });
      });
      const label = `${i + 1}. ${level.name}`;
      const best = this.progress.levels[i]!.bestRescued;
      const cleared = this.progress.levels[i]!.cleared ? ' ★' : '';
      const suffix = open
        ? `   rescue ${level.quota}/${level.hatch.count} · best ${best}${cleared}`
        : '   locked';
      this.add
        .text(W / 2 - 200, y - 10, label, {
          fontSize: '12px',
          color: open ? '#d8e2f0' : '#4a5872',
        })
        .setResolution(2);
      this.add
        .text(W / 2 - 200, y + 3, suffix, {
          fontSize: '9px',
          color: open ? '#8fa3c0' : '#3a4660',
        })
        .setResolution(2);
    });

    this.add
      .text(W / 2, this.scale.height - 14, 'pick a level — progress saves automatically', {
        fontSize: '10px',
        color: '#5d6f8e',
      })
      .setOrigin(0.5)
      .setResolution(2);
  }
}

/** Exposed so GameScene records results through the same storage. */
export { saveProgress };
