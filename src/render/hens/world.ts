import type { HenSound } from '../../audio/henSounds';
import type { GameMap } from '../../maps/types';
import type { Spot } from '../../sim/walker';

/** Een speler, zoals een kip die ziet. */
export interface HenGuest extends Spot {
  id: number;
  y: number;
  yaw: number;
  pecks: number;
  /** Meter per seconde, zoals zijn eigen computer hem doorgeeft. Achteruit is negatief. */
  speed?: number;
  /** Zoveel seconden is hij nog nat van de tuinslang. */
  wet?: number;
  /** Heeft zich klaar gemeld bij Start. */
  ready: boolean;
  /** Bij een toernooi zien de losse kippen elkaar ook als bezoek. Wie een kip tikt, laat haar zo schrikken. */
  poke?(from: Spot): void;
}

/** Alles wat een kip in dit beeld van de tuin weet. */
export interface HenWorld {
  dt: number;
  /** Seconden, loopt altijd door. */
  time: number;
  /** Deze speler wil liever weinig beweging. Laat dan wilde en herhaalde bewegingen weg, en houd het rustig. */
  calm: boolean;
  /** Een telefoon of trage computer: minder losse onderdelen. */
  simple: boolean;
  map: GameMap;
  guests: readonly HenGuest[];
  /** Zoveel spelers zijn er klaar. */
  ready: number;
  /** Seconden tot het spel begint, of null als er niet afgeteld wordt. */
  count: number | null;
  camera: { x: number; y: number; z: number };
  /** Of jouw camera deze plek nu in beeld heeft. */
  sees(x: number, y: number, z: number): boolean;
  /** Hoogte van de grond, ook boven op een lage rand zoals die van de zandbak. */
  floor(x: number, z: number): number;
  /** Andere kippen die los rondlopen. */
  others: readonly Spot[];
  /** Laat iets horen op deze plek. */
  play(sound: HenSound, at: { x: number; y: number; z: number }, strength?: number): void;
  /** De motor, elk beeld opnieuw. Zie `HenSounds.motor`. */
  motor(speed: number | null, at: { x: number; y: number; z: number }): void;
}

/** Het deurtje van haar kooi. De kip zegt wat ze wil, de kooi beweegt. */
export interface CageDoor {
  wants: boolean;
  /** 0 is dicht, 1 is helemaal open. */
  readonly open: number;
  /** Meteen in de goede stand, zonder geluid: de kip staat ook ineens ergens anders. */
  snap?(): void;
  /** Er tikt iemand tegen de tralies: het slotje schommelt. */
  rattle?(strength: number): void;
}
