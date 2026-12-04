import type { SimCommands } from './controller';
import type { JobId } from './types';

/** One scripted player action: at sim `tick`, assign `job` to creature `creatureId`. */
export interface AutoPlayerAction {
  tick: number;
  creatureId: number;
  job: JobId;
}

/**
 * Executes a scripted solution through the sim command interface. This is the
 * stub the campaign PR replaces with real per-level solutions; the interface
 * and its use in tests are final.
 */
export function runAutoPlayer(
  sim: SimCommands,
  actions: AutoPlayerAction[],
  maxTicks: number,
): void {
  const pending = [...actions].sort((a, b) => a.tick - b.tick);
  let index = 0;

  while (index < pending.length && sim.state.tick < maxTicks) {
    const action = pending[index]!;
    if (sim.state.tick >= action.tick) {
      sim.assignJob(action.creatureId, action.job);
      index++;
      continue;
    }
    sim.step();
  }
}
