import { describe, expect, it } from 'vitest';
import { cyclePick, pickIdsAt } from '../src/sim/selection';
import type { Creature } from '../src/sim/types';

function creature(
  id: number,
  x: number,
  y: number,
  state: Creature['state'] = 'walking',
): Creature {
  return {
    id,
    x,
    y,
    dir: 1,
    state,
    vy: 0,
    fallStartY: y,
    job: null,
    climber: false,
    floater: false,
    jobTicks: 0,
    buildSteps: 0,
  };
}

describe('S4: creature picking', () => {
  it('picks the creature under the cursor inside its hitbox', () => {
    const creatures = [creature(1, 100, 100)];
    expect(pickIdsAt(creatures, 100, 95)).toEqual([1]);
    expect(pickIdsAt(creatures, 100, 88)).toEqual([1]); // above the head
    expect(pickIdsAt(creatures, 94, 100)).toEqual([1]); // hitbox edge
    expect(pickIdsAt(creatures, 93, 100)).toEqual([]); // outside horizontally
    expect(pickIdsAt(creatures, 100, 103)).toEqual([]); // below the foot
  });

  it('excludes dead and rescued creatures', () => {
    const creatures = [creature(1, 100, 100, 'dead'), creature(2, 100, 100, 'rescued')];
    expect(pickIdsAt(creatures, 100, 95)).toEqual([]);
  });

  it('is deterministic: array order never changes the cycle order', () => {
    const a = [creature(3, 100, 100), creature(1, 100, 100), creature(2, 100, 100)];
    const b = [creature(2, 100, 100), creature(3, 100, 100), creature(1, 100, 100)];
    expect(pickIdsAt(a, 100, 95)).toEqual([1, 2, 3]);
    expect(pickIdsAt(b, 100, 95)).toEqual([1, 2, 3]);
  });
});

describe('S4: click-cycling through overlapping creatures', () => {
  const stack = [3, 7, 9];

  it('starts at the lowest id and cycles ascending, wrapping around', () => {
    expect(cyclePick(stack, null)).toBe(3);
    expect(cyclePick(stack, 3)).toBe(7);
    expect(cyclePick(stack, 7)).toBe(9);
    expect(cyclePick(stack, 9)).toBe(3);
  });

  it('restarts the cycle when the previously picked creature left the stack', () => {
    expect(cyclePick(stack, 4)).toBe(3);
    expect(cyclePick([], null)).toBeNull();
    expect(cyclePick([5], null)).toBe(5);
  });

  it('cycles a packed stack through the sim command path', () => {
    // Three creatures packed at the same spot, inserted in arbitrary order —
    // repeated picks at the cursor must walk them in id order.
    const creatures = [creature(11, 40, 50), creature(4, 40, 50), creature(7, 40, 50)];
    const ids = pickIdsAt(creatures, 40, 45);
    const picks: Array<number | null> = [];
    let current: number | null = null;
    for (let i = 0; i < 3; i++) {
      current = cyclePick(ids, current);
      picks.push(current);
    }
    expect(picks).toEqual([4, 7, 11]);
  });
});
