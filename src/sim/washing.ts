import { pegs } from '../maps/washline';
import type { GameMap } from '../maps/types';
import { STEP, lookOf, wrapAngle } from './pigeon';
import type { Place } from './round';
import { WEATHERS, type Weather } from './weather';

/** Zo dichtbij moet je staan om iets van de lijn te trekken, en zo ver mag je ernaast kijken. */
export const WASH_REACH = 0.62;
const WASH_ANGLE = 1.05;
/** Zoveel seconden na een wissel blijft alles hangen. Anders flikkert de lucht als twee spelers tegelijk pikken. */
export const WASH_REST = 3;
/** Wie recht onder een kledingstuk staat, kijkt er altijd naar. */
const UNDER = 0.14;

/** Wat er over het netwerk gaat, als deel van de lobby. */
export interface WashState {
  weather: Weather;
  /** Wie het kledingstuk van dit weer aanheeft, of null als het gewoon aan de lijn hangt. */
  wearer: number | null;
}

/** Wat er aan de lijn mist. */
export const missing = ({ weather, wearer }: WashState): Weather | null => (wearer === null ? null : weather);

/** Iets aan de lijn waar je naar kijkt, en hoeveel je ernaast kijkt. */
export interface Aim {
  weather: Weather;
  off: number;
}

/** Het kledingstuk waar je vanaf hier bij kunt en waar je het rechtst naar kijkt. `gone` hangt er niet. */
export function aimAtWash(map: GameMap, from: Place, gone: Weather | null): Aim | null {
  if (map.id !== 'garden') return null;
  let best: Aim | null = null;
  let lowest = Infinity;
  for (const weather of WEATHERS) {
    const { x, z } = pegs[weather];
    const away = Math.hypot(x - from.x, z - from.z);
    if (weather === gone || away > WASH_REACH) continue;
    const off = away < UNDER ? 0 : Math.abs(wrapAngle(Math.atan2(from.x - x, from.z - z) - lookOf(from)));
    // Onder de lijn hangt er van alles recht voor je. Dan is het dichtstbijzijnde bedoeld.
    if (off > WASH_ANGLE || off + away * 0.5 >= lowest) continue;
    [best, lowest] = [{ weather, off }, off + away * 0.5];
  }
  return best;
}

/** De was: welk weer het is en wie er wat van aanheeft. Alleen de host gebruikt dit. */
export class Washing implements WashState {
  weather: Weather = 'sun';
  wearer: number | null = null;
  private rest = 0;

  tick(): void {
    this.rest = Math.max(0, this.rest - STEP);
  }

  /** Trekt iets van de lijn. Kort na een vorige wissel gebeurt er niets: dan schommelt de was alleen. */
  take(id: number, weather: Weather): boolean {
    if (this.rest > 0 || weather === missing(this)) return false;
    [this.weather, this.wearer, this.rest] = [weather, id, WASH_REST];
    return true;
  }

  /** Wie weggaat of geraakt wordt, is zijn kledingstuk kwijt. Het weer blijft. */
  drop(id: number): void {
    if (this.wearer === id) this.wearer = null;
  }
}
