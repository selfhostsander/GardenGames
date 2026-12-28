import type { AnimalKind } from '../../sim/animals';

/** Hoe een dier in de kuip zit. */
export interface Seat {
  /** Zo hoog ligt het kussen, zodat ook een klein dier over de rand kijkt. */
  up: number;
  /** Zo ver naar achteren, in meters. */
  back: number;
  /** Boven nul zit het dier achterover, onder nul voorover. */
  lean: number;
}

const RABBIT: Seat = { up: 0.05, back: -0.075, lean: 0 };
const CHICKEN: Seat = { up: 0.045, back: 0.02, lean: 0 };

export const SEATS: Record<AnimalKind, Seat> = {
  // Zijn staart moet over de achterkant heen.
  pigeon: { up: 0.055, back: 0.02, lean: -0.22 },
  'rabbit-brown': RABBIT,
  'rabbit-white': RABBIT,
  'rabbit-dutch': RABBIT,
  'rabbit-lop': RABBIT,
  'chicken-brown': CHICKEN,
  'chicken-white': CHICKEN,
  'chicken-black': CHICKEN,
  rooster: CHICKEN,
  hedgehog: { up: 0.095, back: -0.04, lean: 0 },
  frog: { up: 0.085, back: -0.02, lean: 0 },
};
