import './podium.css';
import type { TournamentInfo } from '../sim/tournament';
import { confirmButton } from './buttons';
import { el, setText } from './dom';
import { together } from './messages';
import type { Panel, UiActions, UiState } from './ui';

/** De eindstand van een toernooi. Een klein paneel aan de rand, want het podium in de tuin is de ster. */

/** De host kan pas na zoveel seconden weg van het podium. Zo klikt niemand het per ongeluk weg. */
const BACK_DELAY = 5;

const points = (count: number) => (count === 1 ? '1 punt' : `${count} punten`);

export function podiumPanel(actions: UiActions): Panel {
  const title = el('h2', { tabIndex: -1 });
  // Zo drukt niemand die nog aan het spelen was per ongeluk op een knop.
  title.dataset.focus = '';
  const scores = el('ol', { className: 'final' });
  const left = el('p', { className: 'note' });
  const back = el('button', { type: 'button', className: 'main', hidden: true, onclick: () => actions.backToGarden() }, 'Iedereen terug naar de tuin');
  const leave = confirmButton('Terug naar mijn eigen tuin', 'Je gaat dan weg bij de anderen.', 'Ja, ga weg', () => actions.leaveGarden());
  let mayLeave = false;
  let last: UiState | null = null;
  let shown = '';
  // Wie weggaat, blijft met zijn naam in de eindstand staan.
  const names = new Map<number, string>();
  const nameOf = (player: number) => names.get(player) ?? 'Vertrokken speler';

  const update = (state: UiState) => {
    last = state;
    const { tournament, isHost, selfId, lobby } = state;
    if (tournament?.phase !== 'podium') return;
    for (const { id, name } of lobby.players) names.set(id, name);
    // De plek van de knop blijft vrij, zodat het paneel niet verspringt.
    back.hidden = !isHost;
    back.style.visibility = mayLeave ? '' : 'hidden';
    leave.root.hidden = isHost;
    setText(title, winnerText(tournament, selfId, nameOf));
    setText(left, `Terug naar de tuin over ${tournament.left} s`);
    // Alleen opnieuw maken als er echt iets anders staat, want dit wordt elke seconde aangeroepen.
    const news = JSON.stringify(tournament.scores.map(({ player, points: total, place }) => [place, nameOf(player), total]));
    if (news === shown) return;
    shown = news;
    scores.replaceChildren(...tournament.scores.map(({ player, place, points: total }) =>
      el('li', { className: player === selfId ? 'self' : '' }, el('b', {}, String(place)), el('span', {}, nameOf(player) + (player === selfId ? ' (jij)' : '')), el('strong', {}, points(total)))));
    scores.classList.toggle('many', tournament.scores.length > 4);
  };
  const timer = setTimeout(() => {
    mayLeave = true;
    if (last) update(last);
  }, BACK_DELAY * 1000);
  return { element: el('div', { className: 'eindstand' }, title, scores, el('div', { className: 'after' }, left, back, leave.root)), closed: () => clearTimeout(timer), update };
}

function winnerText({ scores }: TournamentInfo, selfId: number, nameOf: (player: number) => string): string {
  const winners = scores.filter(({ place }) => place === 1).map(({ player }) => player);
  // Meer namen passen niet op een telefoon. Ze staan ook al in de lijst en boven het podium.
  if (winners.length > 3) return `Gelijkspel met ${winners.length} winnaars!`;
  if (winners.length > 1) return `Gelijkspel: ${together(winners.map((player) => (player === selfId ? 'jij' : nameOf(player))))} winnen samen!`;
  if (winners[0] === undefined) return 'Het toernooi is klaar!';
  return winners[0] === selfId ? 'Jij wint het toernooi!' : `${nameOf(winners[0])} wint het toernooi!`;
}
