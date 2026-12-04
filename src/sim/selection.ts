import { pickHalfWidthPx } from './previews';
import type { Creature } from './types';

/**
 * Deterministic creature picking (S4). Picking is a pure function of the
 * creature list and the cursor: the same stack under the cursor always
 * cycles in the same order (ascending creature id), independent of the
 * order creatures happen to sit in the sim's array.
 *
 * The selection hitbox is a generous box around the body: horizontally
 * centered on the foot, from above the head to just below the foot.
 */

/** Vertical extent of the pick box above/below the foot in px. */
const PICK_ABOVE_PX = 12;
const PICK_BELOW_PX = 2;

/** Ids of alive creatures whose pick box contains (px, py), ascending by id. */
export function pickIdsAt(creatures: Creature[], px: number, py: number): number[] {
  const halfW = pickHalfWidthPx();
  const ids: number[] = [];
  for (const c of creatures) {
    if (c.state === 'dead' || c.state === 'rescued') continue;
    if (
      px >= c.x - halfW &&
      px <= c.x + halfW &&
      py >= c.y - PICK_ABOVE_PX &&
      py <= c.y + PICK_BELOW_PX
    ) {
      ids.push(c.id);
    }
  }
  return ids.sort((a, b) => a - b);
}

/**
 * The next pick in the cycle for a stack of overlapping creatures. Passing
 * the currently highlighted id returns the following one (wrapping); passing
 * null selects the first. Pure: same inputs, same creature.
 */
export function cyclePick(stackIds: number[], currentId: number | null): number | null {
  if (stackIds.length === 0) return null;
  if (currentId === null) return stackIds[0]!;
  const index = stackIds.indexOf(currentId);
  if (index === -1) return stackIds[0]!;
  return stackIds[(index + 1) % stackIds.length]!;
}
