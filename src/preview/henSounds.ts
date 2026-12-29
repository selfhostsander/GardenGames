// Luisterpagina voor de geluiden van de kooien en hun kippen. Openen via /geluiden.html. Zit niet in de versie voor spelers.
import { heardFrom } from '../audio/hearing';
import { HEN_SOUNDS, RULES, type HenTake } from '../audio/henSounds';
import { RATTLE_RECIPES, type RattleSound } from '../audio/rattleTakes';
import { Sounds } from '../audio/sounds';
import type { Moment } from '../audio/voices/recording';
import { COUNTDOWN_SECONDS } from '../sim/lobby';

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const [far, speed, fresh, now] = [element<HTMLInputElement>('far'), element<HTMLInputElement>('speed'), element<HTMLInputElement>('new'), element('now')];
const sounds = new Sounds();

const GROUPS: readonly (readonly [title: string, from: HenTake, to: HenTake])[] = [
  ['Elke kip en haar kooi', 'slot', 'plof'],
  ['Speurneus, sla en doos', 'speur', 'doos-plof'],
  ['Boksen, tikken en stoplicht', 'stoot', 'dans'],
  ['Auto, salto en toernooi', 'toeter', 'beker'],
];

const heard = () => heardFrom({ body: { x: 0, y: 0, z: 0 }, camera: { x: 0, y: 0.5, z: 1.5, yaw: 0 }, reach: 9 }, { x: 0, y: 0, z: -Number(far.value) });

function play(name: HenTake, asNew = fresh.checked): void {
  // De teller van vermoeidheid. Het aftellen heeft hem nodig om te weten de hoeveelste tel het is.
  if (asNew && name !== 'tel') sounds.hens['memory'].delete(name);
  sounds.hens.play(name, heard());
  now.textContent = name;
}

/** Er loopt er steeds maar één. Nog een keer klikken stopt hem. */
let running: { button: HTMLElement; timer: number } | null = null;
function toggle(button: HTMLElement, step: () => number | null): void {
  const wasOn = running?.button === button;
  if (running) {
    clearTimeout(running.timer);
    running.button.classList.remove('on');
    running = null;
  }
  if (wasOn) return;
  button.classList.add('on');
  const next = () => {
    const wait = step();
    if (wait === null) return toggle(button, step);
    running = { button, timer: window.setTimeout(next, wait * 1000) };
  };
  // Even wachten: de allereerste klik zet het geluid pas aan.
  running = { button, timer: window.setTimeout(next, 400) };
}

for (const [title, from, to] of GROUPS) {
  const row = Object.assign(document.createElement('div'), { className: 'row' });
  row.append(...HEN_SOUNDS.slice(HEN_SOUNDS.indexOf(from), HEN_SOUNDS.indexOf(to) + 1).map((name) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: name });
    button.addEventListener('click', () => play(name));
    return button;
  }));
  element('sounds').append(Object.assign(document.createElement('h2'), { textContent: title }), row);
}

/** Langs de tralies rennen: de hele rij in één keer, en elk geluid los. */
const rattles = Object.keys(RATTLE_RECIPES) as RattleSound[];
const run = () => rattles.filter((name) => name.startsWith('gil-')).forEach((name, i) => {
  setTimeout(() => sounds.hens.play(name, heard()), 400 + i * 250);
  for (let n = 0; n < 5; n++) setTimeout(() => sounds.hens.play(n ? 'spijl' : 'paal', heard()), 275 + i * 250 + n * 50);
});
const rattleRow = Object.assign(document.createElement('div'), { className: 'row' });
rattleRow.append(...[['langsrennen', run] as const, ...rattles.map((name) => [name, () => sounds.hens.play(name, heard())] as const)].map(([textContent, listener]) => {
  const button = Object.assign(document.createElement('button'), { type: 'button', textContent });
  button.addEventListener('click', listener);
  return button;
}));
element('sounds').append(Object.assign(document.createElement('h2'), { textContent: 'Langs de tralies' }), rattleRow);

element('all').addEventListener('click', ({ currentTarget }) => {
  let i = 0;
  toggle(currentTarget as HTMLElement, () => {
    const name = HEN_SOUNDS[i++];
    if (!name) return null;
    play(name, true);
    return 1.7;
  });
});
element('count').addEventListener('click', ({ currentTarget }) => {
  let i = 0;
  sounds.hens['memory'].delete('tel');
  toggle(currentTarget as HTMLElement, () => {
    if (i++ === COUNTDOWN_SECONDS) return null;
    play('tel');
    return 1;
  });
});
/** Acht kippen die scharrelen en één die bij Start bezig is, drukker dan het in het echt wordt. */
element('lobby').addEventListener('click', ({ currentTarget }) => {
  const busy = HEN_SOUNDS.filter((name) => !RULES[name].always);
  toggle(currentTarget as HTMLElement, () => {
    play(Math.random() < 0.4 ? 'pik' : busy[Math.floor(Math.random() * busy.length)]!, false);
    return 0.2 + Math.random() * 0.8;
  });
});

let driving = false;
element('motor').addEventListener('click', ({ currentTarget }) => (currentTarget as HTMLElement).classList.toggle('on', (driving = !driving)));
const frame = () => {
  sounds.hens.motor(driving ? Number(speed.value) : null, heard());
  element('meters').textContent = `${far.value} m`;
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);

const ANIMALS: readonly (readonly [text: string, moment: Moment])[] = [['Kip roept', 'calls'], ['Kip schrikt', 'startle'], ['Kip eet', 'eat'], ['Kip fladdert', 'jump']];
element('animals').append(...ANIMALS.map(([textContent, moment]) => {
  const button = Object.assign(document.createElement('button'), { type: 'button', textContent });
  button.addEventListener('click', () => sounds.animals.sample('chicken-brown', moment));
  return button;
}));
