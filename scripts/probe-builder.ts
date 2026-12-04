import { SimController } from '../src/sim/controller';
import type { LevelDef } from '../src/sim/types';

/** Pad all rows to the longest row's length so hand-drawn maps stay even. */
function padRows(rows: string[]): string[] {
  const w = Math.max(...rows.map((r) => r.length));
  return rows.map((r) => r.padEnd(w));
}

// Probe geometry for Gutter Run: does a builder starting before the overhang
// carry stairs across the gap, and do walkers follow?

const level: LevelDef = {
  name: 'probe',
  rows: padRows([
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                                                                                                ',
    '                        ##################                                                      ',
    '                     ###########################                                                 ',
    '                                                                                                ',
    '                                                                                                ',
    '##############################                                                                  ',
    '##############################                                                                  ',
    '##############################                                                                  ',
    '##############################                                                                  ',
    '##############################                                                                  ',
    '##############################                                                                  ',
    '##############################                                                                  ',
    '##############################                                                                  ',
  ]),
  hatch: { x: 32, y: 288, intervalTicks: 30, count: 10 },
  exit: { x: 512, y: 288, w: 128, h: 32 },
  quota: 8,
  waterRiseDelayTicks: 0,
  waterRiseIntervalTicks: 0,
  inventory: { builder: 3 },
  timeLimitTicks: 60 * 120,
};

const sim = new SimController(level, 12345);
// Assign builder to creature 1 as soon as it lands (~tick 8).
for (let t = 0; t < 20; t++) sim.step();
console.log('creature 1 at tick 20:', JSON.stringify(sim.state.creatures[0]));
sim.assignJob(1, 'builder');

// Track stair top and creature positions.
for (let t = 0; t < 60 * 30; t++) {
  sim.step();
  if (t % 120 === 0) {
    const alive = sim.state.creatures.filter((c) => c.state !== 'dead' && c.state !== 'rescued');
    const b = sim.state.creatures.find((c) => c.id === 1);
    console.log(
      `t=${sim.state.tick} rescued=${sim.state.stats.rescued} lost=${sim.state.stats.lost} ` +
        `builder=${b ? `${b.state}@${Math.round(b.x)},${Math.round(b.y)}` : 'n/a'} alive=${alive.length}`,
    );
  }
}
console.log('final:', JSON.stringify(sim.state.stats));
