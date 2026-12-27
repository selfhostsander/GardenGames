import { animalName } from '../sim/animals';
import type { LightInfo, Runner } from '../sim/light';
import { el, setText } from './dom';
import { icon } from './icons';
import { clock } from './petrykHud';

/** Bij een AI-dier staat er altijd AI voor, zodat je het niet met een speler verwart. */
export function runnerName({ player, body }: Runner, { animals }: LightInfo, nameOf: (player: number) => string): string {
  if (player !== null) return nameOf(player);
  const kind = animals.find(({ id }) => id === body)?.kind;
  return kind ? `AI ${animalName(kind)}` : 'AI-dier';
}

export const ownRunner = ({ runners, bodyId }: LightInfo): Runner | undefined => runners.find(({ body }) => body === bodyId);

/** De plaats van een dier. Alleen wie binnen is, heeft er een. */
export const placeOf = ({ runners }: LightInfo, runner: Runner): number | null => (runner.state === 'safe' ? runners.indexOf(runner) + 1 : null);

const metres = (left: number) => `${Math.ceil(left)} m`;

/** Hoe iemand ervoor staat, voor in een lijst. */
export function runnerNote(round: LightInfo, runner: Runner): string {
  const place = placeOf(round, runner);
  if (place) return `${place}e over de finish`;
  if (runner.state === 'out') return `af op ${metres(runner.left)}`;
  return `nog ${metres(runner.left)}`;
}

/** Tijdens Red light, green light boven in beeld: groot welk licht het is, en daaronder de tijd en hoever je nog moet. */
export class LightHud {
  readonly root = el('section', { className: 'petryk light', hidden: true });
  /** Een rode rand om het beeld bij rood licht, voor wie naar zijn dier kijkt. */
  readonly edge = el('div', { className: 'red-edge', hidden: true });
  private readonly goText = el('b');
  private readonly stopText = el('b');
  private readonly go = el('p', { className: 'lamp go' }, icon('run'), this.goText);
  private readonly stop = el('p', { className: 'lamp stop' }, icon('hand'), this.stopText);
  private readonly time = el('strong', { className: 'time' });
  private readonly line = el('span');

  constructor() {
    this.time.setAttribute('role', 'timer');
    this.time.setAttribute('aria-label', 'Resterende tijd');
    this.root.append(this.go, this.stop, el('p', {}, this.time, this.line));
  }

  update(round: LightInfo | null): void {
    const isPlaying = round?.phase === 'playing';
    const isRed = isPlaying && round.light === 'red';
    this.root.hidden = !isPlaying;
    const own = round && ownRunner(round);
    const runs = own?.state === 'running';
    this.edge.hidden = !isRed || !runs;
    // Wie binnen of af is, hoeft niets te doen.
    setText(this.goText, runs ? 'Groen: rennen!' : 'Groen licht');
    setText(this.stopText, runs ? 'Rood: sta stil!' : 'Rood licht');
    if (!round) return;
    this.go.hidden = isRed;
    this.stop.hidden = !isRed;
    setText(this.time, clock(round.timeLeft));
    this.time.classList.toggle('hurry', round.timeLeft <= 30);
    const place = own && placeOf(round, own);
    const running = round.runners.filter(({ state }) => state === 'running').length;
    setText(this.line, place ? `Je bent ${place}e. Hier ben je veilig!` : own && runs ? `Nog ${metres(own.left)}` : `Je kijkt mee. Nog ${running} op de baan`);
  }
}
