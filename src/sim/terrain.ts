/**
 * Terrain bitmap: one byte per cell, independent of any texture.
 *
 * Digging, blasting, and building edit this bitmap first; rendering mirrors it.
 * Cell encoding is part of the snapshot format — do not renumber.
 */
export const CELL_EMPTY = 0;
export const CELL_SOLID = 1;
export const CELL_SOFT = 2;
export const CELL_HAZARD = 3;

export type Cell = typeof CELL_EMPTY | typeof CELL_SOLID | typeof CELL_SOFT | typeof CELL_HAZARD;

export interface TerrainData {
  width: number;
  height: number;
  /** Row-major, length = width * height. */
  cells: Uint8Array;
}

export function createTerrain(width: number, height: number): TerrainData {
  return { width, height, cells: new Uint8Array(width * height) };
}

export function terrainFromRows(rows: string[]): TerrainData {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const terrain = createTerrain(width, height);
  for (let y = 0; y < height; y++) {
    const row = rows[y]!;
    if (row.length !== width) {
      throw new Error(`Terrain row ${y} has length ${row.length}, expected ${width}`);
    }
    for (let x = 0; x < width; x++) {
      terrain.cells[y * width + x] = charToCell(row[x]!);
    }
  }
  return terrain;
}

/** Level-authoring charset: space=empty, #=solid, %=soft, ^=hazard. */
export function charToCell(ch: string): Cell {
  switch (ch) {
    case '#':
      return CELL_SOLID;
    case '%':
      return CELL_SOFT;
    case '^':
      return CELL_HAZARD;
    case ' ':
      return CELL_EMPTY;
    default:
      throw new Error(`Unknown terrain char: ${JSON.stringify(ch)}`);
  }
}

export function cellAt(terrain: TerrainData, x: number, y: number): Cell | undefined {
  if (x < 0 || y < 0 || x >= terrain.width || y >= terrain.height) return undefined;
  return terrain.cells[y * terrain.width + x] as Cell | undefined;
}

export function setCell(terrain: TerrainData, x: number, y: number, cell: Cell): void {
  if (x < 0 || y < 0 || x >= terrain.width || y >= terrain.height) return;
  terrain.cells[y * terrain.width + x] = cell;
}

/** True when a creature can stand on top of this cell. */
export function isSupporting(cell: Cell | undefined): boolean {
  return cell === CELL_SOLID || cell === CELL_SOFT;
}

/** True when a creature entering this cell dies. */
export function isLethal(cell: Cell | undefined): boolean {
  return cell === CELL_HAZARD;
}

/** True when diggable by digger/basher/miner (job effects land in a later PR). */
export function isDiggable(cell: Cell | undefined): boolean {
  return cell === CELL_SOFT;
}

/**
 * Carve a rectangle to EMPTY. Returns the list of changed coordinates so the
 * renderer can redraw only the affected region.
 */
export function carveRect(
  terrain: TerrainData,
  x0: number,
  y0: number,
  w: number,
  h: number,
): Array<{ x: number; y: number }> {
  const changed: Array<{ x: number; y: number }> = [];
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (x < 0 || y < 0 || x >= terrain.width || y >= terrain.height) continue;
      const idx = y * terrain.width + x;
      if (terrain.cells[idx] !== CELL_EMPTY) {
        terrain.cells[idx] = CELL_EMPTY;
        changed.push({ x, y });
      }
    }
  }
  return changed;
}

export function cloneTerrain(terrain: TerrainData): TerrainData {
  return { width: terrain.width, height: terrain.height, cells: terrain.cells.slice() };
}
