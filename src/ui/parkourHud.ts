import { roundMaps } from '../maps/rounds';
import { climberPlace, type Climber, type ParkourInfo } from '../sim/parkour';
import { el, setText } from './dom';
import { clock } from './petrykHud';

const TOTAL = roundMaps.parkour.course.checkpoints.length;

/** Een tijd in tienden van seconden, zoals 1:05,3. */
export const exactClock = (tenths: number) => `${clock(Math.floor(tenths / 10))},${tenths % 10}`;

export const ownClimber = ({ climbers, bodyId }: ParkourInfo): Climber | undefined => climbers.find(({ body }) => body === bodyId);

export const checkpointsText = ({ had }: Climber) => `${Math.min(had, TOTAL)} van ${TOTAL}`;

/** Hoe iemand ervoor staat, voor in een lijst. */
export const climberNote = (climber: Climber): string =>
  climber.time !== null ? `binnen in ${exactClock(climber.time)}` : climber.had ? `controlepunt ${checkpointsText(climber)}` : 'nog geen controlepunt';

/** Waar je na een val weer staat. */
export const backText = ({ had }: Climber): string => (had ? `Terug naar controlepunt ${had}` : 'Terug naar de start');

/** Wat er bij een oefenronde over je beste tijd te zeggen is. `before` is de beste tijd van voor deze ronde. */
export function recordText(time: number, before: number | null): string {
  if (before === null) return 'Dit is nu je beste tijd. Kun je hem verbeteren?';
  return time < before ? `Een nieuwe beste tijd! De vorige was ${exactClock(before)}.` : `Je beste tijd blijft ${exactClock(before)}.`;
}

/** Tijdens Parkour boven in beeld: hoelang het nog duurt, hoever je bent en op welke plaats. */
export class ParkourHud {
  readonly root = el('section', { className: 'petryk parkour', hidden: true });
  private readonly time = el('strong', { className: 'time' });
  private readonly line = el('span');
  private readonly note = el('small');
  private readonly call = el('p', { className: 'call', hidden: true });

  constructor() {
    this.time.setAttribute('role', 'timer');
    this.time.setAttribute('aria-label', 'Resterende tijd');
    this.root.append(this.time, this.line, this.note, this.call);
  }

  /** `best` is je beste tijd tot nu toe, in tienden van seconden. */
  update(round: ParkourInfo | null, best: number | null): void {
    this.root.hidden = round?.phase !== 'playing';
    if (!round) return;
    const { climbers, timeLeft, lastCall } = round;
    setText(this.time, clock(timeLeft));
    this.time.classList.toggle('hurry', timeLeft <= 30);
    const own = ownClimber(round);
    const busy = climbers.filter(({ time }) => time === null).length;
    const place = own && `${climberPlace(climbers, own)}e`;
    setText(this.line, !own ? 'Je kijkt mee' : own.time === null ? `Controlepunt ${checkpointsText(own)}` : `Je bent ${place} binnen in ${exactClock(own.time)}!`);
    const since = `${clock(round.time)} onderweg`;
    setText(this.note, !own || own.time !== null ? `Nog ${busy} op de baan`
      : climbers.length > 1 ? `${place} van ${climbers.length} · ${since}` : `${since}${best === null ? '' : ` · beste tijd ${exactClock(best)}`}`);
    const hurries = lastCall && own?.time === null;
    this.call.hidden = !own?.fallen && !hurries;
    setText(this.call, own?.fallen ? `Gevallen! ${backText(own)}` : `Nog ${timeLeft} ${timeLeft === 1 ? 'seconde' : 'seconden'}!`);
  }
}
