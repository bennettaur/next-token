import { describe, expect, it } from 'vitest';
import { level } from '../src/content/build';
import { mulberry32 } from '../src/game/rng';
import { gradeFor, Round, type RoundConfig } from '../src/game/round';

const tiny = level(
  'tiny',
  1,
  'Test',
  'Why is the {sky} {blue}?',
  {
    sky: ['sky', 1, 'sunlight clouds'],
    blue: ['blue', 1, 'wavelength'],
    sunlight: ['sunlight', 2],
    wavelength: ['wavelength', 2],
    clouds: ['clouds', 0],
  },
  [
    ['Sunlight', 'sunlight', 'Light', 'Moonlight', 'Seawater'],
    ['is blue.', 'wavelength', 'is nice.', 'is red.', 'is wet.'],
  ],
);

const cfg: RoundConfig = { capacity: 4, timeMs: 30000, hintChance: 0, toolCharges: 0, trimBad: 0 };
const start = (over: Partial<RoundConfig> = {}) => new Round(tiny, { ...cfg, ...over }, mulberry32(1));

function think(round: Round, node: string) {
  const lane = round.thinkOptions.findIndex((o) => o?.node === node);
  expect(lane, node + ' should be offered').toBeGreaterThanOrEqual(0);
  return round.pickThought(lane)!;
}

function say(round: Round, quality: string) {
  const lane = round.genOptions.findIndex((o) => o?.quality === quality);
  expect(lane, quality + ' should be offered').toBeGreaterThanOrEqual(0);
  return round.pickToken(lane);
}

describe('Round', () => {
  it('loads prompt words up to the context size', () => {
    const round = start({ capacity: 2 });
    round.toggleToken(0);
    round.toggleToken(3);
    round.toggleToken(4);
    expect(round.loaded).toEqual([0, 3]);
    round.toggleToken(0);
    expect(round.loaded).toEqual([3]);
  });

  it('needs at least one loaded word before thinking', () => {
    const round = start();
    round.startThinking();
    expect(round.phase).toBe('load');
  });

  it('plays a perfect round', () => {
    const round = start();
    round.toggleToken(3);
    round.toggleToken(4);
    round.startThinking();
    expect(round.phase).toBe('think');
    expect(think(round, 'sunlight').kind).toBe('key');
    // The fourth context slot fills, so thinking ends by itself.
    expect(think(round, 'wavelength').combo).toBe(2);
    expect(round.phase).toBe('generate');
    say(round, 'best');
    say(round, 'best');
    expect(round.phase).toBe('done');
    const result = round.result();
    expect(result.grade).toBe('S');
    expect(result.output.map((t) => t.text).join(' ')).toBe('Sunlight is blue.');
    expect(result.missed).toEqual([]);
    expect(result.timeBonus).toBeGreaterThan(0);
  });

  it('locks the best token when its concept is not in context', () => {
    const round = start();
    round.toggleToken(3);
    round.startThinking();
    round.stopThinking();
    expect(round.genOptions.some((o) => o?.quality === 'locked')).toBe(true);
    const locked = round.genOptions.findIndex((o) => o?.quality === 'locked');
    expect(round.pickToken(locked)).toBeNull();
    say(round, 'ok');
    say(round, 'ok');
    const result = round.result();
    expect(result.grade).toBe('C');
    expect(result.missed).toEqual(['sunlight', 'wavelength']);
  });

  it('counts filler words and off-topic thoughts as wasted context', () => {
    const round = start();
    round.toggleToken(0);
    round.toggleToken(3);
    round.startThinking();
    const outcome = think(round, 'clouds');
    expect(outcome.kind).toBe('noise');
    expect(outcome.combo).toBe(0);
    round.stopThinking();
    say(round, 'bad');
    say(round, 'ok');
    const result = round.result();
    expect(result.wasted).toEqual(['Why', 'clouds']);
    expect(result.hallucinations).toBe(1);
  });

  it('pulls a needed concept in with the search tool without using a slot', () => {
    const round = start({ toolCharges: 1 });
    round.toggleToken(3);
    round.startThinking();
    const before = round.used;
    expect(round.useTool()).toBe('sunlight');
    expect(round.used).toBe(before);
    expect(round.useTool()).toBeNull();
  });

  it('stops thinking while there is still time to answer', () => {
    const round = start();
    round.toggleToken(3);
    round.startThinking();
    round.tick(cfg.timeMs - round.reserveMs);
    expect(round.phase).toBe('generate');
  });

  it('fills the rest of the answer with timeouts when the clock runs out', () => {
    const round = start();
    round.toggleToken(3);
    round.startThinking();
    round.stopThinking();
    round.tick(cfg.timeMs);
    expect(round.phase).toBe('done');
    expect(round.result().output.map((t) => t.quality)).toEqual(['timeout', 'timeout']);
    expect(round.result().grade).toBe('F');
  });

  it('rewards fast picks more than slow ones', () => {
    const fast = start();
    fast.toggleToken(3);
    fast.startThinking();
    const quick = think(fast, 'sunlight');
    const slow = start();
    slow.toggleToken(3);
    slow.startThinking();
    slow.tick(5000);
    const late = think(slow, 'sunlight');
    expect(quick.speed).toBe('perfect');
    expect(late.speed).toBe('slow');
    expect(quick.points).toBeGreaterThan(late.points);
  });
});

describe('gradeFor', () => {
  it('caps the grade when the answer contains a wrong fact', () => {
    expect(gradeFor(0.85, 0)).toBe('A');
    expect(gradeFor(0.85, 1)).toBe('B');
  });
});
