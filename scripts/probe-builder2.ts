import { SimController } from '../src/sim/controller';
import type { LevelDef } from '../src/sim/types';

/**
 * Probe 2: when the builder finishes on the high ledge, do followers walk up
 * the staircase? Geometry: left ground at row 40 (y=320), overhang block
 * rows 36-37 (y=288..303) spanning x=224.., gap at x=224..287, far side
 * ground at row 40 too.
 */
const rows: string[] = [];
for (let y = 0; y < 48; y++) {
  let row = '';
  if (y >= 40) row += '#'.repeat(30) + ' '.repeat(4); // left ground x=0..29 (px 0..239)
  else row += ' '.repeat(30) + ' ';
  // overhang ledge rows 36-37 starting x=34 (px 272)
  if (y === 36 || y === 37) row += ' '.repeat(4) + '#'.repeat(62);
  else row += ' '.repeat(66);
  row = row.slice(0, 96);
  rows.push(row);
}

const level: LevelDef = {
  name: 'probe2',
  rows,
  hatch: { x: 32, y: 288, intervalTicks: 30, count: 10 },
  exit: { x: 640, y: 288, w: 128, h: 32 },
  quota: 8,
  waterRiseDelayTicks: 0,
  waterRiseIntervalTicks: 0,
  inventory: { builder: 1 },
  timeLimitTicks: 60 * 120,
};

const sim = new SimController(level, 12345);
for (let t = 0; t < 20; t++) sim.step();
sim.assignJob(1, 'builder');

for (let t = 0; t < 60 * 40; t++) {
  sim.step();
  if (t % 300 === 0) {
    const b = sim.state.creatures.find((c) => c.id === 1);
    console.log(
      `t=${sim.state.tick} rescued=${sim.state.stats.rescued} lost=${sim.state.stats.lost} ` +
        `builder=${b ? `${b.state}@${Math.round(b.x)},${Math.round(b.y)}` : 'n/a'}`,
    );
  }
}
console.log('final:', JSON.stringify(sim.state.stats));
const positions = sim.state.creatures
  .filter((c) => c.state === 'walking')
  .map((c) => `${Math.round(c.x)},${Math.round(c.y)}`);
console.log('walkers:', positions.join(' '));
