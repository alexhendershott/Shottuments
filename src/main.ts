import Phaser from 'phaser';
import { GameScene } from './scenes/GameScene';

new Phaser.Game({
  type: Phaser.AUTO,
  width: 640,
  height: 360,
  pixelArt: true,
  backgroundColor: '#141821',
  scene: [GameScene],
});
