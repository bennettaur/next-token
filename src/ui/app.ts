import type { Reward, Save } from '../game/progress';
import type { Rng } from '../game/rng';
import type { RoundResult } from '../game/round';
import type { Level } from '../game/types';
import type { Fx } from './fx';
import type { Sound } from './sound';

export interface Screen {
  el: HTMLElement;
  onKey?(event: KeyboardEvent): void;
  /** Called every animation frame with the seconds since the last one. */
  onFrame?(dt: number): void;
  dispose?(): void;
}

export interface App {
  save: Save;
  fx: Fx;
  sound: Sound;
  rng: Rng;
  show(screen: Screen): void;
  persist(): void;
}

export interface SessionEntry {
  level: Level;
  result: RoundResult;
  reward: Reward;
}

/** One sitting: a queue of requests played back to back. */
export interface Session {
  levels: Level[];
  index: number;
  entries: SessionEntry[];
  /** Model level when the session began, to report level-ups at the end. */
  startLevel: number;
}

export const GRADE_COLOR: Record<string, string> = {
  S: '#f0abfc',
  A: '#a3e635',
  B: '#5eead4',
  C: '#fbbf24',
  D: '#fb923c',
  F: '#fb7185',
};
