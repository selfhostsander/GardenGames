// PROEF, geen deel van het spel. Het echte spel zonder netwerk, met verzonnen medespelers, om het ontwerp voor telefoons te
// bekijken. /telefoon.html is hoe het nu is, /telefoon.html?voorstel legt het voorstel eroverheen. Deze pagina zit niet in de
// versie voor spelers, en niets in src/ buiten deze map is ervoor aangepast.
import '../style.css';
import './telefoon.css';
import { Game } from '../game';
import { garden } from '../maps/garden';
import { Network } from '../net/network';
import { PROTOCOL_VERSION } from '../net/protocol';
import { heartsText } from '../ui/freeForAllHud';
import { LoadingScreen } from '../ui/loading';
import { clock, ranking } from '../ui/petrykHud';
import { FULL } from '../sim/stamina';

/** De proef kijkt overal binnenin, ook waar dat normaal niet mag. */
type Inside = any; // eslint-disable-line

const isProposal = new URLSearchParams(location.search).has('voorstel');

// Geen verbinding met de buitenwereld, en een verzonnen kamercode.
(Network.prototype as Inside).start = async function start(this: Inside) {
  this.own.code = 'ABCDE';
  this.status = 'online';
  this.onChange();
};
localStorage.setItem('garden-games-settings', JSON.stringify({ name: 'Sanne', animal: 'rabbit-brown', volume: 0.6, quality: 'auto' }));

const root = document.querySelector<HTMLElement>('#ui')!;
const loading = new LoadingScreen(document.querySelector<HTMLElement>('#loading')!);
await loading.painted();
const game: Inside = new Game(document.querySelector<HTMLCanvasElement>('#game')!, root, garden, loading);
const ui: Inside = game.ui;

const ICONS = {
  people: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M16 3.5a4 4 0 0 1 0 7M18.5 14.5A5 5 0 0 1 22 19v2',
  menu: 'M4 6h16M4 12h16M4 18h16',
  check: 'M4 13l5 5L20 6',
  leaf: 'M5 20C3 10 9 3 21 3c0 12-6 18-14 16M4 22C7 15 11 11 15 9',
  cup: 'M7 4h10v5a5 5 0 0 1-10 0zM7 5H3v1a4 4 0 0 0 4 4M17 5h4v1a4 4 0 0 1-4 4M12 14v4M8 21h8',
  child: 'M12 9a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M12 9v7M5 8l7 4 7-4M8 22l4-6 4 6',
  run: 'M14 5a2 2 0 1 0 0-.1M12 9l-4 2-1 3M12 9l3 3 4 0M12 9l-1 6 4 2 0 5M11 15l-2 4-5 0',
  share: 'M12 15V2M7 7l5-5 5 5M8 10H5v12h14V10h-3',
  sound: 'M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 5.5a9 9 0 0 1 0 13',
  turn: 'M20 12a8 8 0 1 1-3-6M20 2v5h-5',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
  shoulder: 'M8 4L3 9l5 5M3 9h18M16 10l5 5-5 5',
  picture: 'M3 4h18v16H3zM3 16l5-5 4 4 3-3 6 6M16 9h.01',
  name: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1',
  gear: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.8 2.8M16.2 16.2L19 19M19 5l-2.8 2.8M7.8 16.2L5 19',
  full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  help: 'M8.5 9a3.5 3.5 0 1 1 5 3.2c-1 .5-1.5 1.2-1.5 2.3M12 18.5v.01',
  home: 'M3 12l9-8 9 8M6 10v10h12V10',
  phone: 'M7 2h10v20H7zM11 18.5h2',
};
type Icon = keyof typeof ICONS;
const icon = (name: Icon) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
const safe = (text: string) => text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`);

// Hoe snel het beeld op deze computer loopt, zegt niets over een telefoon.
const showRate = ui.setFrameRate.bind(ui);
ui.setFrameRate = () => showRate(60);

if (isProposal) propose();
game.start();

function propose(): void {
  document.documentElement.classList.add('voorstel');
  const make = (tag: string, className: string) => {
    const element = document.createElement(tag);
    element.className = className;
    if (tag === 'button') (element as HTMLButtonElement).type = 'button';
    root.insertBefore(element, ui.toasts);
    return element;
  };
  const fill = (element: HTMLElement, html: string) => {
    if (element.dataset.html === html) return;
    element.dataset.html = html;
    element.innerHTML = html;
  };
  const chip = make('button', 'v-chip');
  const list = make('section', 'v-list');
  const middle = make('div', 'v-middle');
  const top = document.createElement('div');
  const call = document.createElement('div');
  const news = document.createElement('p');
  top.className = 'v-top';
  call.className = 'v-call';
  news.className = 'v-news';
  middle.append(top, call, news);
  const prompt = make('button', 'v-prompt');
  list.hidden = news.hidden = true;
  chip.onclick = () => (list.hidden = !list.hidden);
  prompt.onpointerdown = () => game.usePeck();
  document.querySelector('#game')!.addEventListener('pointerdown', () => (list.hidden = true));

  // Eén melding tegelijk, en zo kort mogelijk.
  let timer = 0;
  ui.toast = (text: string, isProblem = false) => {
    const short = isProblem ? text : shorten(text);
    if (!short) return;
    news.className = isProblem ? 'v-news problem' : 'v-news';
    news.innerHTML = short.startsWith('Draai') ? icon('phone') + safe(short) : safe(short);
    news.hidden = false;
    clearTimeout(timer);
    timer = window.setTimeout(() => (news.hidden = true), isProblem ? 9000 : 2500);
  };

  // Boven AI-dieren alleen hartjes, en boven het slablaadje alleen een teken.
  const labels = ui.updateLabels.bind(ui);
  ui.updateLabels = (wanted: Map<string, Inside>) => labels(new Map([...wanted].map(([key, label]) =>
    [key, label.look === 'ai' || label.look === 'leaf' ? { ...label, text: '' } : label])));

  const show = ui.show.bind(ui);
  ui.show = (id: string, panel: Inside) => {
    list.hidden = true;
    show(id, panel);
    ui.dialog.dataset.panel = id;
    if (id === 'settings') settings(panel.element);
    if (id === 'menu') menu(panel.element);
  };

  const names: Inside = { impostor: 'Impostor Finder', petryk: 'Petryk', ffa: 'Free for All', hide: 'Hide & seek', tag: 'Tikkertje' };
  const turned = (arrow: HTMLElement) => (arrow.hidden ? '' : `<i class="arrow" style="transform:${arrow.style.transform}"></i>`);

  const frame = () => {
    requestAnimationFrame(frame);
    const state = game.uiState();
    const { lobby, round, selfId } = state;
    const nameOf = (id: number) => lobby.players.find((player: Inside) => player.id === id)?.name ?? '';
    const ready = lobby.players.filter((player: Inside) => player.ready).length;
    const count = lobby.players.length;

    root.classList.toggle('v-round', Boolean(round));
    // Linksboven: hoeveel er zijn, of hoe je ervoor staat.
    let line = `${icon('people')}<b>${count}</b>`;
    if (!round && ready) line = `${icon('check')}<b>${ready}/${count}</b>`;
    if (round?.mode === 'ffa') line = `${icon('people')}<b>${round.fighters.filter((fighter: Inside) => fighter.hearts).length}</b>`;
    if (round?.mode === 'petryk') {
      const own = round.scores.find((score: Inside) => score.player === selfId)?.points ?? 0;
      line = `${icon('cup')}<b>${1 + round.scores.filter((score: Inside) => score.points > own).length}e</b>`;
    }
    fill(chip, line);
    chip.classList.toggle('ready', !round && ready > 0);

    // Uitgeklapt: alles wat er eerst altijd stond.
    const row = (name: string, note: string, look = '') => `<li class="${look}"><span>${safe(name)}</span><small>${note}</small></li>`;
    const you = (id: number) => nameOf(id) + (id === selfId ? ' (jij)' : '');
    const rows = round?.mode === 'ffa' ? round.fighters.map((fighter: Inside) => row(
      fighter.player === null ? nameOfAi(round, fighter) : you(fighter.player), fighter.hearts ? heartsText(fighter.hearts) : 'eruit', fighter.hearts ? 'fighter' : 'out'))
      : round?.mode === 'petryk' ? ranking(round).map((score) => row(you(score.player), `${score.player === round.holder ? icon('leaf') : ''} ${score.points}`, score.player === round.holder ? 'holder' : ''))
      : lobby.players.map(({ id, ready: isReady }: Inside) => row(you(id), isReady ? icon('check') : id === lobby.hostId ? 'host' : '', isReady ? 'ready' : ''));
    fill(list, `${round ? '' : `<header><span><small>Kamercode</small><b>${state.code ?? '…'}</b></span><button type="button" aria-label="Uitnodigen">${icon('share')}</button></header>`}<ul class="players">${rows.join('')}</ul>`);

    // Midden boven: alleen wat je tijdens de ronde nodig hebt.
    const playing = round?.phase === 'playing';
    let status = '';
    let shout = '';
    if (playing && round.mode === 'ffa') {
      const own = round.fighters.find((fighter: Inside) => fighter.body === round.bodyId)?.hearts ?? 0;
      const hunt = ui.ffa.hunt.hidden ? '' : `<span class="v-hunt">${turned(ui.ffa.arrow)}</span>`;
      status = `<strong class="${round.timeLeft <= 30 ? 'hurry' : ''}">${clock(round.timeLeft)}</strong><span class="hearts">${heartsText(own)}</span>${hunt}`;
    }
    if (playing && round.mode === 'petryk') {
      const mine = round.holder === selfId;
      const who = mine ? icon('check') : `${round.holder === null ? '' : `<b>${safe(nameOf(round.holder))}</b>`}${turned(ui.petryk.leafArrow)}`;
      status = `<strong class="${round.timeLeft <= 30 ? 'hurry' : ''}">${clock(round.timeLeft)}</strong><span class="v-leaf${mine ? ' mine' : ''}">${icon('leaf')}${who}</span>`;
      if (round.callLeft) shout = `${icon('child')}${turned(ui.petryk.childArrow)}<b>${round.callLeft}</b>`;
    }
    const { stamina } = game.room;
    const hasBar = playing && stamina && stamina.left < FULL && !ui.stamina.root.hidden;
    const share = hasBar ? Math.round((stamina.left / FULL) * 100) : 0;
    top.hidden = !status && !hasBar;
    fill(top, `${status ? `<p>${status}</p>` : ''}${hasBar ? `<div class="v-run ${ui.stamina.root.className}">${icon('run')}<div><i style="width:${share}%"></i></div></div>` : ''}`);
    call.hidden = !shout;
    fill(call, shout);

    prompt.hidden = ui.prompt.hidden;
    const near = prompt.hidden ? null : game.nearby(game.selfPose());
    if (near) {
      const text = names[near] ? (state.isHost && lobby.mode !== near ? `${names[near]} kiezen` : `Uitleg ${names[near]}`)
        : ({ sign: 'Samen spelen', animal: 'Kies je dier', settings: 'Instellingen', start: lobby.players.find((player: Inside) => player.id === selfId)?.ready ? 'Toch niet klaar' : 'Ik ben klaar' } as Inside)[near];
      fill(prompt, `<i class="v-peck"></i>${safe(text)}`);
    }
  };
  requestAnimationFrame(frame);
}

function nameOfAi(round: Inside, fighter: Inside): string {
  const kind = round.animals.find(({ id }: Inside) => id === fighter.body)?.kind as string;
  const short: Record<string, string> = { pigeon: 'duif', hedgehog: 'egel', frog: 'kikker', rooster: 'haan' };
  return `AI ${short[kind] ?? (kind?.startsWith('rabbit') ? 'konijn' : 'kip')}`;
}

/** Een melding is hooguit een paar woorden. Leeg als je het al ergens anders ziet. */
function shorten(text: string): string {
  if (text.startsWith('Au!')) return '';
  if (text.startsWith('Tip: draai')) return 'Draai je telefoon';
  if (text.startsWith('Gamemode: ')) return text.slice(10).split('.')[0]!;
  if (text.startsWith('Jij hebt het slablaadje')) return 'Houd het vast!';
  if (text.includes('bestuurt nu je dier. ')) return text.split('dier. ')[1]!;
  return text.replace(' landt in de tuin', ' is er').replace(' is weggevlogen', ' is weg');
}

/** De knop om te sluiten staat naast de titel, dus altijd in beeld. */
function head(title: string, button: string): string {
  return `<header class="v-head"><h2>${title}</h2><button type="submit" class="main">${button}</button></header>`;
}

function settings(form: HTMLElement): void {
  const { settings: now } = game;
  const slider = (name: Icon, text: string, min: number, max: number, value: number) =>
    `<label class="v-row">${icon(name)}<span>${text}</span><input type="range" min="${min}" max="${max}" step="0.05" value="${value}"></label>`;
  const choice = (name: Icon, text: string, options: string[], chosen: number) =>
    `<div class="v-row">${icon(name)}<span>${text}</span><div class="choices" style="--n:${options.length}">${options.map((option, i) => `<label><input type="radio" name="${name}"${i === chosen ? ' checked' : ''}>${option}</label>`).join('')}</div></div>`;
  form.innerHTML = `${head('Instellingen', 'Klaar')}<div class="v-rows">
    <label class="v-row">${icon('name')}<span>Naam</span><input type="text" value="${safe(now.name)}"></label>
    ${choice('shoulder', 'Schouder', ['Links', 'Rechts'], 1)}
    ${slider('sound', 'Geluid', 0, 1, now.volume)}
    ${slider('turn', 'Draaien', 0.3, 3, now.sensitivity)}
    ${slider('camera', 'Camera-afstand', 0, 1, 0.5)}
    ${choice('picture', 'Beeld', ['Auto', 'Laag', 'Middel', 'Hoog'], 0)}
  </div>`;
}

function menu(element: HTMLElement): void {
  const tile = (name: Icon, text: string) => `<button type="button">${icon(name)}${text}</button>`;
  const sign = (name: Icon, text: string) => `<li>${icon(name)}${text}</li>`;
  element.innerHTML = `${head('Menu', 'Verder')}<div class="v-tiles">${tile('gear', 'Instellingen')}${tile('help', 'Besturing')}${tile('full', 'Volledig scherm')}${tile('people', 'Spelers beheren')}${tile('home', 'Stop voor iedereen')}</div>
    <ul class="v-signs">${sign('cup', 'jouw plaats')}${sign('people', 'nog in het spel')}${sign('leaf', 'het slablaadje')}${sign('child', 'het kindje roept')}${sign('run', 'zo lang kun je rennen')}${sign('check', 'klaar om te beginnen')}</ul>
    <p class="note">Versie proef · 60 fps</p>`;
  element.querySelector<HTMLElement>('.main')!.onclick = () => ui.close();
}

// --- Medespelers en momenten klaarzetten, voor de schermafbeeldingen ---

const guests: { say(message: Inside): void; seq: number }[] = [];
function guest(name: string, animal: string): void {
  const channel: Inside = { send() {}, close() {}, onMessage: null, onClose: null };
  game.room.accept(channel);
  const say = (message: Inside) => channel.onMessage?.(message);
  say({ type: 'join', v: PROTOCOL_VERSION, name, animal, key: '', open: false });
  guests.push({ say, seq: 0 });
}
setInterval(() => {
  for (const one of guests) one.say({ type: 'input', seq: ++one.seq, input: { moveX: 0, moveZ: 0, yaw: 0, peck: false, jump: false, sprint: false } });
}, 500);

Object.assign(window, { proef: { game, ui, guest, guests } });
