import { type Rng, shuffle } from './rng';
import type { Level, NodeId } from './types';

export const LANES = 4;

export interface RoundConfig {
  /** Context slots. Loaded prompt words and thoughts each take one. */
  capacity: number;
  timeMs: number;
  /** Chance per beat that a good option is highlighted. */
  hintChance: number;
  toolCharges: number;
  /** Wrong tokens removed from each output step. */
  trimBad: number;
}

export type Phase = 'load' | 'think' | 'generate' | 'done';
export type Speed = 'perfect' | 'great' | 'good' | 'slow';
export type Grade = 'S' | 'A' | 'B' | 'C' | 'D' | 'F';
export type TokenQuality = 'best' | 'ok' | 'bad';

interface ContextEntry {
  label: string;
  node: NodeId | null;
  kind: 'seed' | 'filler' | 'thought' | 'tool';
}

interface ThinkOption {
  node: NodeId;
  label: string;
  hinted: boolean;
}

export interface GenOption {
  text: string;
  /** A locked option is the best token, hidden because its concepts are not in context. */
  quality: TokenQuality | 'locked';
  hinted: boolean;
}

export interface OutputToken {
  text: string;
  quality: TokenQuality | 'timeout';
}

export interface Outcome {
  kind: 'key' | 'related' | 'noise' | TokenQuality;
  speed: Speed;
  points: number;
  combo: number;
}

export interface RoundResult {
  output: OutputToken[];
  /** 0 to 1. A best token counts 1, a vague one 0.4, a wrong or missing one 0. */
  quality: number;
  grade: Grade;
  score: number;
  timeBonus: number;
  maxCombo: number;
  hallucinations: number;
  /** Concepts the answer needed that never made it into context. */
  missed: string[];
  /** Context entries that did nothing for the answer. */
  wasted: string[];
}

const SPEED_MULT: Record<Speed, number> = { perfect: 1.5, great: 1.2, good: 1, slow: 0.7 };
// Reaction time limits in ms for perfect, great and good. Output tokens take longer to read.
const THINK_SPEED_LIMITS_MS = [900, 1700, 3000];
const GEN_SPEED_LIMITS_MS = [1500, 2600, 4200];
const SPEEDS: Speed[] = ['perfect', 'great', 'good'];
// Thinking stops while this much time per answer step is still on the clock.
const RESERVE_PER_SLOT_MS = 1500;
const TIME_BONUS_PER_SEC = 15;

const POINTS = { key: 100, related: 50, noise: -50, best: 150, ok: 40, bad: -80 };
const QUALITY: Record<OutputToken['quality'], number> = { best: 1, ok: 0.4, bad: 0, timeout: 0 };

/** quality is 0 to 1, rounded to three decimals. */
export function gradeFor(quality: number, hallucinations: number): Grade {
  let grade: Grade = 'F';
  if (quality >= 0.999) grade = 'S';
  else if (quality >= 0.8) grade = 'A';
  else if (quality >= 0.6) grade = 'B';
  else if (quality >= 0.4) grade = 'C';
  else if (quality >= 0.2) grade = 'D';
  // A wrong fact costs more trust than a vague one, so it caps the grade.
  if (hallucinations > 0 && (grade === 'S' || grade === 'A')) grade = 'B';
  return grade;
}

/** One request, from reading the prompt to the last output token. No DOM, so it can be tested. */
export class Round {
  phase: Phase = 'load';
  /** Bumped on every state change so the UI knows when to redraw. */
  rev = 0;
  loaded: number[] = [];
  context: ContextEntry[] = [];
  active = new Set<NodeId>();
  thinkOptions: (ThinkOption | null)[] = [];
  genOptions: (GenOption | null)[] = [];
  output: OutputToken[] = [];
  score = 0;
  combo = 0;
  maxCombo = 0;
  timeLeft: number;
  toolsLeft: number;
  private beatMs = 0;

  constructor(
    readonly level: Level,
    readonly cfg: RoundConfig,
    private rng: Rng,
  ) {
    this.timeLeft = cfg.timeMs;
    this.toolsLeft = cfg.toolCharges;
  }

  get used(): number {
    if (this.phase === 'load') return this.loaded.length;
    return this.context.filter((e) => e.kind !== 'tool').length;
  }

  get reserveMs(): number {
    return this.level.answer.length * RESERVE_PER_SLOT_MS;
  }

  toggleToken(index: number): void {
    if (this.phase !== 'load' || !this.level.prompt[index]) return;
    const at = this.loaded.indexOf(index);
    if (at >= 0) this.loaded.splice(at, 1);
    // One slot always stays free, so there is room for at least one thought.
    else if (this.loaded.length < this.cfg.capacity - 1) this.loaded.push(index);
    else return;
    this.rev++;
  }

  startThinking(): void {
    if (this.phase !== 'load' || this.loaded.length === 0) return;
    this.commitLoaded();
    this.phase = 'think';
    this.dealThink();
  }

  pickThought(lane: number): Outcome | null {
    const option = this.phase === 'think' ? this.thinkOptions[lane] : null;
    if (!option) return null;
    const node = this.level.nodes[option.node];
    this.context.push({ label: node.label, node: node.id, kind: 'thought' });
    this.active.add(node.id);
    const kind = node.rel === 2 ? 'key' : node.rel === 1 ? 'related' : 'noise';
    const outcome = this.settle(kind, THINK_SPEED_LIMITS_MS);
    this.dealThink();
    return outcome;
  }

  /** Search tool: pulls the most useful missing concept into context without using a slot. */
  useTool(): string | null {
    if (this.phase !== 'think' || this.toolsLeft <= 0) return null;
    const missing = this.neededNodes().filter((id) => !this.active.has(id));
    if (missing.length === 0) return null;
    const frontier = new Set(this.frontier());
    const id = missing.find((m) => frontier.has(m)) ?? missing[0];
    const node = this.level.nodes[id];
    this.toolsLeft--;
    this.context.push({ label: node.label, node: id, kind: 'tool' });
    this.active.add(id);
    // Searching must not reset the reaction timer, or it would double as a free speed bonus.
    const elapsed = this.beatMs;
    this.dealThink();
    if (this.phase === 'think') this.beatMs = elapsed;
    return node.label;
  }

  stopThinking(): void {
    if (this.phase === 'think') this.startGenerating();
  }

  pickToken(lane: number): Outcome | null {
    const option = this.phase === 'generate' ? this.genOptions[lane] : null;
    if (!option || option.quality === 'locked') return null;
    this.output.push({ text: option.text, quality: option.quality });
    const outcome = this.settle(option.quality, GEN_SPEED_LIMITS_MS);
    if (this.output.length >= this.level.answer.length) this.finish();
    else this.dealGenerate();
    return outcome;
  }

  tick(dtMs: number): void {
    if (this.phase === 'done') return;
    this.timeLeft = Math.max(0, this.timeLeft - dtMs);
    this.beatMs += dtMs;
    if (this.phase === 'load' && this.timeLeft <= this.reserveMs) {
      this.commitLoaded();
      this.startGenerating();
    } else if (this.phase === 'think' && this.timeLeft <= this.reserveMs) {
      this.startGenerating();
    } else if (this.phase === 'generate' && this.timeLeft <= 0) {
      while (this.output.length < this.level.answer.length) {
        this.output.push({ text: '[timeout]', quality: 'timeout' });
      }
      this.finish();
    }
  }

  result(): RoundResult {
    const slots = this.level.answer;
    const total = this.output.reduce((sum, t) => sum + QUALITY[t.quality], 0);
    // Rounded so float error cannot push an answer just under a grade boundary.
    const quality = Math.round((total / slots.length) * 1000) / 1000;
    const hallucinations = this.output.filter((t) => t.quality === 'bad').length;
    const grade = gradeFor(quality, hallucinations);
    const earnsBonus = grade === 'S' || grade === 'A' || grade === 'B';
    const timeBonus = earnsBonus ? Math.floor(this.timeLeft / 1000) * TIME_BONUS_PER_SEC : 0;
    const missed = new Set<string>();
    slots.forEach((slot, i) => {
      if (this.output[i]?.quality === 'best') return;
      for (const id of slot.needs) {
        if (!this.active.has(id)) missed.add(this.level.nodes[id].label);
      }
    });
    const wasted = this.context
      .filter((e) => e.node === null || this.level.nodes[e.node].rel === 0)
      .map((e) => e.label);
    return {
      output: this.output,
      quality,
      grade,
      score: this.score + timeBonus,
      timeBonus,
      maxCombo: this.maxCombo,
      hallucinations,
      missed: [...missed],
      wasted,
    };
  }

  /** Concepts one association away from what is already in context. */
  frontier(): NodeId[] {
    const out = new Set<NodeId>();
    for (const id of this.active) {
      for (const link of this.level.nodes[id].links) {
        if (!this.active.has(link)) out.add(link);
      }
    }
    return [...out];
  }

  private neededNodes(): NodeId[] {
    return [...new Set(this.level.answer.flatMap((slot) => slot.needs))];
  }

  private commitLoaded(): void {
    for (const index of this.loaded) {
      const token = this.level.prompt[index];
      const fresh = token.seed !== undefined && !this.active.has(token.seed);
      if (fresh) {
        const node = this.level.nodes[token.seed!];
        this.context.push({ label: node.label, node: node.id, kind: 'seed' });
        this.active.add(node.id);
      } else {
        this.context.push({ label: token.text, node: null, kind: 'filler' });
      }
    }
  }

  private dealThink(): void {
    this.rev++;
    this.beatMs = 0;
    const frontier = this.frontier();
    if (this.used >= this.cfg.capacity || frontier.length === 0) {
      this.startGenerating();
      return;
    }
    const rel = (id: NodeId) => this.level.nodes[id].rel;
    const pool = shuffle(this.rng, frontier);
    // Always offer one on-topic option when there is one, so a beat is never unwinnable.
    const good = pool.find((id) => rel(id) > 0);
    const rest = pool.filter((id) => id !== good);
    const chosen = shuffle(this.rng, [...(good ? [good] : []), ...rest].slice(0, LANES));
    const hintTarget =
      this.rng() < this.cfg.hintChance
        ? (chosen.find((id) => rel(id) === 2) ?? chosen.find((id) => rel(id) === 1))
        : undefined;
    this.thinkOptions = Array.from({ length: LANES }, (_, lane) => {
      const id = chosen[lane];
      if (!id) return null;
      return { node: id, label: this.level.nodes[id].label, hinted: id === hintTarget };
    });
  }

  private startGenerating(): void {
    this.phase = 'generate';
    this.thinkOptions = [];
    this.dealGenerate();
  }

  private dealGenerate(): void {
    this.rev++;
    this.beatMs = 0;
    const slot = this.level.answer[this.output.length];
    const unlocked = slot.needs.every((id) => this.active.has(id));
    // Output hints are rarer than thinking hints: the answer itself should take some reading.
    const hinted = unlocked && this.rng() < this.cfg.hintChance * 0.6;
    const bad = shuffle(this.rng, slot.bad).slice(0, Math.max(1, 2 - this.cfg.trimBad));
    const options: GenOption[] = [
      { text: slot.best, quality: unlocked ? 'best' : 'locked', hinted },
      { text: slot.ok, quality: 'ok', hinted: false },
      ...bad.map((text): GenOption => ({ text, quality: 'bad', hinted: false })),
    ];
    const lanes = shuffle(this.rng, options);
    this.genOptions = Array.from({ length: LANES }, (_, lane) => lanes[lane] ?? null);
  }

  private settle(kind: Outcome['kind'], limitsMs: number[]): Outcome {
    const speed = SPEEDS[limitsMs.findIndex((limit) => this.beatMs <= limit)] ?? 'slow';
    let points = POINTS[kind];
    if (kind === 'noise' || kind === 'bad') {
      this.combo = 0;
    } else if (kind !== 'ok') {
      // A vague token skips this branch: it neither grows nor breaks the combo, and earns flat points.
      this.combo++;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      const comboMult = Math.min(1 + this.combo * 0.1, 3);
      points = Math.round(points * comboMult * SPEED_MULT[speed]);
    }
    this.score = Math.max(0, this.score + points);
    return { kind, speed, points, combo: this.combo };
  }

  private finish(): void {
    this.phase = 'done';
    this.genOptions = [];
    this.rev++;
  }
}
