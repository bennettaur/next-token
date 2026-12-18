import { modelLevel, unlockedTier } from '../game/progress';
import type { Grade } from '../game/round';
import { type App, GRADE_COLOR, type Screen, type Session } from './app';
import { h } from './dom';
import { hubScreen } from './hub';
import { playScreen } from './play';
import { tipFor } from './tips';

const REACTION: Record<Grade, string> = {
  S: '"Perfect. Exactly what I needed."',
  A: '"Great answer, thanks!"',
  B: '"That helps, mostly."',
  C: '"Kind of vague..."',
  D: '"That is not really an answer."',
  F: '"Thumbs down. Regenerate."',
};

/** Shown after each request: the answer, the grade, and what to do better. */
export function resultScreen(app: App, session: Session): Screen {
  const { level, result, reward } = session.entries[session.entries.length - 1];
  const last = session.index + 1 >= session.levels.length;
  const color = GRADE_COLOR[result.grade];

  function next(): void {
    if (last) {
      app.show(summaryScreen(app, session));
    } else {
      session.index++;
      app.show(playScreen(app, session));
    }
  }

  const stat = (label: string, value: string | number) => h('div', { class: 'stat' }, h('b', null, value), h('small', null, label));

  const el = h(
    'div',
    { class: 'screen result' },
    h('div', { class: 'bubble user' }, h('small', null, 'User'), level.prompt.map((t) => t.text).join(' ')),
    h(
      'div',
      { class: 'bubble model' },
      h('small', null, 'You'),
      ...result.output.flatMap((t) => [h('span', { class: 'tok ' + t.quality }, t.text), ' ']),
    ),
    h(
      'div',
      { class: 'verdict' },
      h('div', { class: 'grade', style: 'color:' + color + ';text-shadow:0 0 40px ' + color }, result.grade),
      h('div', { class: 'reaction' }, REACTION[result.grade], h('small', null, Math.round(result.quality * 100) + '% answer quality')),
    ),
    h(
      'div',
      { class: 'stats' },
      stat('score', result.score),
      stat('best chain', 'x' + result.maxCombo),
      stat('time bonus', '+' + result.timeBonus),
      stat('credits', '+' + reward.credits),
      stat('XP', '+' + reward.xp),
    ),
    result.missed.length > 0 && h('p', { class: 'note missed' }, h('b', null, 'Never thought of: '), result.missed.join(', ')),
    result.wasted.length > 0 && h('p', { class: 'note wasted' }, h('b', null, 'Wasted context: '), result.wasted.join(', ')),
    h('p', { class: 'tip' }, h('b', null, 'How real models do it: '), tipFor(result, app.rng())),
    h('button', { class: 'cta', onclick: next }, last ? 'Finish session' : 'Next request', h('span', { class: 'key' }, 'Enter')),
  );

  app.fx.energy = 0;
  app.sound.grade(result.grade);
  if (result.grade === 'S' || result.grade === 'A') {
    app.fx.burst(window.innerWidth / 2, window.innerHeight / 3, color, 60);
  }

  return {
    el,
    onKey(event) {
      if (event.key === 'Enter' || event.key === ' ') next();
    },
  };
}

function summaryScreen(app: App, session: Session): Screen {
  const credits = session.entries.reduce((sum, e) => sum + e.reward.credits, 0);
  const xp = session.entries.reduce((sum, e) => sum + e.reward.xp, 0);
  const { level } = modelLevel(app.save.xp);
  const leveled = level > session.startLevel;
  const newTier = unlockedTier(level) > unlockedTier(session.startLevel);
  const done = () => app.show(hubScreen(app));

  const el = h(
    'div',
    { class: 'screen result' },
    h('h2', null, 'Session complete'),
    h(
      'div',
      { class: 'summary' },
      ...session.entries.map((e) =>
        h(
          'div',
          { class: 'summary-row' },
          h('span', { class: 'grade-small', style: 'color:' + GRADE_COLOR[e.result.grade] }, e.result.grade),
          h('span', { class: 'summary-prompt' }, e.level.prompt.map((t) => t.text).join(' ')),
          h('span', { class: 'summary-score' }, e.result.score),
        ),
      ),
    ),
    h('div', { class: 'stats' }, h('div', { class: 'stat' }, h('b', null, '+' + credits), h('small', null, 'credits')), h('div', { class: 'stat' }, h('b', null, '+' + xp), h('small', null, 'XP'))),
    leveled && h('p', { class: 'levelup' }, 'Model upgraded to you-v' + level + '.'),
    newTier && h('p', { class: 'levelup' }, 'Prompt tier ' + unlockedTier(level) + ' unlocked. Harder requests are coming.'),
    h('button', { class: 'cta', onclick: done }, 'Back to the lab', h('span', { class: 'key' }, 'Enter')),
  );

  if (leveled) {
    app.sound.milestone();
    app.fx.burst(window.innerWidth / 2, window.innerHeight / 2, '#f0abfc', 80);
  }

  return {
    el,
    onKey(event) {
      if (event.key === 'Enter' || event.key === ' ') done();
    },
  };
}
