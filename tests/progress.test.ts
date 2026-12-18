import { afterEach, describe, expect, it, vi } from 'vitest';
import { LEVELS } from '../src/content/levels';
import {
  applyReward,
  buy,
  drawSession,
  loadSave,
  modelLevel,
  newSave,
  rewardFor,
  roundConfig,
  SESSION_LENGTH,
  unlockedTier,
  UPGRADES,
} from '../src/game/progress';
import { mulberry32 } from '../src/game/rng';
import type { RoundResult } from '../src/game/round';

const resultWith = (over: Partial<RoundResult>): RoundResult => ({
  output: [],
  quality: 1,
  grade: 'S',
  score: 2000,
  timeBonus: 0,
  maxCombo: 0,
  hallucinations: 0,
  missed: [],
  wasted: [],
  ...over,
});

describe('rewards', () => {
  it('pays more for better grades and for fine-tuning', () => {
    const save = newSave();
    expect(rewardFor(resultWith({ grade: 'S' }), save)).toEqual({ credits: 150, xp: 200 });
    expect(rewardFor(resultWith({ grade: 'B' }), save).credits).toBe(100);
    save.upgrades.finetune = 2;
    expect(rewardFor(resultWith({ grade: 'B' }), save).credits).toBe(120);
  });

  it('never pays less than 5 credits', () => {
    expect(rewardFor(resultWith({ grade: 'F', score: 0 }), newSave()).credits).toBe(5);
  });

  it('adds the reward to the save', () => {
    const save = newSave();
    applyReward(save, { credits: 150, xp: 200 });
    expect(save).toMatchObject({ credits: 150, xp: 200 });
  });
});

describe('loadSave', () => {
  const stored = (raw: string | null) => vi.stubGlobal('localStorage', { getItem: () => raw, setItem: () => {} });
  afterEach(() => vi.unstubAllGlobals());

  it('starts fresh when nothing is stored or the data is broken', () => {
    stored(null);
    expect(loadSave()).toEqual(newSave());
    stored('{not json');
    expect(loadSave()).toEqual(newSave());
    stored('{"version":99,"credits":5}');
    expect(loadSave()).toEqual(newSave());
  });

  it('keeps valid values and drops invalid ones', () => {
    stored(JSON.stringify({ version: 1, credits: 320, xp: 1e300, sessions: 'many', upgrades: { ram: 2, gpu: 99, tools: -1 } }));
    const save = loadSave();
    expect(save.credits).toBe(320);
    expect(save.sessions).toBe(0);
    expect(save.upgrades).toMatchObject({ ram: 2, gpu: 4, tools: 0, experts: 0 });
    // A huge xp value must still give a level without stalling.
    expect(modelLevel(save.xp).level).toBeGreaterThan(1);
  });
});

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
