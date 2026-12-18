import { type Rng } from './rng';
import type { Grade, RoundConfig, RoundResult } from './round';
import { type Level, MAX_TIER } from './types';

// Upper bound for saved counters, so a corrupt save cannot stall the level calculation.
const MAX_SAVED_NUMBER = 1e9;

export type UpgradeId = 'ram' | 'gpu' | 'experts' | 'tools' | 'sampler' | 'finetune';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  /** What the upgrade stands for in a real model. */
  concept: string;
  /** Cost of each level, in credits. */
  costs: number[];
  describe(level: number): string;
}

export const BASE_CONTEXT = 7;
const CONTEXT_PER_RAM = 2;
const TIME_PER_GPU = 0.12;
const HINT_PER_EXPERT = 0.15;
const CREDITS_PER_FINETUNE = 0.1;
export const SESSION_LENGTH = 5;

export const UPGRADES: UpgradeDef[] = [
  {
    id: 'ram',
    name: 'RAM',
    concept: 'Context window: how many tokens a model can hold in view at once.',
    costs: [150, 300, 500, 800, 1200],
    describe: (l) => BASE_CONTEXT + CONTEXT_PER_RAM * l + ' context slots',
  },
  {
    id: 'gpu',
    name: 'GPU',
    concept: 'Faster hardware produces more tokens per second.',
    costs: [120, 250, 450, 700],
    describe: (l) => '+' + Math.round(l * TIME_PER_GPU * 100) + '% time',
  },
  {
    id: 'experts',
    name: 'Expert heads',
    concept: 'Attention heads specialise in spotting which tokens matter.',
    costs: [200, 400, 700, 1000],
    describe: (l) => Math.round(l * HINT_PER_EXPERT * 100) + '% hint chance',
  },
  {
    id: 'tools',
    name: 'Tool calls',
    concept: 'A model can call tools such as search to pull facts into context.',
    costs: [250, 600, 1100],
    describe: (l) => l + ' search() per request',
  },
  {
    id: 'sampler',
    name: 'Top-k sampler',
    concept: 'Sampling settings cut unlikely tokens before one is picked.',
    costs: [600],
    describe: (l) => (l > 0 ? 'cuts 1 wrong token per step' : 'off'),
  },
  {
    id: 'finetune',
    name: 'Fine-tuning',
    concept: 'Extra training on good examples makes good answers pay off more.',
    costs: [200, 400, 700, 1000],
    describe: (l) => '+' + Math.round(l * CREDITS_PER_FINETUNE * 100) + '% credits',
  },
];

export interface Save {
  version: 1;
  credits: number;
  xp: number;
  upgrades: Record<UpgradeId, number>;
  sessions: number;
  muted: boolean;
}

const SAVE_KEY = 'next-token-save-v1';

export function newSave(): Save {
  return {
    version: 1,
    credits: 0,
    xp: 0,
    upgrades: { ram: 0, gpu: 0, experts: 0, tools: 0, sampler: 0, finetune: 0 },
    sessions: 0,
    muted: false,
  };
}

function wholeNumber(value: unknown, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(0, Math.floor(value)));
}

/** Reads the save, keeping only values that are valid. Anything else falls back to a fresh save's value. */
export function loadSave(): Save {
  const save = newSave();
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<Save> | null) : null;
    if (!parsed || parsed.version !== 1) return save;
    save.credits = wholeNumber(parsed.credits, MAX_SAVED_NUMBER);
    save.xp = wholeNumber(parsed.xp, MAX_SAVED_NUMBER);
    save.sessions = wholeNumber(parsed.sessions, MAX_SAVED_NUMBER);
    save.muted = parsed.muted === true;
    for (const def of UPGRADES) {
      save.upgrades[def.id] = wholeNumber(parsed.upgrades?.[def.id], def.costs.length);
    }
  } catch {
    // Unreadable storage or broken JSON: start fresh.
  }
  return save;
}

export function storeSave(save: Save): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {
    // Private browsing can block storage. The game still works, it just forgets.
  }
}

export function nextCost(save: Save, def: UpgradeDef): number | null {
  return def.costs[save.upgrades[def.id]] ?? null;
}

export function buy(save: Save, def: UpgradeDef): boolean {
  const cost = nextCost(save, def);
  if (cost === null || save.credits < cost) return false;
  save.credits -= cost;
  save.upgrades[def.id]++;
  return true;
}

export function xpForLevel(level: number): number {
  return 200 * (level - 1) * level;
}

export function modelLevel(xp: number): { level: number; floor: number; next: number } {
  let level = 1;
  while (xp >= xpForLevel(level + 1)) level++;
  return { level, floor: xpForLevel(level), next: xpForLevel(level + 1) };
}

/** A new prompt tier opens every two model levels. */
export function unlockedTier(level: number): number {
  return Math.min(MAX_TIER, 1 + Math.floor(level / 2));
}

/** Seconds a skilled player needs: reading the prompt, finding the concepts, writing the answer. */
function parSeconds(level: Level): number {
  const needed = new Set(level.answer.flatMap((slot) => slot.needs)).size;
  return 12 + 0.45 * level.prompt.length + 3.2 * level.answer.length + 1.3 * needed;
}

export function roundConfig(save: Save, level: Level): RoundConfig {
  const u = save.upgrades;
  return {
    capacity: BASE_CONTEXT + CONTEXT_PER_RAM * u.ram,
    timeMs: Math.round(parSeconds(level) * (1 + TIME_PER_GPU * u.gpu) * 1000),
    hintChance: HINT_PER_EXPERT * u.experts,
    toolCharges: u.tools,
    trimBad: u.sampler,
  };
}

/** Picks the prompts for one session, easiest first, leaning toward the newest unlocked tiers. */
export function drawSession(levels: Level[], modelLvl: number, rng: Rng): Level[] {
  const top = unlockedTier(modelLvl);
  const pool = levels.filter((l) => l.tier <= top);
  const weight = (l: Level) => (l.tier === top ? 3 : l.tier === top - 1 ? 2 : 0.75);
  const picked: Level[] = [];
  while (picked.length < SESSION_LENGTH && pool.length > 0) {
    let roll = rng() * pool.reduce((sum, l) => sum + weight(l), 0);
    let at = pool.findIndex((l) => (roll -= weight(l)) < 0);
    if (at < 0) at = pool.length - 1;
    picked.push(...pool.splice(at, 1));
  }
  return picked.sort((a, b) => a.tier - b.tier);
}

const GRADE_MULT: Record<Grade, number> = { S: 1.5, A: 1.2, B: 1, C: 0.7, D: 0.4, F: 0.2 };

export interface Reward {
  credits: number;
  xp: number;
}

export function rewardFor(result: RoundResult, save: Save): Reward {
  const bonus = 1 + CREDITS_PER_FINETUNE * save.upgrades.finetune;
  return {
    credits: Math.max(5, Math.round((result.score / 20) * GRADE_MULT[result.grade] * bonus)),
    xp: Math.round(result.score / 10),
  };
}

export function applyReward(save: Save, reward: Reward): void {
  save.credits += reward.credits;
  save.xp += reward.xp;
}
