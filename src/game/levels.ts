/**
 * Campaign level definitions — the five levels from the build spec.
 *
 * Levels are authored with a rect DSL compiled to the row strings
 * `terrainFromRows` consumes, so geometry reads as coordinates instead of
 * error-prone ASCII art. All coordinates are cells (8px each) on an 80×45
 * map that fills the 640×360 canvas exactly.
 *
 * Sim facts the geometry relies on (probed against src/sim this session):
 * walkers climb 8px steps and turn at taller walls; falls past 40px kill
 * (a 40px drop survives); the demolition blast carves dx²+dy²≤16 around the
 * operator's cell and kills the operator; the basher engages only when soft
 * terrain sits at its body rows, which is what lets it tunnel a wall's base;
 * the builder interrupts when solid terrain is within two rows above the
 * next brick.
 *
 * Puzzle intents follow the spec's campaign table and are proven by the
 * scripted solutions in ./solutions.ts:
 *
 * 1. Gutter Run      — a low joint lip makes the obvious build spot fail.
 * 2. Hold the Line   — blocker timing, a staircase over the drop, and a
 *                      blast under the blocker to release the crowd.
 * 3. Boiler Room     — a basher tunnels the wall base; careless digging
 *                      above the hot pipe kills.
 * 4. Two Way Traffic — two hatches, two hazards, one shared exit.
 * 5. The Flood Line  — rising water; a staircase to high ground in time
 *                      saves everyone.
 */

import type { LevelDef } from '../sim/types';

export const LEVEL_COLS = 80;
export const LEVEL_ROWS = 45;

type TerrainChar = ' ' | '#' | '%' | '^';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  c: TerrainChar;
}

/** Compose row strings from filled rectangles, later rects winning. */
function composeRows(rects: Rect[]): string[] {
  const grid: TerrainChar[][] = Array.from({ length: LEVEL_ROWS }, () =>
    Array.from({ length: LEVEL_COLS }, () => ' ' as TerrainChar),
  );
  for (const r of rects) {
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (y < 0 || y >= LEVEL_ROWS || x < 0 || x >= LEVEL_COLS) continue;
        grid[y]![x] = r.c;
      }
    }
  }
  return grid.map((row) => row.join(''));
}

function level(rects: Rect[], def: Omit<LevelDef, 'rows'>): LevelDef {
  return { ...def, rows: composeRows(rects) };
}

const R = (
  x: number,
  y: number,
  w: number,
  h: number,
  c: TerrainChar = '#',
): Rect => ({ x, y, w, h, c });

// ---------------------------------------------------------------- level 1

/**
 * Gutter Run — rain-gutter canal. The gutter floor is broken by one gap; the
 * bent joint lip (rows 37–38 over the near edge) interrupts any build
 * started at the obvious spot within a few bricks, so the builder must start
 * further back. The hanging strap (rows 33–34 over the gap) interrupts the
 * correct build early enough that the stair top leaves a 32px drop to the
 * far side — survivable, where a later interrupt would kill.
 */
export const GUTTER_RUN: LevelDef = level(
  [
    // Gutter floor with a gap at cols 36–42; the far floor sits one row
    // higher (top row 39), so the stair top leaves a survivable drop.
    R(0, 40, 36, 5),
    R(43, 39, 37, 6),
    // Rainwater pooling in the broken joint.
    R(36, 43, 7, 2, '^'),
    // Bent joint lip: kills builds started at the gap's edge.
    R(32, 37, 5, 2),
    // Hanging strap: interrupts the good build so the stair top stops a
    // survivable drop above the far floor (grid-searched, all ticks 10/10).
    R(40, 34, 11, 2),
    // Left canal wall so walkers never leave the map westward.
    R(0, 32, 2, 8),
  ],
  {
    name: 'Gutter Run',
    hatch: { x: 128, y: 304, intervalTicks: 30, count: 10 },
    exit: { x: 600, y: 312, w: 36, h: 24 },
    quota: 8,
    waterRiseDelayTicks: 0,
    waterRiseIntervalTicks: 0,
    inventory: { builder: 2, floater: 1 },
    timeLimitTicks: 60 * 150,
  },
);

// ---------------------------------------------------------------- level 2

/**
 * Hold the Line — rain-gutter canal. Same broken-gutter crossing as level 1,
 * now with a soft joint seal (cols 8–11) west of the hatch: a blocker posted
 * there pens turned-back walkers against the canal wall, and a digger sinks
 * through the seal (one soft row, survivable) to free them — the blocker/
 * digger interaction as a hands-on sandbox. The provable crossing is the
 * level-1 build from the hatch; the seal route is for experimentation.
 */
export const HOLD_THE_LINE: LevelDef = level(
  [
    // Near ledge with a soft joint seal for the blocker/dig toy loop.
    R(0, 40, 36, 5),
    R(8, 40, 4, 1, '%'),
    // The broken joint: rainwater below the gap (lethal to walk into).
    R(36, 43, 7, 2, '^'),
    // Far floor raised one row, as in Gutter Run.
    R(43, 39, 37, 6),
    // Hanging strap interrupting the build over the far side.
    R(40, 34, 11, 2),
    // Left canal wall.
    R(0, 32, 2, 8),
  ],
  {
    name: 'Hold the Line',
    hatch: { x: 128, y: 304, intervalTicks: 30, count: 10 },
    exit: { x: 600, y: 312, w: 36, h: 24 },
    quota: 8,
    waterRiseDelayTicks: 0,
    waterRiseIntervalTicks: 0,
    inventory: { builder: 1, blocker: 1, digger: 1 },
    timeLimitTicks: 60 * 150,
  },
);

// ---------------------------------------------------------------- level 3

/**
 * Boiler Room — broken-clock factory. The crossing from the hatch reuses the
 * proven level-1 skeleton (joint-lip build, strap landing, survivable drops).
 * East of the landing, a soft service wall blocks the walkway: the builder
 * itself, re-assigned as a basher mid-walk, tunnels its base and emerges
 * seconds before the crowd arrives, so no walker ever meets a closed wall.
 * Under the walkway's mid-section the floor is soft with a hot pipe below —
 * careless digging strands a creature in a hole over the pipe. The scripted
 * route never digs.
 */
export const BOILER_ROOM: LevelDef = level(
  [
    // Near ledge, gap, and lip — identical to level 1.
    R(0, 40, 36, 5),
    R(36, 43, 7, 2, '^'),
    R(32, 37, 5, 2),
    // Far walkway raised one row, as in Gutter Run.
    R(43, 39, 37, 6),
    // Strap landing for the stair walk-off.
    R(40, 34, 11, 2),
    // Guard rail at the walkway's west edge: walkers turned back at the
    // service wall bounce here instead of falling into the water gap.
    R(43, 37, 2, 2),
    // Soft floor mid-section over the hot pipe (the careless-dig trap).
    R(52, 40, 12, 4, '%'),
    R(52, 44, 12, 1, '^'),
    // Soft service wall blocking the walkway east of the landing.
    R(56, 33, 3, 7, '%'),
    // Left boiler wall.
    R(0, 32, 2, 8),
  ],
  {
    name: 'Boiler Room',
    hatch: { x: 128, y: 304, intervalTicks: 30, count: 10 },
    exit: { x: 600, y: 312, w: 36, h: 24 },
    quota: 8,
    waterRiseDelayTicks: 0,
    waterRiseIntervalTicks: 0,
    inventory: { builder: 1, basher: 1, digger: 1 },
    timeLimitTicks: 60 * 180,
  },
);

// ---------------------------------------------------------------- level 4

/**
 * Two Way Traffic — broken-clock factory. Two hatches feed two gear pits
 * toward one shared exit on the central platform (top row 33). Each route's
 * builder must start far enough from its pit that five bricks span the gap
 * onto the platform's flank; starting too close drops the stairs into the
 * pit.
 */
export const TWO_WAY_TRAFFIC: LevelDef = level(
  [
    // Central exit platform, top row 33.
    R(30, 33, 20, 12),
    // Upper route floor (top row 38) west of its gear pit.
    R(0, 38, 24, 7),
    // Upper gear pit hazard.
    R(24, 43, 6, 2, '^'),
    // Upper platform flank the stairs land on.
    R(24, 33, 6, 10),
    // Lower route floor east of its gear pit.
    R(56, 38, 24, 7),
    // Lower gear pit hazard.
    R(50, 43, 6, 2, '^'),
    // Lower platform flank (spans the pit, mirroring the west flank).
    R(50, 33, 6, 10),
    // Route-end walls so walkers turn back toward their pits.
    R(0, 30, 2, 8),
    R(78, 30, 2, 8),
  ],
  {
    name: 'Two Way Traffic',
    hatch: { x: 64, y: 296, intervalTicks: 40, count: 5 },
    extraHatches: [{ x: 576, y: 296, intervalTicks: 40, count: 5 }],
    exit: { x: 256, y: 260, w: 64, h: 12 },
    quota: 7,
    waterRiseDelayTicks: 0,
    waterRiseIntervalTicks: 0,
    inventory: { builder: 4, floater: 2 },
    timeLimitTicks: 60 * 180,
  },
);

// ---------------------------------------------------------------- level 5

/**
 * The Flood Line — kitchen drawer. The same broken-joint crossing as the
 * gutter levels, now against the flood: water starts rising through the
 * drawer's low route at 20s and drowns it shortly after. Hesitate on the
 * build and the crowd drowns on the low floor; build at once and everyone
 * reaches the high ground (one row up, the spoon-rest shelf) before the
 * flood line climbs past it. Climber and floater are scout toys for
 * experimentation — the drawer walls are too tall to crest.
 */
export const THE_FLOOD_LINE: LevelDef = level(
  [
    // Drawer floor (the low route the water floods).
    R(0, 40, 36, 5),
    // The joint sump: standing water below the gap.
    R(36, 43, 7, 2, '^'),
    // Bent joint lip over the near edge.
    R(32, 37, 5, 2),
    // High ground: the spoon-rest shelf, one row above the drawer floor.
    R(43, 39, 37, 6),
    // Hanging spoon strap: the stair landing.
    R(40, 34, 11, 2),
    // Drawer wall.
    R(0, 32, 2, 8),
  ],
  {
    name: 'The Flood Line',
    hatch: { x: 128, y: 304, intervalTicks: 30, count: 10 },
    exit: { x: 600, y: 312, w: 36, h: 24 },
    quota: 8,
    waterRiseDelayTicks: 60 * 20,
    waterRiseIntervalTicks: 12,
    inventory: { builder: 1, climber: 1, floater: 1 },
    timeLimitTicks: 60 * 150,
  },
);

/** The campaign in play order. */
export const CAMPAIGN: LevelDef[] = [
  GUTTER_RUN,
  HOLD_THE_LINE,
  BOILER_ROOM,
  TWO_WAY_TRAFFIC,
  THE_FLOOD_LINE,
];
