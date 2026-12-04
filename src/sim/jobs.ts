import type { TerrainData } from './terrain';
import { CELL_EMPTY, cellAt, setCell } from './terrain';

/**
 * Job tuning constants and the demolition blast mask.
 *
 * The mask is pure data: the same definition drives the in-game preview and
 * the sim's carve, so preview geometry always equals committed geometry
 * (criterion S4). Carve assertions in the tests run cell by cell against it.
 */

/** Ticks between builder brick placements. */
export const BUILD_INTERVAL_TICKS = 8;
/** Bricks in one builder stint before the creature turns back to walking. */
export const BUILD_MAX_STEPS = 12;
/** Height of one brick in cells (1 = a step a walker can ascend). */
export const BUILD_BRICK_H_CELLS = 1;
/** Depth of one brick in cells. */
export const BUILD_BRICK_D_CELLS = 4;

/** Ticks between digger strokes. */
export const DIG_INTERVAL_TICKS = 6;
/** Rows removed per digger stroke (one cell — the creature descends with it). */
export const DIG_DEPTH_CELLS = 1;

/** Ticks between basher strokes. */
export const BASH_INTERVAL_TICKS = 6;
/** Cells removed per basher stroke. */
export const BASH_DEPTH_CELLS = 2;
/** Cells ahead the basher can see soft terrain in while approaching. */
export const BASH_APPROACH_CELLS = 16;

/** Ticks between miner strokes. */
export const MINE_INTERVAL_TICKS = 6;
/** Horizontal cells removed per miner stroke. */
export const MINE_DEPTH_CELLS = 2;
/** Vertical cells removed per miner stroke. */
export const MINE_RISE_CELLS = 1;

/** Demolition fuse in ticks (visible countdown). */
export const DEMOLITION_FUSE_TICKS = 90;

/** Demolition blast radius in cells (circular, centered on the creature). */
export const BLAST_RADIUS_CELLS = 4;

/**
 * The demolition blast mask: cell offsets (dx, dy) from the creature's cell
 * that a blast carves to EMPTY. Preview draws exactly these cells; the sim
 * carves exactly these cells.
 */
export const BLAST_MASK: ReadonlyArray<{ dx: number; dy: number }> = (() => {
  const mask: Array<{ dx: number; dy: number }> = [];
  for (let dy = -BLAST_RADIUS_CELLS; dy <= BLAST_RADIUS_CELLS; dy++) {
    for (let dx = -BLAST_RADIUS_CELLS; dx <= BLAST_RADIUS_CELLS; dx++) {
      if (dx * dx + dy * dy <= BLAST_RADIUS_CELLS * BLAST_RADIUS_CELLS) {
        mask.push({ dx, dy });
      }
    }
  }
  return mask;
})();

/**
 * Carve the blast mask centered on the creature's cell. Returns the changed
 * coordinates so the renderer can redraw only the affected region.
 */
export function detonate(
  terrain: TerrainData,
  cx: number,
  cy: number,
): Array<{ x: number; y: number }> {
  const changed: Array<{ x: number; y: number }> = [];
  for (const { dx, dy } of BLAST_MASK) {
    const x = cx + dx;
    const y = cy + dy;
    const cell = cellAt(terrain, x, y);
    if (cell !== undefined && cell !== CELL_EMPTY) {
      setCell(terrain, x, y, CELL_EMPTY);
      changed.push({ x, y });
    }
  }
  return changed;
}
