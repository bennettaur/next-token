import './style.css';
import { loadSave, storeSave } from './game/progress';
import { mulberry32 } from './game/rng';
import type { App, Screen } from './ui/app';
import { h, replace } from './ui/dom';
import { Fx } from './ui/fx';
import { hubScreen } from './ui/hub';
import { Sound } from './ui/sound';

const root = document.getElementById('app')!;
const fx = new Fx(document.getElementById('fx') as HTMLCanvasElement);
const sound = new Sound();
let current: Screen | null = null;

const app: App = {
  save: loadSave(),
  fx,
  sound,
  rng: mulberry32(Date.now()),
  show(screen) {
    current?.dispose?.();
    current = screen;
    replace(root, screen.el);
    window.scrollTo(0, 0);
  },
  persist() {
    storeSave(app.save);
  },
};

sound.setMuted(app.save.muted);
const muteButton = h('button', { class: 'mute', onclick: toggleMute });
document.body.append(muteButton);

function toggleMute(): void {
  app.save.muted = !app.save.muted;
  sound.setMuted(app.save.muted);
  app.persist();
  showMute();
}

function showMute(): void {
  muteButton.textContent = 'Sound: ' + (app.save.muted ? 'off' : 'on') + ' [M]';
}

window.addEventListener('pointerdown', () => sound.unlock());
window.addEventListener('keydown', (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  sound.unlock();
  const activates = event.key === ' ' || event.key === 'Enter';
  // A button focused with Tab handles its own Enter and Space.
  if (activates && event.target instanceof HTMLButtonElement) return;
  // Stop the page from scrolling.
  if (activates || event.key.startsWith('Arrow')) event.preventDefault();
  // A held key must not pick every card that drops or buy an upgrade many times.
  if (event.repeat) return;
  if (event.key.toLowerCase() === 'm') toggleMute();
  else current?.onKey?.(event);
});

let last = performance.now();
function frame(now: number): void {
  // A hidden tab stops animation frames. Capping the step keeps the clock from jumping on return.
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  fx.frame(dt);
  current?.onFrame?.(dt);
  requestAnimationFrame(frame);
}

showMute();
app.show(hubScreen(app));
requestAnimationFrame(frame);
