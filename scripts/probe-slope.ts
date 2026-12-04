import { SimController } from '../src/sim/controller';
import { cellAt, CELL_SOLID } from '../src/sim/terrain';
import { CELL_SIZE_PX } from '../src/sim/sim';
import { BUILD_MAX_STEPS } from '../src/sim/jobs';
import type { LevelDef } from '../src/sim/types';

// Flat soft floor: watch where each brick lands and where the builder stands.
const level: LevelDef = {
  name: 'slope-probe',
  rows: [
    '                    ',
    '                    ',
    '                    ',
    '                    ',
    '                    ',
    '                    ',
    '                    ',
    '                    ',
    '                    ',
    '%%%%%%%%%%%%%%%%%%%%',
    '%%%%%%%%%%%%%%%%%%%%',
  ],
  hatch: { x: 40, y: 60, intervalTicks: 30, count: 1 },
  exit: { x: 140, y: 60, w: 20, h: 16 },
  quota: 1,
  waterRiseDelayTicks: 0,
  waterRiseIntervalTicks: 0,
  inventory: { builder: 1 },
  timeLimitTicks: 60 * 10,
};

const sim = new SimController(level, 7);
sim.step();
let builder = sim.state.creatures[0]!;
while (builder.state === 'falling') {
  sim.step();
}
sim.assignJob(builder.id, 'builder');

let lastSteps = 0;
for (let t = 0; t < 300; t++) {
  sim.step();
  if (builder.buildSteps !== lastSteps) {
    lastSteps = builder.buildSteps;
    const cx = Math.floor(builder.x / CELL_SIZE_PX);
    const cy = Math.floor(builder.y / CELL_SIZE_PX);
    // Find the topmost solid cell in each nearby column.
    const cols: string[] = [];
    for (let col = cx - 2; col <= cx + 6; col++) {
      let top = '-';
      for (let row = 0; row < level.rows.length; row++) {
        if (cellAt(sim.state.terrain, col, row) === CELL_SOLID) {
          top = String(row);
          break;
        }
      }
      cols.push(`${col}:${top}`);
    }
    console.log(
      `brick ${lastSteps}: builder cell (${cx},${cy}) state=${builder.state} | solid tops: ${cols.join(' ')}`,
    );
  }
  if (builder.state !== 'building') break;
}
console.log('done, state:', builder.state, 'BUILD_MAX_STEPS =', BUILD_MAX_STEPS);
