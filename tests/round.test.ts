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
  it('loads prompt words but keeps one context slot free for thinking', () => {
    const round = start({ capacity: 3 });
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

describe('combo', () => {
  it('survives a vague token and resets on a wrong one', () => {
    const round = start();
    round.toggleToken(3);
    round.toggleToken(4);
    round.startThinking();
    think(round, 'sunlight');
    think(round, 'wavelength');
    expect(say(round, 'ok')).toMatchObject({ combo: 2, points: 40 });
    expect(say(round, 'bad')).toMatchObject({ combo: 0 });
  });
});

describe('upgrades in a round', () => {
  it('highlights an on-topic thought and never a locked token when hints always fire', () => {
    const round = start({ hintChance: 1 });
    round.toggleToken(3);
    round.startThinking();
    const hinted = round.thinkOptions.filter((o) => o?.hinted);
    expect(hinted.map((o) => o!.node)).toEqual(['sunlight']);
    round.stopThinking();
    expect(round.genOptions.some((o) => o?.hinted)).toBe(false);
  });

  it('offers one wrong token fewer with the sampler', () => {
    const round = start({ trimBad: 1 });
    round.toggleToken(3);
    round.startThinking();
    round.stopThinking();
    expect(round.genOptions.filter((o) => o?.quality === 'bad').length).toBe(1);
    expect(round.genOptions.filter((o) => o === null).length).toBe(1);
  });

  it('keeps the reaction timer running through a search', () => {
    const round = start({ toolCharges: 1, capacity: 5 });
    round.toggleToken(3);
    round.toggleToken(4);
    round.startThinking();
    round.tick(5000);
    round.useTool();
    const pick = round.pickThought(round.thinkOptions.findIndex((o) => o !== null))!;
    expect(pick.speed).toBe('slow');
  });
});

describe('grading', () => {
  it('gives a C to an answer made only of vague tokens, whatever its length', () => {
    const six = level('six', 1, 'Test', '{a}', { a: ['a', 1, 'b'], b: ['b', 2] }, [
      ['1', 'b', 'o1', 'x1', 'y1'],
      ['2', 'b', 'o2', 'x2', 'y2'],
      ['3', 'b', 'o3', 'x3', 'y3'],
      ['4', 'b', 'o4', 'x4', 'y4'],
      ['5', 'b', 'o5', 'x5', 'y5'],
      ['6', 'b', 'o6', 'x6', 'y6'],
    ]);
    const round = new Round(six, cfg, mulberry32(3));
    round.toggleToken(0);
    round.startThinking();
    round.stopThinking();
    for (let i = 0; i < 6; i++) say(round, 'ok');
    expect(round.result().quality).toBe(0.4);
    expect(round.result().grade).toBe('C');
  });

  it('withholds the time bonus below a B', () => {
    const round = start();
    round.toggleToken(3);
    round.startThinking();
    round.stopThinking();
    say(round, 'ok');
    say(round, 'ok');
    expect(round.result().timeBonus).toBe(0);
  });

  it('maps quality to grades at each boundary', () => {
    const grades = [0, 0.2, 0.4, 0.6, 0.8, 1].map((q) => gradeFor(q, 0));
    expect(grades).toEqual(['F', 'D', 'C', 'B', 'A', 'S']);
  });

  it('caps the grade when the answer contains a wrong fact', () => {
    expect(gradeFor(0.85, 0)).toBe('A');
    expect(gradeFor(0.85, 1)).toBe('B');
  });
});

describe('level builder', () => {
  it('reads seed words with punctuation and explicit ids', () => {
    const built = level('b', 1, 'Test', "Is '{Sky}' {12:twelve}?", { sky: ['sky', 1], twelve: ['12', 1] }, []);
    expect(built.prompt).toEqual([{ text: 'Is' }, { text: "'Sky'", seed: 'sky' }, { text: '12?', seed: 'twelve' }]);
  });

  it('rejects links to concepts that do not exist', () => {
    expect(() => level('b', 1, 'Test', '{a}', { a: ['a', 1, 'nope'] }, [])).toThrow(/unknown concept "nope"/);
  });
});
