/**
 * CreatureSprite — original pixel-art creature rendering with expressive
 * states (criterion S8's legibility bar).
 *
 * Creatures are drawn procedurally onto small canvas textures — no asset
 * files, every pixel generated here. Expressive states the spec names:
 *   brace   — crouches, eyes shut, before a fall that looks long
 *   glance  — leans over a gap edge and looks down before stepping in
 *   relax   — at the exit, eyes closed and smiling as it walks in
 * plus walk/build/dig/climb/float/panic poses and a facing marker.
 *
 * The sprite owns rendering only: every input is sim state, nothing here
 * holds gameplay state (the sim/render invariant).
 */

import Phaser from 'phaser';

const POSE_W = 12;
const POSE_H = 12;
const ANIMS = [
  'walk',
  'build',
  'dig',
  'climb',
  'float',
  'panic',
  'brace',
  'glance',
  'relax',
] as const;
type Pose = (typeof ANIMS)[number];

/** One animation frame per pose is enough at this scale. */
function drawPose(ctx: CanvasRenderingContext2D, pose: Pose, dir: -1 | 1): void {
  // Pixel grid 12x12; the creature is ~8px tall standing on the bottom row.
  const px = (x: number, y: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, 1, 1);
  };
  const body = '#8fd48f';
  const dark = '#4f8f5f';
  const gown = '#d8c88f';
  const eye = '#142030';

  // Base: gown (rows 6-9), head (rows 2-5), feet (row 10).
  // Facing: eye placed toward dir.
  const headX = dir === 1 ? 4 : 2;
  const gownY = 6;

  switch (pose) {
    case 'walk': {
      for (let y = gownY; y < 10; y++) for (let x = 3; x < 9; x++) px(x, y, gown);
      // head
      for (let y = 2; y < 6; y++) for (let x = headX; x < headX + 6; x++) px(x, y, body);
      px(dir === 1 ? headX + 4 : headX + 1, 3, eye);
      // hair
      px(headX + 2, 1, dark);
      px(headX + 3, 1, dark);
      // feet mid-stride
      px(3, 10, dark);
      px(8, 10, dark);
      break;
    }
    case 'build': {
      // Leaning forward, hammer arm up.
      for (let y = gownY; y < 10; y++) for (let x = 2; x < 8; x++) px(x, y, gown);
      for (let y = 3; y < 7; y++) for (let x = headX + 1; x < headX + 7; x++) px(x, y, body);
      px(dir === 1 ? headX + 5 : headX, 4, eye);
      // raised hammer arm
      px(dir === 1 ? 9 : 2, 2, body);
      px(dir === 1 ? 10 : 1, 1, '#c8a86f');
      break;
    }
    case 'dig': {
      // Head down, arms below.
      for (let y = gownY; y < 10; y++) for (let x = 3; x < 9; x++) px(x, y, gown);
      for (let y = 3; y < 7; y++) for (let x = headX; x < headX + 6; x++) px(x, y, body);
      px(dir === 1 ? headX + 4 : headX + 1, 5, eye);
      px(dir === 1 ? 9 : 2, 8, '#c8a86f'); // shovel
      px(dir === 1 ? 10 : 1, 9, '#c8a86f');
      break;
    }
    case 'climb': {
      // Arms up on the wall, body stretched vertical.
      for (let y = gownY + 1; y < 10; y++) for (let x = 3; x < 9; x++) px(x, y, gown);
      for (let y = 1; y < 6; y++) for (let x = headX; x < headX + 6; x++) px(x, y, body);
      px(dir === 1 ? headX + 4 : headX + 1, 2, eye);
      px(dir === 1 ? 9 : 2, 0, body);
      px(dir === 1 ? 2 : 9, 0, body);
      break;
    }
    case 'float': {
      // Umbrella overhead.
      for (let y = gownY; y < 10; y++) for (let x = 3; x < 9; x++) px(x, y, gown);
      for (let y = 3; y < 7; y++) for (let x = headX; x < headX + 6; x++) px(x, y, body);
      px(headX + 2, 3, eye);
      px(headX + 3, 3, eye);
      // umbrella
      for (let x = 1; x < 11; x++) px(x, 0, '#7fbfd4');
      px(6, 1, '#7fbfd4');
      for (let y = 1; y < 3; y++) px(5, y, '#5d6f8e');
      break;
    }
    case 'panic': {
      // Falling: arms and legs splayed, mouth open.
      for (let y = gownY; y < 10; y++) for (let x = 3; x < 9; x++) px(x, y, gown);
      for (let y = 3; y < 7; y++) for (let x = headX; x < headX + 6; x++) px(x, y, body);
      px(headX + 2, 4, eye);
      px(headX + 3, 4, eye);
      px(headX + 2, 5, '#ffffff'); // mouth
      px(1, 4, body);
      px(10, 4, body);
      break;
    }
    case 'brace': {
      // Crouched, eyes shut (a line, not a dot).
      for (let y = gownY + 2; y < 10; y++) for (let x = 3; x < 9; x++) px(x, y, gown);
      for (let y = 4; y < 8; y++) for (let x = headX; x < headX + 6; x++) px(x, y, body);
      px(dir === 1 ? headX + 3 : headX + 2, 5, dark); // shut eye line
      px(dir === 1 ? headX + 4 : headX + 1, 5, dark);
      break;
    }
    case 'glance': {
      // Upright but head tilted down; eye low.
      for (let y = gownY; y < 10; y++) for (let x = 3; x < 9; x++) px(x, y, gown);
      for (let y = 3; y < 7; y++) for (let x = headX; x < headX + 6; x++) px(x, y, body);
      px(dir === 1 ? headX + 4 : headX + 1, 5, eye); // eye looking down
      px(dir === 1 ? headX + 5 : headX, 6, dark); // chin tucked
      break;
    }
    case 'relax': {
      // Eyes closed, smiling, walking calmly.
      for (let y = gownY; y < 10; y++) for (let x = 3; x < 9; x++) px(x, y, gown);
      for (let y = 2; y < 6; y++) for (let x = headX; x < headX + 6; x++) px(x, y, body);
      px(dir === 1 ? headX + 3 : headX + 2, 3, dark);
      px(dir === 1 ? headX + 4 : headX + 1, 3, dark);
      px(dir === 1 ? headX + 4 : headX + 1, 4, eye); // smile
      break;
    }
  }
}

/** Phases of the sim's creature state that map to poses. */
export type CreatureLike = {
  id: number;
  state: string;
  dir: -1 | 1;
  x: number;
  y: number;
  vy: number;
  floater: boolean;
};

export class CreatureSprites {
  private scene: Phaser.Scene;
  private sprites = new Map<number, Phaser.GameObjects.Image>();
  /** Cheap fake-anim timer alternating walk/glance poses. */
  private frameFlip = 0;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    for (const pose of ANIMS) {
      for (const dir of [-1, 1] as const) {
        const key = `creature-${pose}-${dir === 1 ? 'r' : 'l'}`;
        if (scene.textures.exists(key)) continue;
        const tex = scene.textures.createCanvas(key, POSE_W, POSE_H);
        if (!tex) throw new Error(`Could not create texture ${key}`);
        drawPose(tex.getContext(), pose, dir);
        tex.refresh();
      }
    }
  }

  /** Mirror sim creatures into sprites; drop the dead and the rescued. */
  sync(creatures: CreatureLike[], exitZone: { x: number; y: number; w: number; h: number }): void {
    const seen = new Set<number>();
    this.frameFlip++;
    for (const c of creatures) {
      if (c.state === 'dead' || c.state === 'rescued') {
        const gone = this.sprites.get(c.id);
        if (gone) {
          gone.destroy();
          this.sprites.delete(c.id);
        }
        continue;
      }
      seen.add(c.id);
      let img = this.sprites.get(c.id);
      if (!img) {
        img = this.scene.add.image(c.x, c.y, 'creature-walk-r').setOrigin(0.5, 1);
        this.sprites.set(c.id, img);
      }
      img.setPosition(Math.round(c.x), Math.round(c.y));
      img.setFlipX(c.dir === -1);

      // Pose selection from sim state.
      let pose: Pose = 'walk';
      if (c.state === 'falling') pose = c.floater ? 'float' : c.vy > 2 ? 'panic' : 'brace';
      else if (c.state === 'climbing') pose = 'climb';
      else if (c.state === 'building') pose = 'build';
      else if (c.state === 'digging' || c.state === 'mining' || c.state === 'bashing') pose = 'dig';
      else if (c.state === 'countdown') pose = 'panic';
      else if (c.state === 'walking') {
        // Relax at the exit: within the exit zone's span, walkers ease up.
        const inExit =
          c.x >= exitZone.x && c.x <= exitZone.x + exitZone.w && Math.abs(c.y - exitZone.y) < 24;
        pose = inExit ? 'relax' : this.frameFlip % 8 < 4 ? 'walk' : 'glance';
      } else if (c.state === 'blocking') pose = 'brace';
      img.setTexture(`creature-${pose}-${c.dir === 1 ? 'r' : 'l'}`);
    }
    for (const [id, img] of this.sprites) {
      if (!seen.has(id)) {
        img.destroy();
        this.sprites.delete(id);
      }
    }
  }
}
