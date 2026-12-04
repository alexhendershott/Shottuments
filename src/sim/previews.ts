/**
 * Canonical job geometry: the exact cell masks each terrain-touching job will
 * affect. Preview rendering and the committed job effects MUST consume the
 * same functions from this module — "preview equals committed geometry" is a
 * tested invariant (S4), and the only way to keep it honest is one source of
 * truth.
 *
 * All functions are pure: they read position/direction and return fresh
 * arrays of cell coordinates (no sim state is touched).
 */

export interface CellCoord {
  x: number;
  y: number;
}

export interface GeometryMask {
  /** First cell the job touches (staircase start / tunnel entry). */
  origin: CellCoord;
  /** Every cell the job will modify, in application order. */
  cells: CellCoord[];
}

/** Builder staircase: one cell up and one cell across per step. */
export const STAIR_STEPS = 8;
/** Basher corridor length in cells. */
export const BASH_LENGTH = 10;
/** Miner diagonal length in cells. */
export const MINER_STEPS = 10;
/** Demolition blast: cells within this squared radius of the center cell. */
export const BLAST_RADIUS_SQ = 6.25;

/** Creature hitbox half-width in px (mirrors sim.ts; kept in sync by test). */
const HALF_W = 3;
/** Corridors are carved body-height: the foot row and the row above it. */
const CORRIDOR_HEIGHT = 2;

function footCell(x: number, y: number): CellCoord {
  return { x: Math.floor(x / 8), y: Math.floor(y / 8) };
}

function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0;
}

/** Builder staircase starting at the creature's foot, climbing in facing direction. */
export function stairGeometry(creature: { x: number; y: number; dir: -1 | 1 }): GeometryMask {
  const foot = footCell(creature.x, creature.y);
  const cells: CellCoord[] = [];
  for (let i = 1; i <= STAIR_STEPS; i++) {
    const cx = foot.x + creature.dir * i;
    const cy = foot.y - (i - 1);
    if (inBounds(cx, cy)) cells.push({ x: cx, y: cy });
  }
  return { origin: cells[0] ?? foot, cells };
}

/**
 * Basher: horizontal corridor at body height in the facing direction.
 * Miner: diagonal corridor stepping one cell down and one across per step.
 * `entry` is the first cell carved; tunnels enter at the cell ahead.
 */
export function tunnelGeometry(
  creature: { x: number; y: number; dir: -1 | 1 },
  job: 'basher' | 'miner',
): GeometryMask {
  const foot = footCell(creature.x, creature.y);
  const cells: CellCoord[] = [];
  const pushColumn = (cx: number, topY: number): void => {
    for (let dy = CORRIDOR_HEIGHT - 1; dy >= 0; dy--) {
      const cy = topY - dy;
      if (inBounds(cx, cy)) cells.push({ x: cx, y: cy });
    }
  };

  if (job === 'basher') {
    for (let i = 1; i <= BASH_LENGTH; i++) {
      pushColumn(foot.x + creature.dir * i, foot.y);
    }
  } else {
    for (let i = 1; i <= MINER_STEPS; i++) {
      pushColumn(foot.x + creature.dir * i, foot.y + i);
    }
  }
  const origin = { x: foot.x + creature.dir, y: foot.y };
  return { origin, cells };
}

/**
 * Demolition blast mask centered on the creature: every cell whose center
 * lies within BLAST_RADIUS_SQ of the creature's foot cell center. The mask
 * is the entire effect — nothing outside it is ever carved.
 */
export function blastMask(creature: { x: number; y: number }): GeometryMask {
  const center = footCell(creature.x, creature.y);
  const cells: CellCoord[] = [];
  const r = Math.floor(Math.sqrt(BLAST_RADIUS_SQ));
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy <= BLAST_RADIUS_SQ && inBounds(center.x + dx, center.y + dy)) {
        cells.push({ x: center.x + dx, y: center.y + dy });
      }
    }
  }
  return { origin: center, cells };
}

/**
 * The committed demolition effect: carve exactly the blast mask cells to
 * empty. Returns the coordinates actually changed so the renderer can redraw
 * only the affected region. Job behaviors in the terrain PR call this with
 * the same mask the preview drew.
 */
export function applyBlastMask(
  terrain: { width: number; height: number; cells: Uint8Array },
  creature: { x: number; y: number },
): CellCoord[] {
  const mask = blastMask(creature);
  const changed: CellCoord[] = [];
  for (const cell of mask.cells) {
    if (cell.x >= terrain.width || cell.y >= terrain.height) continue;
    const idx = cell.y * terrain.width + cell.x;
    if (terrain.cells[idx] !== 0) {
      terrain.cells[idx] = 0;
      changed.push(cell);
    }
  }
  return changed;
}

/** Selection hitbox: generous body box in px around the creature's foot. */
export function pickHalfWidthPx(): number {
  return HALF_W + 3;
}
