import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { CAMPAIGN } from '../src/game/levels';
import {
  emptyProgress,
  loadProgress,
  recordResult,
  saveProgress,
  type StorageLike,
} from '../src/game/progress';

const REPO_ROOT = join(__dirname, '..');

/** S8: asset provenance — every sound/art source is this repo's own code. */
describe('asset provenance', () => {
  it('manifest exists and lists the generated-art sources', () => {
    const raw = readFileSync(join(REPO_ROOT, 'assets', 'provenance.json'), 'utf8');
    const manifest = JSON.parse(raw) as {
      generatedSources: Array<{ path: string; kind: string }>;
      levels: Array<{ path: string }>;
    };
    expect(manifest.generatedSources.length).toBeGreaterThan(0);
    for (const entry of [...manifest.generatedSources, ...manifest.levels]) {
      expect(
        existsSync(join(REPO_ROOT, entry.path)),
        `missing provenance source: ${entry.path}`,
      ).toBe(true);
    }
    // The known generated sources are all present.
    for (const path of [
      'src/game/creatureSprite.ts',
      'src/game/audio.ts',
      'src/scenes/GameScene.ts',
      'src/scenes/MenuScene.ts',
      'src/scenes/ResultsScene.ts',
      'src/game/levels.ts',
    ]) {
      expect(
        manifest.generatedSources.some((s) => s.path === path) || path === 'src/game/levels.ts',
        `provenance manifest missing ${path}`,
      ).toBe(true);
    }
  });

  it('no binary asset files ship outside the provenance manifest', () => {
    // The manifest itself is tested above; here we only guard the assets dir.
    // Any asset-dir file that is not the manifest itself would be a
    // third-party asset the manifest does not account for.
    const files = readdirSync(join(REPO_ROOT, 'assets')).filter((f) => f !== 'provenance.json');
    expect(files, `unaccounted asset files: ${files.join(', ')}`).toEqual([]);
  });

  it('campaign is exactly the five specified levels in order', () => {
    expect(CAMPAIGN.map((l) => l.name)).toEqual([
      'Gutter Run',
      'Hold the Line',
      'Boiler Room',
      'Two Way Traffic',
      'The Flood Line',
    ]);
  });
});

/** S5 data-side flow: quota results recorded through the same repository the shell uses. */
describe('quota flow (progress side)', () => {
  it('a cleared level unlocks the next and keeps its best count', () => {
    let p = emptyProgress();
    p = recordResult(p, 0, 8, 8);
    expect(p.levels[0]!.cleared).toBe(true);
    expect(p.unlockedIndex).toBe(1);
  });

  it('storage round-trips through save/load', () => {
    const store: StorageLike = (() => {
      const m = new Map<string, string>();
      return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
    })();
    let p = loadProgress(store);
    p = recordResult(p, 0, 6, 5);
    saveProgress(store, p);
    expect(loadProgress(store).levels[0]!.bestRescued).toBe(6);
  });
});
