/** Tune harness: run each campaign solution and print the outcome. */
import { SOLUTIONS, evaluate } from '../src/game/solutions';

for (const sol of SOLUTIONS) {
  const r = evaluate(sol);
  console.log(
    `${sol.level.name.padEnd(16)} rescued=${r.rescued}/${sol.fullSave} quota=${r.quotaMet ? 'OK' : 'FAIL'} full=${r.fullSave ? 'OK' : 'FAIL'}`,
  );
}
