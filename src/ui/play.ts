import { applyReward, rewardFor, roundConfig } from '../game/progress';
import { LANES, type Outcome, type Phase, Round } from '../game/round';
import type { App, Screen, Session } from './app';
import { center, h, replace } from './dom';
import { hubScreen } from './hub';
import { resultScreen } from './result';

const LANE_KEYS = ['D', 'F', 'J', 'K'];
const LANE_ARROWS = ['←', '↓', '↑', '→'];
const KEY_TO_LANE: Record<string, number> = {
  d: 0,
  f: 1,
  j: 2,
  k: 3,
  arrowleft: 0,
  arrowdown: 1,
  arrowup: 2,
  arrowright: 3,
};

const OUTCOME_COLOR: Record<Outcome['kind'], string> = {
  key: '#5eead4',
  related: '#93c5fd',
  noise: '#fb7185',
  best: '#a3e635',
  ok: '#fbbf24',
  bad: '#fb7185',
};

const PHASE_TITLE: Record<Phase, string> = {
  load: 'LOAD CONTEXT',
  think: 'THINK',
  generate: 'GENERATE',
  done: 'DONE',
};

const PHASE_HINT: Record<Phase, string> = {
  load: 'Pick the prompt words that matter. Every word takes a context slot.',
  think: 'Pick the association that helps answer the prompt. Off-topic picks break your chain.',
  generate: 'Pick the next token. Locked lanes are tokens you never thought of.',
  done: '',
};

const MILESTONES: Record<number, string> = {
  5: 'CHAIN x5',
  10: 'ATTENTION LOCKED',
  15: 'DEEP THOUGHT',
  20: 'SUPERINTELLIGENCE',
};

// Combo at which the music and background reach full intensity.
const FULL_HEAT_COMBO = 15;
const RESULT_DELAY_MS = 900;
// Lane input is ignored this long after a phase change, so a key aimed at a thought cannot pick a token.
const PHASE_LOCK_MS = 350;
const LOW_TIME_MS = 8000;

/** Stable fake token id, shown under each prompt word for flavour. */
function tokenId(text: string): number {
  let hash = 7;
  for (const ch of text) hash = (hash * 31 + ch.charCodeAt(0)) % 50257;
  return hash;
}

export function playScreen(app: App, session: Session): Screen {
  const level = session.levels[session.index];
  const round = new Round(level, roundConfig(app.save, level), app.rng);
  let cursor = Math.max(0, level.prompt.findIndex((t) => t.seed));
  let seenRev = -1;
  let seenPhase: Phase = 'load';
  let lanesLockedUntil = 0;
  let shownClock = '';
  let resultTimer: number | null = null;

  const clockFill = h('div', { class: 'clock-fill' });
  const clockMark = h('div', { class: 'clock-mark', title: 'Thinking stops here so there is time to answer' });
  const clockText = h('span', { class: 'clock-text' });
  const scoreEl = h('b', null, '0');
  const comboEl = h('div', { class: 'combo' });
  const promptEl = h('div', { class: 'chips' });
  const contextEl = h('div', { class: 'slots' });
  const contextCount = h('small');
  const stageEl = h('div', { class: 'stage' });
  const lanesEl = h('div', { class: 'lanes' });
  const footEl = h('div', { class: 'foot' });
  const popsEl = h('div', { class: 'pops' });
  const bannerEl = h('div', { class: 'banner' });

  const el = h(
    'div',
    { class: 'screen play' },
    h(
      'div',
      { class: 'hud' },
      h('div', { class: 'hud-label' }, 'Request ' + (session.index + 1) + '/' + session.levels.length, h('small', null, 'Tier ' + level.tier + ' · ' + level.kind)),
      h('div', { class: 'clock' }, h('div', { class: 'bar' }, clockFill, clockMark), clockText),
      h('div', { class: 'hud-score' }, scoreEl, h('small', null, 'score')),
      comboEl,
    ),
    h('div', { class: 'panel' }, h('small', null, 'User prompt'), promptEl),
    h('div', { class: 'panel' }, contextCount, contextEl),
    stageEl,
    lanesEl,
    footEl,
    popsEl,
    bannerEl,
  );
  clockMark.style.left = (round.reserveMs / round.cfg.timeMs) * 100 + '%';

  function renderPrompt(): void {
    const loading = round.phase === 'load';
    replace(
      promptEl,
      ...level.prompt.map((token, i) =>
        h(
          'div',
          {
            class:
              'chip' +
              (round.loaded.includes(i) ? ' loaded' : '') +
              (loading ? ' pickable' : '') +
              (loading && i === cursor ? ' cursor' : ''),
            onclick: () => {
              cursor = i;
              toggle(i);
            },
          },
          token.text,
          h('small', null, tokenId(token.text)),
        ),
      ),
    );
  }

  function renderContext(): void {
    const entries =
      round.phase === 'load'
        ? round.loaded.map((i) => ({ label: level.prompt[i].text, cls: 'pending' }))
        : round.context
            .filter((e) => e.kind !== 'tool')
            .map((e) => ({ label: e.label, cls: e.node === null ? 'filler' : 'rel' + level.nodes[e.node].rel }));
    const tools = round.context.filter((e) => e.kind === 'tool');
    contextCount.textContent = 'Context window · ' + round.used + ' / ' + round.cfg.capacity + ' slots';
    replace(
      contextEl,
      ...Array.from({ length: round.cfg.capacity }, (_, i) => {
        const entry = entries[i];
        return h('div', { class: 'slot ' + (entry ? entry.cls : 'empty') }, entry ? entry.label : '');
      }),
      ...tools.map((e) => h('div', { class: 'slot tool' }, 'search: ' + e.label)),
    );
  }

  function renderStage(): void {
    const title = h('div', { class: 'phase-title' }, PHASE_TITLE[round.phase]);
    const hint = h('div', { class: 'phase-hint' }, PHASE_HINT[round.phase]);
    if (round.phase === 'generate' || round.phase === 'done') {
      replace(
        stageEl,
        title,
        h(
          'div',
          { class: 'answer' },
          ...round.output.flatMap((t) => [h('span', { class: 'tok ' + t.quality }, t.text), ' ']),
          round.phase === 'generate' && h('span', { class: 'caret' }),
        ),
        round.phase === 'generate' && h('div', { class: 'phase-hint' }, 'Token ' + (round.output.length + 1) + ' of ' + level.answer.length + '. ' + PHASE_HINT.generate),
      );
    } else {
      replace(stageEl, title, hint);
    }
  }

  function renderLanes(): void {
    lanesEl.classList.toggle('hidden', round.phase === 'load' || round.phase === 'done');
    replace(
      lanesEl,
      ...Array.from({ length: LANES }, (_, lane) => {
        const think = round.thinkOptions[lane];
        const gen = round.genOptions[lane];
        const locked = gen?.quality === 'locked';
        const text = think ? think.label : gen ? (locked ? 'not in context' : gen.text) : '';
        const hinted = think?.hinted || gen?.hinted;
        const card =
          (think || gen) &&
          h(
            'div',
            {
              class: 'card' + (locked ? ' locked' : '') + (hinted ? ' hinted' : '') + (text.length > 26 ? ' long' : ''),
              style: 'animation-delay:' + lane * 25 + 'ms',
              onclick: () => pick(lane),
            },
            hinted && h('span', { class: 'expert' }, 'expert'),
            text,
          );
        return h('div', { class: 'lane lane' + lane }, card || h('div', { class: 'card none' }), h('div', { class: 'lane-key' }, h('span', { class: 'key' }, LANE_KEYS[lane]), LANE_ARROWS[lane]));
      }),
    );
  }

  function renderFoot(): void {
    const button = (label: string, key: string, action: () => void, enabled = true) =>
      h('button', { class: 'action', disabled: !enabled, onclick: action }, label, h('span', { class: 'key' }, key));
    if (round.phase === 'load') {
      replace(
        footEl,
        h('span', { class: 'foot-hint' }, '← → move · Space toggles · or click the words'),
        button('Start thinking', 'Enter', () => round.startThinking(), round.loaded.length > 0),
      );
    } else if (round.phase === 'think') {
      replace(
        footEl,
        round.cfg.toolCharges > 0 && button('search() × ' + round.toolsLeft, 'Q', useTool, round.toolsLeft > 0),
        button('Answer now', 'Space', () => round.stopThinking()),
      );
    } else {
      replace(footEl);
    }
  }

  function render(): void {
    renderPrompt();
    renderContext();
    renderStage();
    renderLanes();
    renderFoot();
    scoreEl.textContent = String(round.score);
    replace(comboEl, round.combo > 1 && h('div', { class: 'combo-num' }, 'x' + round.combo), round.combo > 1 && h('small', null, 'chain'));
    el.dataset.heat = String(Math.min(4, Math.floor(round.combo / 5)));
  }

  function restart(target: HTMLElement, cls: string): void {
    target.classList.remove(cls);
    // Reading a layout property forces a reflow, so the CSS animation plays again.
    void target.offsetWidth;
    target.classList.add(cls);
  }

  function banner(text: string): void {
    bannerEl.textContent = text;
    restart(bannerEl, 'show');
  }

  function pop(text: string, color: string, at: { x: number; y: number }): void {
    const node = h('div', { class: 'pop', style: 'left:' + at.x + 'px;top:' + at.y + 'px;color:' + color }, text);
    popsEl.append(node);
    window.setTimeout(() => node.remove(), 900);
  }

  function toggle(index: number): void {
    const before = round.rev;
    round.toggleToken(index);
    if (round.rev !== before) app.sound.blip();
  }

  function pick(lane: number): void {
    // Feedback floats up from the top edge of the lane, clear of the next card's text.
    const laneBox = lanesEl.children[lane].getBoundingClientRect();
    const at = { x: laneBox.left + laneBox.width / 2, y: laneBox.top };
    if (round.phase !== seenPhase || performance.now() < lanesLockedUntil) return;
    const outcome = round.phase === 'think' ? round.pickThought(lane) : round.pickToken(lane);
    if (!outcome) return;
    const color = OUTCOME_COLOR[outcome.kind];
    if (outcome.kind === 'noise' || outcome.kind === 'bad') {
      app.sound.bad();
      app.fx.flash('#fb7185', 0.2);
      restart(el, 'shake');
      pop((outcome.kind === 'bad' ? 'HALLUCINATION ' : 'OFF TOPIC ') + outcome.points, color, at);
    } else if (outcome.kind === 'ok') {
      app.sound.soft();
      pop('VAGUE +' + outcome.points, color, at);
    } else {
      app.sound.hit(outcome.combo, outcome.kind === 'key' || outcome.kind === 'best');
      app.fx.burst(at.x, at.y, color, 12 + Math.min(outcome.combo, 20) * 2);
      pop(outcome.speed.toUpperCase() + ' +' + outcome.points, color, at);
      const milestone = MILESTONES[outcome.combo];
      if (milestone) {
        banner(milestone);
        app.sound.milestone();
        app.fx.flash(color, 0.3);
      }
    }
    const heat = Math.min(1, outcome.combo / FULL_HEAT_COMBO);
    app.fx.energy = heat;
    app.sound.intensity = heat;
  }

  function useTool(): void {
    const label = round.useTool();
    if (!label) return;
    app.sound.milestone();
    pop('search() → ' + label, '#c4b5fd', center(contextEl));
  }

  function onPhaseChange(): void {
    lanesLockedUntil = performance.now() + PHASE_LOCK_MS;
    if (round.phase === 'think') app.sound.startBeat();
    if (round.phase === 'think' || round.phase === 'generate') {
      banner(PHASE_TITLE[round.phase]);
      app.sound.phase();
    }
    if (round.phase === 'done') finish();
  }

  function finish(): void {
    app.sound.stopBeat();
    const result = round.result();
    const reward = rewardFor(result, app.save);
    applyReward(app.save, reward);
    session.entries.push({ level, result, reward });
    if (session.index + 1 >= session.levels.length) app.save.sessions++;
    app.persist();
    resultTimer = window.setTimeout(() => app.show(resultScreen(app, session)), RESULT_DELAY_MS);
  }

  render();
  app.fx.energy = 0;

  return {
    el,
    onFrame(dt) {
      round.tick(dt * 1000);
      if (round.rev !== seenRev) {
        seenRev = round.rev;
        render();
      }
      if (round.phase !== seenPhase) {
        seenPhase = round.phase;
        onPhaseChange();
      }
      const fraction = round.timeLeft / round.cfg.timeMs;
      clockFill.style.width = fraction * 100 + '%';
      const clock = (round.timeLeft / 1000).toFixed(1) + 's';
      if (clock !== shownClock) {
        shownClock = clock;
        clockText.textContent = clock;
      }
      el.classList.toggle('low-time', round.timeLeft < LOW_TIME_MS);
      clockMark.classList.toggle('hidden', round.phase === 'generate' || round.phase === 'done');
    },
    onKey(event) {
      const key = event.key.toLowerCase();
      // Once the round is done its reward is saved, so the result screen must still show.
      if (key === 'escape' && round.phase !== 'done') {
        app.show(hubScreen(app));
        return;
      }
      if (round.phase === 'load') {
        const count = level.prompt.length;
        if (key === 'arrowright') cursor = (cursor + 1) % count;
        else if (key === 'arrowleft') cursor = (cursor + count - 1) % count;
        else if (key === ' ' || key === 'arrowup' || key === 'arrowdown') toggle(cursor);
        else if (/^[1-9]$/.test(key)) toggle(Number(key) - 1);
        else if (key === 'enter') round.startThinking();
        else return;
        renderPrompt();
      } else if (round.phase === 'think' || round.phase === 'generate') {
        if (key in KEY_TO_LANE) pick(KEY_TO_LANE[key]);
        else if (round.phase === 'think' && key === ' ') round.stopThinking();
        else if (round.phase === 'think' && key === 'q') useTool();
      }
    },
    dispose() {
      app.sound.stopBeat();
      if (resultTimer !== null) window.clearTimeout(resultTimer);
    },
  };
}
