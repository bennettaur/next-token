import { LEVELS } from '../content/levels';
import { buy, drawSession, modelLevel, newSave, nextCost, unlockedTier, UPGRADES } from '../game/progress';
import { MAX_TIER } from '../game/types';
import type { App, Screen } from './app';
import { center, h, replace } from './dom';
import { playScreen } from './play';

const HOW_TO: [string, string][] = [
  ['1. Load context', 'Pick the prompt words that matter. Each one takes a context slot, and filler words waste it.'],
  ['2. Think', 'Follow associations from what you loaded. On-topic picks build your chain. Off-topic picks break it.'],
  ['3. Generate', 'Write the answer one token at a time. The best tokens only show up if you thought of the right concepts.'],
  ['4. Upgrade', 'Good, fast answers earn credits. Spend them on hardware, then take on harder prompts.'],
];

export function hubScreen(app: App): Screen {
  const el = h('div', { class: 'screen hub' });

  function start(): void {
    const { level } = modelLevel(app.save.xp);
    const levels = drawSession(LEVELS, level, app.rng);
    app.sound.phase();
    app.show(playScreen(app, { levels, index: 0, entries: [], startLevel: level }));
  }

  function purchase(index: number, from?: Element): void {
    const def = UPGRADES[index];
    if (!def) return;
    if (!buy(app.save, def)) {
      app.sound.bad();
      return;
    }
    app.persist();
    app.sound.milestone();
    if (from) {
      const at = center(from);
      app.fx.burst(at.x, at.y, '#fbbf24', 30);
    }
    render();
  }

  function reset(): void {
    if (!window.confirm('Erase all progress and start over?')) return;
    app.save = newSave();
    app.persist();
    render();
  }

  function render(): void {
    const save = app.save;
    const { level, floor, next } = modelLevel(save.xp);
    const tier = unlockedTier(level);
    const progress = Math.round(((save.xp - floor) / (next - floor)) * 100);

    const shop = UPGRADES.map((def, i) => {
      const owned = save.upgrades[def.id];
      const cost = nextCost(save, def);
      const affordable = cost !== null && save.credits >= cost;
      const card = h(
        'button',
        {
          class: 'upgrade' + (cost === null ? ' maxed' : affordable ? ' affordable' : ''),
          onclick: () => purchase(i, card),
        },
        h('div', { class: 'upgrade-head' }, h('span', { class: 'key' }, i + 1), h('span', { class: 'upgrade-name' }, def.name)),
        h(
          'div',
          { class: 'pips' },
          ...def.costs.map((_, lvl) => h('span', { class: 'pip' + (lvl < owned ? ' on' : '') })),
        ),
        h('div', { class: 'upgrade-effect' }, def.describe(owned), cost !== null && h('span', { class: 'arrow' }, ' → ' + def.describe(owned + 1))),
        h('div', { class: 'upgrade-concept' }, def.concept),
        h('div', { class: 'upgrade-cost' }, cost === null ? 'MAX' : cost + ' credits'),
      );
      return card;
    });

    replace(
      el,
      h(
        'header',
        { class: 'title' },
        h('h1', null, 'NEXT', h('span', null, 'TOKEN')),
        h('p', null, 'You are the language model. Read the prompt, think, answer. Fast.'),
      ),
      h(
        'section',
        { class: 'model-card' },
        h('div', { class: 'model-name' }, 'you-v' + level, h('small', null, save.sessions + ' sessions served')),
        h(
          'div',
          { class: 'model-xp' },
          h('div', { class: 'bar' }, h('div', { class: 'bar-fill', style: 'width:' + progress + '%' })),
          h('small', null, save.xp + ' / ' + next + ' XP to v' + (level + 1)),
        ),
        h('div', { class: 'model-stat' }, h('b', null, save.credits), h('small', null, 'credits')),
        h('div', { class: 'model-stat' }, h('b', null, tier + ' / ' + MAX_TIER), h('small', null, 'prompt tiers')),
      ),
      h('button', { class: 'cta', onclick: start }, 'Serve requests', h('span', { class: 'key' }, 'Enter')),
      h('h2', null, 'Upgrades'),
      h('section', { class: 'shop' }, ...shop),
      h('h2', null, 'How it works'),
      h('section', { class: 'howto' }, ...HOW_TO.map(([title, text]) => h('div', null, h('b', null, title), h('p', null, text)))),
      h(
        'footer',
        null,
        h('span', null, 'Lanes: D F J K or the arrow keys. M mutes. Clicks and taps work everywhere.'),
        h('button', { class: 'link', onclick: reset }, 'Reset progress'),
      ),
    );
  }

  render();
  app.fx.energy = 0;

  return {
    el,
    onKey(event) {
      if (event.key === 'Enter') start();
      else if (/^[1-9]$/.test(event.key)) purchase(Number(event.key) - 1, el.querySelectorAll('.upgrade')[Number(event.key) - 1]);
    },
  };
}
