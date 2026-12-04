# Lemmings 2026

An original browser puzzle game in the classic Lemmings mold: eight jobs, full-state
rewind, five campaign levels. Phaser 3 + Vite + TypeScript, with a framework-free
simulation the app owns.

## Controls

| Input              | Action                                                                      |
| ------------------ | --------------------------------------------------------------------------- |
| Space              | Pause / resume (job assignment, selection, previews stay live while paused) |
| . (period)         | Single-step: advance exactly one sim tick                                   |
| F                  | Cycle speed 1x → 2x → 4x                                                    |
| Drag the scrub bar | Rewind to any snapshot in the ring buffer                                   |
| Click a creature   | Select it (repeated clicks on a stack cycle through overlaps)               |
| 1–8 or HUD buttons | Arm a job; click the selected creature again to commit                      |
| Esc                | Clear selection / disarm job                                                |
| R                  | Instant restart — one keypress, no menus                                    |

The HUD shows per-job supplies, quota progress, the sim clock, speed, and pause state.

## Rewind

Every 60 ticks and on every job assignment, the sim serializes its complete state
(terrain bitmap, creatures, spawner queue, water level, level timer, inventory, RNG,
stats) into a bounded ring buffer (300 snapshots ≈ 5 minutes of game time at 60 Hz).

**Rewind future semantics: discard.** After rewinding, snapshots newer than the
restored tick are dropped; the abandoned timeline is not retained or re-simulated.
Advancing again writes a fresh timeline over the ring. This is the spec's either/or
choice — chosen because re-simulate-forward would double ring memory and risk stale
snapshots resurfacing as rewind targets. Enforced by `SnapshotRing.truncateAfter`.

## Development

```sh
npm ci
npm run dev      # vite dev server
npm test         # vitest (simulation, headless)
npm run lint     # eslint
npm run typecheck
npm run build
```

All gameplay mutations flow through the sim command interface
(`src/sim/controller.ts`) — input, tests, and the scripted auto-player share one
entry point, which is what keeps rewind drift-free and levels provable by script.
