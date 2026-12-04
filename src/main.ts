import Phaser from 'phaser';
import { GameScene } from './scenes/GameScene';
import { MenuScene, audio } from './scenes/MenuScene';
import { ResultsScene } from './scenes/ResultsScene';

const game = new Phaser.Game({
  type: Phaser.AUTO,
  width: 640,
  height: 360,
  pixelArt: true,
  backgroundColor: '#141821',
  scene: [MenuScene, GameScene, ResultsScene],
});

// Progress persistence: localStorage when available, memory fallback
// otherwise (criterion S7 — the shell reads it back through the same repo).
game.registry.set(
  'storage',
  typeof window !== 'undefined' && window.localStorage ? window.localStorage : undefined,
);

// WebAudio needs a user gesture to start; unlock on the first one.
window.addEventListener('pointerdown', () => audio.unlock(), { passive: true });
window.addEventListener('keydown', () => audio.unlock(), { passive: true });
