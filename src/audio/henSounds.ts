import type { Heard } from './hearing';

/**
 * Alle geluiden van de kooien en hun kippen. De kippen roepen alleen een naam; hoe het klinkt en hoe vaak het mag, staat hier.
 */
export const HEN_SOUNDS = [
  // Voor elke kip
  'slot', 'deur-open', 'deur-dicht', 'fladder', 'tok', 'kakel', 'schrik', 'tel', 'pik', 'stap', 'plof',
  // 1 tot 3: speurneus, sla en doos
  'speur', 'snor-plop', 'snor-plak', 'knabbel', 'knuffel', 'mijn', 'doos-tok', 'doos-schuif', 'doos-plof',
  // 4 tot 6: boksen, tikken en stoplicht
  'stoot', 'raak', 'omver', 'sterretjes', 'tik', 'hijg', 'klik-groen', 'klik-rood', 'dans',
  // 7 tot 9: auto, salto en toernooi
  'toeter', 'piep-band', 'achteruit', 'hup', 'zoef', 'kop-bonk', 'tada', 'confetti', 'beker',
] as const;

export type HenSound = (typeof HEN_SOUNDS)[number];

/** Laat de kippen horen. Werkt pas nadat er geklikt is, net als alle andere geluiden. */
export class HenSounds {
  start(_context: AudioContext, _output: AudioNode): void {}

  /** `strength` van 0 tot 1: hoe hard ze het doet, bijvoorbeeld hoe hard ze valt. */
  play(_name: HenSound, _heard: Heard, _strength = 1): void {}

  /** De motor van de RC-kip, bij elk beeld. `speed` in meters per seconde, of null als hij uit is. */
  motor(_speed: number | null, _heard: Heard): void {}

  /** Stil, bijvoorbeeld bij een andere tuin. */
  clear(): void {}
}
