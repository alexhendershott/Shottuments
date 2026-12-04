import { describe, expect, it } from 'vitest';
import {
  applyBlastMask,
  BLAST_RADIUS_SQ,
  blastMask,
  stairGeometry,
  tunnelGeometry,
  type CellCoord,
} from '../src/sim/previews';
import { CELL_EMPTY, CELL_SOLID, CELL_SOFT, terrainFromRows } from '../src/sim/terrain';

const PX = 8; // CELL_SIZE_PX

describe('S4: staircase preview geometry', () => {
  it('starts one cell ahead at foot level and climbs one cell per step', () => {
    const mask = stairGeometry({ x: 12.5 * PX, y: 7.5 * PX, dir: 1 });
    expect(mask.origin).toEqual({ x: 13, y: 7 });
    expect(mask.cells[0]).toEqual({ x: 13, y: 7 });
    expect(mask.cells[1]).toEqual({ x: 14, y: 6 });
    expect(mask.cells).toHaveLength(8);
    expect(mask.cells[mask.cells.length - 1]).toEqual({ x: 20, y: 0 });
  });

  it('mirrors when facing left', () => {
    const mask = stairGeometry({ x: 12.5 * PX, y: 7.5 * PX, dir: -1 });
    expect(mask.origin).toEqual({ x: 11, y: 7 });
    expect(mask.cells[1]).toEqual({ x: 10, y: 6 });
  });

  it('is stable: the same creature position always previews the same staircase', () => {
    const c = { x: 30.2 * PX, y: 5 * PX - 0.01, dir: 1 as const };
    expect(stairGeometry(c)).toEqual(stairGeometry(c));
  });
});

describe('S4: tunnel preview geometry', () => {
  it('basher enters one cell ahead at foot level and runs flat', () => {
    const mask = tunnelGeometry({ x: 12.5 * PX, y: 7.5 * PX, dir: 1 }, 'basher');
    expect(mask.origin).toEqual({ x: 13, y: 7 });
    // Body-height corridor: foot row and the row above, extending forward.
    const xs = new Set(mask.cells.map((c) => c.x));
    expect(xs.size).toBe(10);
    for (const cell of mask.cells) {
      expect(cell.y === 7 || cell.y === 6).toBe(true);
    }
  });

  it('miner enters one cell ahead and cuts diagonally downward', () => {
    const mask = tunnelGeometry({ x: 12.5 * PX, y: 7.5 * PX, dir: 1 }, 'miner');
    expect(mask.origin).toEqual({ x: 13, y: 7 });
    const first = mask.cells[0]!;
    const last = mask.cells[mask.cells.length - 1]!;
    expect(last.y).toBeGreaterThan(first.y);
    expect(last.x).toBeGreaterThan(first.x);
  });
});

describe('S4: demolition blast mask', () => {
  it('is a defined circle of cells around the creature', () => {
    const mask = blastMask({ x: 12.5 * PX, y: 7.5 * PX });
    expect(mask.origin).toEqual({ x: 12, y: 7 });
    // 5x5 grid minus the four corners outside the radius squared.
    expect(mask.cells).toHaveLength(21);
    const key = (c: CellCoord) => `${c.x},${c.y}`;
    const keys = new Set(mask.cells.map(key));
    expect(keys.has('12,7')).toBe(true); // center
    expect(keys.has('14,9')).toBe(false); // corner outside radius
    expect(keys.has('14,8')).toBe(true); // edge inside radius
  });

  it('is symmetric and independent of sub-cell position', () => {
    const a = blastMask({ x: 12.5 * PX, y: 7.5 * PX });
    const b = blastMask({ x: 12.1 * PX, y: 7.8 * PX });
    expect(a.cells).toEqual(b.cells);
    const dxs = a.cells.map((c) => c.x - a.origin.x).sort((m, n) => m - n);
    expect(dxs[0]).toBe(-dxs[dxs.length - 1]!);
  });
});

describe('S4: preview equals committed geometry', () => {
  it('applying the blast carves exactly the previewed mask cells and nothing more', () => {
    // Terrain with solid and soft ground around the blast site.
    const terrain = terrainFromRows([
      '%%%%%%%%%',
      '%%%%%%%%%',
      '%%%%%%%%%',
      '%%%%%%%%%',
      '#########',
      '#########',
      '#########',
      '#########',
    ]);
    const before = Array.from(terrain.cells);
    const creature = { x: 4.5 * PX, y: 3 * PX - 0.01 };
    const preview = blastMask(creature);

    const changed = applyBlastMask(terrain, creature);
    const changedKeys = new Set(changed.map((c) => `${c.x},${c.y}`));
    const previewKeys = new Set(preview.cells.map((c) => `${c.x},${c.y}`));

    // Every previewed cell within bounds is carved to empty...
    for (const cell of preview.cells) {
      expect(terrain.cells[cell.y * terrain.width + cell.x]).toBe(CELL_EMPTY);
    }
    // ...nothing outside the mask changed...
    for (let y = 0; y < terrain.height; y++) {
      for (let x = 0; x < terrain.width; x++) {
        const idx = y * terrain.width + x;
        if (!previewKeys.has(`${x},${y}`)) {
          expect(terrain.cells[idx]).toBe(before[idx]);
        }
      }
    }
    // ...and the changed set is exactly the in-bounds previewed non-empty cells.
    const inBounds = preview.cells.filter((c) => c.x < terrain.width && c.y < terrain.height);
    expect(changed.length).toBe(
      inBounds.filter((c) => before[c.y * terrain.width + c.x] !== CELL_EMPTY).length,
    );
    for (const cell of changed) {
      expect(
        before[cell.y * terrain.width + cell.x] === CELL_SOLID ||
          before[cell.y * terrain.width + cell.x] === CELL_SOFT,
      ).toBe(true);
    }
    expect(changedKeys.size).toBe(changed.length);
  });

  it('blast mask fits inside its declared radius', () => {
    const mask = blastMask({ x: 0, y: 0 }); // foot cell origin at 0,0
    for (const cell of mask.cells) {
      const dx = cell.x - mask.origin.x;
      const dy = cell.y - mask.origin.y;
      expect(dx * dx + dy * dy).toBeLessThanOrEqual(BLAST_RADIUS_SQ);
    }
  });
});
