import { describe, expect, it } from 'vitest';
import {
  terrainFromRows,
  carveRect,
  cellAt,
  CELL_EMPTY,
  CELL_SOLID,
  CELL_SOFT,
  CELL_HAZARD,
} from '../src/sim/terrain';

describe('terrain bitmap', () => {
  it('parses the authoring charset', () => {
    const t = terrainFromRows([' #%^ ']);
    expect(t.width).toBe(5);
    expect(t.height).toBe(1);
    expect(cellAt(t, 0, 0)).toBe(CELL_EMPTY);
    expect(cellAt(t, 1, 0)).toBe(CELL_SOLID);
    expect(cellAt(t, 2, 0)).toBe(CELL_SOFT);
    expect(cellAt(t, 3, 0)).toBe(CELL_HAZARD);
  });

  it('rejects unknown characters', () => {
    expect(() => terrainFromRows(['H'])).toThrow(/Unknown terrain char/);
  });

  it('carves only non-empty cells and reports exactly what changed', () => {
    const t = terrainFromRows(['###', '###', '###']);
    const changed = carveRect(t, 1, 1, 2, 2);
    expect(changed).toEqual([
      { x: 1, y: 1 },
      { x: 2, y: 1 },
      { x: 1, y: 2 },
      { x: 2, y: 2 },
    ]);
    expect(cellAt(t, 0, 0)).toBe(CELL_SOLID);
    expect(cellAt(t, 1, 1)).toBe(CELL_EMPTY);

    // Carving the same region again changes nothing.
    expect(carveRect(t, 1, 1, 2, 2)).toEqual([]);
  });

  it('clips carving to the map bounds', () => {
    const t = terrainFromRows(['##', '##']);
    expect(() => carveRect(t, 1, 1, 10, 10)).not.toThrow();
    expect(cellAt(t, 0, 0)).toBe(CELL_SOLID);
    expect(cellAt(t, 1, 1)).toBe(CELL_EMPTY);
  });

  it('treats soft terrain as diggable and solid as not', () => {
    const t = terrainFromRows(['#%']);
    expect(cellAt(t, 0, 0)).toBe(CELL_SOLID);
    expect(cellAt(t, 1, 0)).toBe(CELL_SOFT);
  });
});
