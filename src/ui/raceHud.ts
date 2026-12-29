import type { Dashboard } from '../input/controls';
import type { TiltState } from '../input/motion';
import { animalName } from '../sim/animals';
import { CARS } from '../sim/cars';
import { LAPS, type RaceInfo, type Racer } from '../sim/race';
import { raceItemName, type RaceItem } from '../sim/raceItems';
import { el, setText } from './dom';
import { icon } from './icons';
import { clock } from './petrykHud';

/** Bij een AI-dier staat er altijd AI voor, zodat je het niet met een speler verwart. */
export function racerName({ player, body }: Racer, { animals }: RaceInfo, nameOf: (player: number) => string): string {
  if (player !== null) return nameOf(player);
  const kind = animals.find(({ id }) => id === body)?.kind;
  return kind ? `AI ${animalName(kind)}` : 'AI-dier';
}

export const ownRacer = ({ racers, bodyId }: RaceInfo): Racer | undefined => racers.find(({ body }) => body === bodyId);
/** De lijst van de host staat al op volgorde. */
export const racePlace = ({ racers }: RaceInfo, racer: Racer): number => racers.indexOf(racer) + 1;

/** Een eindtijd zoals 1:52,3. */
export const raceTime = (tenths: number): string => `${clock(Math.floor(tenths / 10))},${tenths % 10}`;

/** Hoe iemand ervoor staat, voor in een lijst. */
export const racerNote = (racer: Racer): string => (racer.time === null ? `nog ${racer.left} m` : raceTime(racer.time));

export const carName = ({ car }: Racer): string => CARS.find(({ kind }) => kind === car)!.name;

/** Hoe je op een telefoon stuurt, en waarom als dat niet met kantelen kan. */
export const steerNote: Record<TiltState, string> = {
  off: 'Stuur met de stuurbalk',
  ask: 'Je telefoon vraagt of dat mag',
  waiting: 'Kantel je telefoon om te sturen',
  on: 'Kantel je telefoon om te sturen',
  refused: 'Kantelen mag niet van je telefoon. Stuur met de stuurbalk.',
  none: 'Kantelen kan niet op dit apparaat. Stuur met de stuurbalk.',
  lost: 'Kantelen werkt niet meer. Stuur met de stuurbalk.',
};

/** Tijdens een race: boven je plaats en ronde, onder je item, en in het midden wat je nu meteen moet weten. */
export class RaceHud {
  readonly root = el('section', { className: 'petryk race', hidden: true });
  /** Alleen met muis en toetsenbord. Op een telefoon staat het item op de knop. */
  readonly slot = el('section', { className: 'race-slot for-mouse', hidden: true });
  readonly alert = el('p', { className: 'race-alert', hidden: true });
  readonly choice = el('section', { className: 'race-choice', hidden: true });
  private readonly place = el('strong', { className: 'time' });
  private readonly lap = el('span');
  private readonly rush = el('p', { className: 'call', hidden: true });
  private readonly itemIcon = el('span', { className: 'race-item' });
  private readonly itemName = el('b');
  private readonly carText = el('strong');
  private shown: RaceItem | null | undefined;
  private mole = false;
  private back: number | null = null;

  private readonly steerText = el('span');
  private readonly wheel = icon('wheel');
  private readonly allow: HTMLButtonElement;

  constructor(allowTilt: () => void) {
    // Een gewone klik: alleen dan mag een iPhone om toestemming vragen.
    this.allow = el('button', { type: 'button', className: 'main', onclick: allowTilt }, 'Stuur door te kantelen');
    this.alert.setAttribute('role', 'status');
    this.root.append(this.place, el('p', {}, this.lap), this.rush);
    this.slot.append(this.itemIcon, this.itemName, el('kbd', {}, 'E'));
    this.choice.append(el('span', {}, 'Jouw auto'), this.carText,
      el('span', { className: 'for-mouse' }, el('kbd', {}, 'E'), ' voor een andere'), 
      el('div', { className: 'race-steer for-touch' }, this.allow, el('p', {}, this.wheel, this.steerText)));
    this.setItem(null);
  }

  update(round: RaceInfo | null): void {
    const own = round && ownRacer(round);
    const isPlaying = round?.phase === 'playing';
    this.root.hidden = !isPlaying;
    this.slot.hidden = !isPlaying || !own || own.time !== null;
    this.choice.hidden = round?.phase !== 'counting' || !own;
    this.back = isPlaying ? round.back : null;
    if (!isPlaying) this.mole = false;
    this.warn();
    if (!round) return;
    const { timeLeft } = round;
    if (own) {
      setText(this.carText, carName(own));
      setText(this.place, `${racePlace(round, own)}e / ${round.racers.length}`);
      setText(this.lap, own.time === null ? `Ronde ${own.lap} van ${LAPS}` : `Binnen in ${raceTime(own.time)}`);
    } else {
      setText(this.place, 'RC-race');
      setText(this.lap, `Ronde ${round.racers[0]?.lap ?? 1} van ${LAPS}`);
    }
    this.rush.hidden = timeLeft === null;
    setText(this.rush, `Nog ${timeLeft ?? 0} seconden`);
  }

  /** In het startvak zie je alvast hoe je stuurt. */
  showSteering({ tilt, steer }: Dashboard): void {
    this.allow.hidden = tilt !== 'ask';
    setText(this.steerText, steerNote[tilt]);
    this.wheel.toggleAttribute('hidden', tilt !== 'on' && tilt !== 'waiting');
    this.wheel.style.setProperty('--turn', `${(steer * 90).toFixed(1)}deg`);
  }

  setItem(item: RaceItem | null): void {
    if (item === this.shown) return;
    this.shown = item;
    this.itemIcon.replaceChildren(icon(item ?? 'box'));
    setText(this.itemName, item ? raceItemName(item) : 'Geen item');
    this.slot.classList.toggle('empty', item === null);
  }

  /** Of er van achteren een mol aankomt. */
  setMole(near: boolean): void {
    if (near === this.mole) return;
    this.mole = near;
    this.warn();
  }

  private warn(): void {
    this.alert.hidden = !this.mole && this.back === null;
    if (this.mole) setText(this.alert, 'Pas op, een mol achter je!');
    else if (this.back !== null) setText(this.alert, `Terug op de baan over ${this.back}`);
  }
}
