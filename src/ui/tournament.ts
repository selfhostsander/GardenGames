import './tournament.css';
import type { ImpostorInfo } from '../sim/impostor';
import { modeName, type GameMode } from '../sim/modes';
import {
  IMPOSTOR_LIMIT, LONG, OTHER_POINTS, PLACE_POINTS, SEEKER_LIMIT, SHORT, TOURNAMENT_PLAYERS, ALL_GAMES, mustChoose, pickGames, type TournamentInfo, type TournamentScore,
} from '../sim/tournament';
import { confirmButton } from './buttons';
import { el, setText } from './dom';
import { together } from './messages';
import { arrow, clock } from './petrykHud';
import type { Panel, UiActions, UiState } from './ui';

/** Alles wat je van een toernooi ziet: het menu bij de voerbak, de tussenstand en het erepodium. */

/** De host kan pas na zoveel seconden weg van het erepodium. Zo klikt niemand het per ongeluk weg. */
const BACK_DELAY = 5;

const [FIRST, SECOND, THIRD] = PLACE_POINTS;

const rules = [
  'Jullie spelen meerdere spellen achter elkaar, met steeds een tussenstand.',
  'De volgorde is willekeurig. Pas bij de tussenstand zie je welk spel er volgt.',
  `Per spel krijg je ${FIRST} punten voor de 1e plaats, ${SECOND} voor de 2e, ${THIRD} voor de 3e en ${OTHER_POINTS} als je lager staat. AI-dieren tellen niet mee.`,
  `Bij Hide & seek krijgt de zoeker ${FIRST} punten als iedereen gevonden is, en anders 1 punt per gevonden speler, met een maximum van ${SEEKER_LIMIT}.`,
  `Impostor Finder stopt na ${IMPOSTOR_LIMIT / 60} minuten. Wie dan nog leeft, deelt de 1e plaats.`,
  'Wie de meeste punten heeft, wint. Is dat gelijk, dan telt wie de meeste spellen won.',
  'Kom je later binnen? Dan speel je vanaf het volgende spel mee.',
  `Je hebt minstens ${TOURNAMENT_PLAYERS} spelers nodig.`,
];

/** "Kort toernooi met 3 spellen" */
export const tournamentName = (games: readonly GameMode[]) => `${games.length === SHORT ? 'Kort' : 'Lang'} toernooi met ${games.length} spellen`;

const ruleList = () => el('ul', { className: 'rules' }, ...rules.map((rule) => el('li', {}, rule)));

/** De host kiest hier een toernooi. Een gast ziet de regels en wat er gekozen is. */
export const tournamentPanel = (state: UiState, actions: UiActions, close: () => void, all: readonly GameMode[] = ALL_GAMES): Panel =>
  (state.isHost ? choosePanel(state, actions, close, all) : guestPanel(close));

function guestPanel(close: () => void): Panel {
  const status = el('p', { className: 'note' });
  const button = el('button', { type: 'button', className: 'quiet beside', onclick: close }, 'Sluiten');
  button.dataset.focus = '';
  return {
    element: el('div', {}, el('h2', {}, 'Toernooi'), status, ruleList(), button),
    update: ({ lobby: { tournament, mode } }) => setText(status, tournament
      ? `${tournamentName(tournament)} gekozen: ${together(tournament.map(modeName))}. Beginnen doe je bij de voerbak Start.`
      : `Nu is ${modeName(mode)} gekozen. Alleen de host kan een toernooi kiezen.`),
  };
}

function choosePanel({ lobby }: UiState, actions: UiActions, close: () => void, all: readonly GameMode[]): Panel {
  let size: number = lobby.tournament?.length ?? SHORT;
  let chosen: GameMode[] = [...(lobby.tournament ?? [])];
  const sizes = el('div', { className: 'choices' }, ...([[SHORT, 'Kort'], [LONG, 'Lang']] as const).map(([count, name]) => {
    const input = el('input', { type: 'radio', name: 'size', value: String(count), checked: count === size, onchange: () => { size = count; show(); } });
    if (input.checked) input.dataset.focus = '';
    return el('label', {}, input, `${name} (${count} spellen)`);
  }));
  sizes.setAttribute('role', 'radiogroup');
  sizes.setAttribute('aria-label', 'Hoe lang');
  const boxes = all.map((mode) => {
    const input = el('input', {
      type: 'checkbox', value: mode, checked: chosen.includes(mode),
      onchange: () => { chosen = input.checked ? [...chosen, mode] : chosen.filter((other) => other !== mode); show(); },
    });
    return { mode, input };
  });
  const games = el('div', { className: 'choices games' }, ...boxes.map(({ mode, input }) => el('label', {}, input, modeName(mode))));
  games.setAttribute('role', 'group');
  games.setAttribute('aria-label', 'Spellen');
  const status = el('p', { className: 'note' });
  status.setAttribute('role', 'status');
  const submit = el('button', { type: 'submit', className: 'main beside' }, 'Kies dit toernooi');

  const show = () => {
    const picks = mustChoose(size, all);
    const left = size - chosen.length;
    games.hidden = !picks;
    // Zijn er genoeg, dan moet er eerst een uit voordat je een ander kiest.
    for (const { input } of boxes) input.disabled = left <= 0 && !input.checked;
    setText(status, !picks ? `Alle ${size} spellen doen mee, in een willekeurige volgorde.`
      : left > 0 ? `Kies nog ${left} ${left === 1 ? 'spel' : 'spellen'}.`
      : left < 0 ? `Dat zijn er te veel: haal er ${-left} weg.` : 'Klaar! De volgorde wordt geloot.');
    submit.disabled = pickGames(size, chosen, all) === null;
  };
  show();
  const form = el('form', {
    className: 'cup',
    onsubmit: (event) => {
      event.preventDefault();
      const selection = pickGames(size, chosen, all);
      if (!selection) return;
      actions.setTournament(selection);
      close();
    },
  },
    el('h2', {}, 'Toernooi'), sizes, games, status, submit,
    el('details', {}, el('summary', {}, 'Zo werkt het'), ruleList()),
    el('button', { type: 'button', className: 'quiet cancel', onclick: close }, 'Toch niet'),
  );
  return { element: form, update: () => {} };
}

// --- Tussenstand en erepodium ---

const nameIn = ({ lobby }: UiState, player: number) => lobby.players.find(({ id }) => id === player)?.name ?? 'Vertrokken speler';
const points = (count: number) => (count === 1 ? '1 punt' : `${count} punten`);

/** Tussen twee spellen de stand, en na het laatste spel het erepodium. */
export function standingsPanel(actions: UiActions): Panel {
  const title = el('h2', { tabIndex: -1 });
  // Zo drukt niemand die nog aan het spelen was per ongeluk op een knop.
  title.dataset.focus = '';
  const progress = el('p', { className: 'note' });
  const scores = el('div', { className: 'scores' });
  const label = el('span');
  const next = el('strong');
  const left = el('span', { className: 'left' });
  const coming = el('div', { className: 'coming' }, label, next, left);
  const back = el('button', { type: 'button', className: 'main', hidden: true, onclick: () => actions.backToGarden() }, 'Iedereen terug naar de tuin');
  const stop = confirmButton('Stop het toernooi', 'Het toernooi stopt dan voor iedereen, en de punten zijn weg.', 'Ja, stop', () => actions.backToGarden());
  const leave = confirmButton('Terug naar mijn eigen tuin', 'Je doet dan niet meer mee aan dit toernooi.', 'Ja, ga weg', () => actions.leaveGarden());
  let shown = '';
  let mayLeave = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const update = (state: UiState) => {
    const { tournament, isHost } = state;
    if (!tournament) return;
    const isDone = tournament.phase === 'podium';
    if (isDone) timer ??= setTimeout(() => { mayLeave = true; back.hidden = !isHost; }, BACK_DELAY * 1000);
    back.hidden = !isHost || !isDone || !mayLeave;
    stop.root.hidden = !isHost || isDone;
    leave.root.hidden = isHost;
    setText(title, isDone ? winnerText(state, tournament) : 'Tussenstand');
    setText(progress, isDone ? 'De eindstand van het toernooi:' : `Spel ${tournament.game} van ${tournament.size} is gespeeld`);
    setText(label, isDone ? 'Terug naar de tuin' : 'Volgend spel');
    next.hidden = !tournament.next;
    setText(next, tournament.next ? modeName(tournament.next) : '');
    setText(left, `over ${tournament.left} s`);
    // Alleen opnieuw maken als er echt iets anders staat, anders begint de beweging elke seconde opnieuw.
    const news = JSON.stringify([tournament.phase, tournament.scores, tournament.scores.map(({ player }) => nameIn(state, player))]);
    if (news === shown) return;
    shown = news;
    scores.replaceChildren(...(isDone ? [podium(state, tournament)] : []), table(state, tournament));
  };
  return {
    element: el('div', { className: 'standings' }, el('div', { className: 'heading' }, title, progress), scores, el('div', { className: 'after' }, coming, back, stop.root, leave.root)),
    closed: () => clearTimeout(timer),
    update,
  };
}

function winnerText(state: UiState, { scores }: TournamentInfo): string {
  const winners = scores.filter(({ place }) => place === 1).map(({ player }) => player);
  if (winners.length > 1) return `Gelijkspel: ${together(winners.map((player) => (player === state.selfId ? 'jij' : nameIn(state, player))))} winnen samen!`;
  return winners[0] === state.selfId ? 'Jij wint het toernooi!' : `${nameIn(state, winners[0]!)} wint het toernooi!`;
}

/** De top 3 op een trap: de winnaar staat in het midden. Wie gelijk staat, deelt een tree. */
function podium(state: UiState, { scores }: TournamentInfo): HTMLElement {
  const steps = [2, 1, 3].flatMap((place) => {
    const here = scores.filter((score) => score.place === place);
    if (!here.length) return [];
    return [el('div', { className: `step place-${place}` },
      ...here.map(({ player }) => el('b', { className: player === state.selfId ? 'self' : '' }, nameIn(state, player))),
      el('div', { className: 'block' }, el('strong', {}, String(place)), el('small', {}, points(here[0]!.points))),
    )];
  });
  return el('div', { className: 'podium' }, ...steps);
}

function table(state: UiState, { scores }: TournamentInfo): HTMLElement {
  const head = el('tr', {}, ...['', 'Speler', 'Dit spel', 'Totaal'].map((text) => el('th', { scope: 'col' }, text)));
  return el('table', {}, el('thead', {}, head), el('tbody', {}, ...scores.map((score) => scoreRow(state, score))));
}

function scoreRow(state: UiState, { player, place, moved, gained, points: total }: TournamentScore): HTMLElement {
  const isSelf = player === state.selfId;
  const steps = Math.abs(moved);
  const change = el('span', { className: moved > 0 ? 'moved up' : 'moved down', hidden: moved === 0 }, arrow(), String(steps));
  change.querySelector<HTMLElement>('.arrow')!.hidden = false;
  change.setAttribute('role', 'img');
  change.setAttribute('aria-label', `${steps} ${moved > 0 ? 'gestegen' : 'gedaald'}`);
  return el('tr', { className: isSelf ? 'self' : '' },
    el('td', {}, String(place)),
    el('td', {}, nameIn(state, player) + (isSelf ? ' (jij)' : ''), change),
    el('td', {}, `+${gained}`),
    el('td', {}, String(total)),
  );
}

/** De klok van Impostor Finder. Buiten een toernooi heeft dat spel geen tijdslimiet, en zie je dus niets. */
export class ImpostorClock {
  readonly root = el('section', { className: 'petryk', hidden: true });
  private readonly time = el('strong', { className: 'time' });

  constructor() {
    this.time.setAttribute('role', 'timer');
    this.time.setAttribute('aria-label', 'Resterende tijd');
    this.root.append(this.time);
  }

  update(round: ImpostorInfo | null): void {
    const timeLeft = round?.timeLeft ?? null;
    this.root.hidden = timeLeft === null || round?.phase !== 'playing';
    if (timeLeft === null) return;
    setText(this.time, clock(timeLeft));
    this.time.classList.toggle('hurry', timeLeft <= 30);
  }
}
