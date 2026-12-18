import { describe, expect, it } from 'vitest';
import { LEVELS } from '../src/content/levels';
import {
  buy,
  drawSession,
  modelLevel,
  newSave,
  roundConfig,
  SESSION_LENGTH,
  unlockedTier,
  UPGRADES,
} from '../src/game/progress';
import { mulberry32 } from '../src/game/rng';

describe('progress', () => {
  it('levels up as xp grows', () => {
    expect(modelLevel(0).level).toBe(1);
    expect(modelLevel(399).level).toBe(1);
    expect(modelLevel(400).level).toBe(2);
    expect(modelLevel(1200).level).toBe(3);
  });

  it('opens a tier every two levels, up to tier 5', () => {
    expect([1, 2, 4, 6, 8, 20].map(unlockedTier)).toEqual([1, 2, 3, 4, 5, 5]);
  });

  it('draws a session of distinct prompts from unlocked tiers, easiest first', () => {
    for (const modelLvl of [1, 2, 4, 6, 8]) {
      const session = drawSession(LEVELS, modelLvl, mulberry32(modelLvl));
      expect(session.length).toBe(SESSION_LENGTH);
      expect(new Set(session.map((l) => l.id)).size).toBe(SESSION_LENGTH);
      const tiers = session.map((l) => l.tier);
      expect(Math.max(...tiers)).toBeLessThanOrEqual(unlockedTier(modelLvl));
      expect(tiers).toEqual([...tiers].sort((a, b) => a - b));
    }
  });

  it('buys upgrades only when there are enough credits and levels left', () => {
    const save = newSave();
    const sampler = UPGRADES.find((u) => u.id === 'sampler')!;
    expect(buy(save, sampler)).toBe(false);
    save.credits = 1000;
    expect(buy(save, sampler)).toBe(true);
    expect(save.credits).toBe(400);
    expect(buy(save, sampler)).toBe(false);
  });

  it('turns upgrades into round settings', () => {
    const save = newSave();
    const base = roundConfig(save, LEVELS[0]);
    save.upgrades.ram = 2;
    save.upgrades.gpu = 1;
    const upgraded = roundConfig(save, LEVELS[0]);
    expect(upgraded.capacity).toBe(base.capacity + 4);
    expect(upgraded.timeMs).toBeGreaterThan(base.timeMs);
  });
});
