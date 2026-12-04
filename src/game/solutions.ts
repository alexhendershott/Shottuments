/**
 * Campaign solutions — scripted auto-player solutions for the five campaign
 * levels. Each solution is a sequence of (tick, creatureId, job) actions
 * executed through the sim command interface, plus an outcome assertion.
 *
 * A level whose scripted solution does not meet its quota does not ship (S6).
 */

import { SimController } from '../sim/controller';
import { runAutoPlayer, type AutoPlayerAction } from '../sim/autoPlayer';
import type { LevelDef } from '../sim/types';
import { BOILER_ROOM, GUTTER_RUN, HOLD_THE_LINE, THE_FLOOD_LINE, TWO_WAY_TRAFFIC } from './levels';

/** Solution for one level: the script plus what it must achieve. */
export interface LevelSolution {
  level: LevelDef;
  /** Guaranteed-save script: rescues at least the quota, ideally all. */
  actions: AutoPlayerAction[];
  /** Extra sim ticks past the last action before declaring the level done. */
  tailTicks: number;
  /** Required minimum rescue count (the quota). */
  quota: number;
  /** Required rescue count for the 100% save. */
  fullSave: number;
}

/**
 * Gutter Run — full save. Assign the builder as soon as creature 1 lands;
 * the stairs start west of the joint lip so the strap above the far side
 * interrupts the build right after it clears the raised far section.
 */
const GUTTER_RUN_SOLUTION: LevelSolution = {
  level: GUTTER_RUN,
  actions: [{ tick: 12, creatureId: 1, job: 'builder' }],
  tailTicks: 60 * 60,
  quota: 8,
  fullSave: 10,
};

/**
 * Hold the Line — full save. The proven crossing is the level-1 build from
 * the hatch (the sim is deterministic and followers climb behind the
 * builder); the blocker/digger seal sandbox west of the hatch is the
 * hands-on route the brief's job interactions describe, left for human
 * experimentation with the extra inventory.
 */
const HOLD_THE_LINE_SOLUTION: LevelSolution = {
  level: HOLD_THE_LINE,
  actions: [{ tick: 12, creatureId: 1, job: 'builder' }],
  tailTicks: 60 * 60,
  quota: 8,
  fullSave: 10,
};

/**
 * Boiler Room — full save. The crossing is the proven level-1 build; the
 * scout then re-arms as a basher mid-walk and tunnels the soft service wall
 * just ahead of the crowd. The soft pipe-trap floor is the level's care
 * lesson: dig there and you strand a creature over the hot pipe.
 */
const BOILER_ROOM_SOLUTION: LevelSolution = {
  level: BOILER_ROOM,
  actions: [
    { tick: 12, creatureId: 1, job: 'builder' },
    { tick: 620, creatureId: 1, job: 'basher' },
  ],
  tailTicks: 60 * 60,
  quota: 8,
  fullSave: 10,
};

/**
 * Two Way Traffic — full save. Each route's builder is assigned while it
 * walks toward its gear pit: west's from the hatch (tick 12), east's on its
 * westward return from the map edge, inside the launch window (x 508–532)
 * where the finished ramp tops out level with the lower platform flank.
 * A build launched too early (while walking east) or too late (too close to
 * the pit) overshoots and the east crowd dies in its pit.
 */
const TWO_WAY_TRAFFIC_SOLUTION: LevelSolution = {
  level: TWO_WAY_TRAFFIC,
  actions: [
    { tick: 12, creatureId: 1, job: 'builder' },
    { tick: 370, creatureId: 6, job: 'builder' },
  ],
  tailTicks: 60 * 60,
  quota: 7,
  fullSave: 10,
};

/**
 * The Flood Line — full save. The proven level-1 build, now against the
 * flood: water rises from tick 1200 and drowns the low drawer floor before
 * tick 1681; the instant build has everyone onto the spoon-rest shelf by
 * tick ~1262. A climber/floater scout pair is in inventory for free
 * exploration but the shelf route is the only line the flood respects.
 */
const THE_FLOOD_LINE_SOLUTION: LevelSolution = {
  level: THE_FLOOD_LINE,
  actions: [{ tick: 12, creatureId: 1, job: 'builder' }],
  tailTicks: 60 * 60,
  quota: 8,
  fullSave: 10,
};

/** All five solutions in campaign order. */
export const SOLUTIONS: LevelSolution[] = [
  GUTTER_RUN_SOLUTION,
  HOLD_THE_LINE_SOLUTION,
  BOILER_ROOM_SOLUTION,
  TWO_WAY_TRAFFIC_SOLUTION,
  THE_FLOOD_LINE_SOLUTION,
];

/** Run one solution headless and report the outcome (used by tests + tuning). */
export function evaluate(solution: LevelSolution): {
  rescued: number;
  lost: number;
  quotaMet: boolean;
  fullSave: boolean;
  ticksUsed: number;
  /** Sim tick of the last rescue — when the level was actually won. */
  lastRescueTick: number;
} {
  const sim = new SimController(solution.level, 0x9e3779b9);
  runAutoPlayer(sim, solution.actions, solution.level.timeLimitTicks);
  // Let the level play out to its conclusion after the last action.
  const end = solution.level.timeLimitTicks;
  let lastRescueTick = 0;
  let lastRescued = 0;
  while (sim.state.tick < end) {
    sim.step();
    if (sim.state.stats.rescued > lastRescued) {
      lastRescued = sim.state.stats.rescued;
      lastRescueTick = sim.state.tick;
    }
  }
  const st = sim.state.stats;
  return {
    rescued: st.rescued,
    lost: st.lost,
    quotaMet: st.rescued >= solution.quota,
    fullSave: st.rescued >= solution.fullSave,
    ticksUsed: sim.state.tick,
    lastRescueTick,
  };
}
