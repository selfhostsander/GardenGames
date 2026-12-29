import { alongLine, pegs } from '../maps/washline';
import { ANIMALS, type AnimalKind } from '../sim/animals';
import type { WashState } from '../sim/washing';
import { WEATHERS, type Weather } from '../sim/weather';

/** Foto's van de waslijn in de lobby, en van elk kledingstuk aan elk dier. */

type Place = readonly [x: number, y: number, z: number];
interface Dressed { kind: AnimalKind; x: number; z: number; yaw: number; speed?: number; act?: { pecks?: number; up?: number } }
export interface WashShot {
  from?: Place;
  to?: Place;
  view?: number;
  follow?: { pitch: number; side: -1 | 0 | 1 };
  animals?: readonly Dressed[];
  freeze?: number;
  /** Hoe het met de was staat. Wie iets aanheeft, is het dier met dat nummer in `animals`. */
  wash?: WashState;
  /** Alle dieren hebben dit aan. */
  wears?: Weather;
}

const kinds = ANIMALS.map(({ kind }) => kind);
/** Alle elf in twee rijen. `yaw` is waar ze heen kijken. */
const everyone = (yaw: number, act?: Dressed['act']): Dressed[] => kinds.map((kind, i) => ({ kind, x: i < 6 ? (i - 2.5) * 0.5 : (i - 8) * 0.5, z: i < 6 ? 2.05 : 2.75, yaw, act }));
const GROUP: WashShot = { from: [0, 1.15, 4.75], to: [0, 0.2, 2.42], view: 38 };
const middle = alongLine(0);

export const WASH_SHOTS: Record<string, WashShot> = {
  waslijn: { follow: { pitch: 0.12, side: 1 }, animals: [{ kind: 'pigeon', x: 1.4, z: 2.6, yaw: -0.75 }] },
  'waslijn-kleed': { from: [0.25, 1.3, 4.95], to: [0.9, 0.5, 0], view: 62 },
  'waslijn-dichtbij': { from: [middle.x - 0.85, 0.85, middle.z + 1.45], to: [middle.x, 0.7, middle.z], view: 52 },
  'waslijn-achter': { from: [middle.x + 0.9, 0.8, middle.z - 1.4], to: [middle.x, 0.7, middle.z], view: 56 },
  'kleren-aan': { follow: { pitch: 0.2, side: 1 }, animals: [{ kind: 'pigeon', x: 0.2, z: 3.2, yaw: 0 }], wears: 'storm' },
  'waslijn-onder': { follow: { pitch: 0.05, side: 1 }, animals: [{ kind: 'chicken-white', x: pegs.mist.x - 0.25, z: pegs.mist.z + 0.42, yaw: -0.53 }] },
  'waslijn-storm': { from: [middle.x - 0.85, 0.85, middle.z + 1.45], to: [middle.x, 0.7, middle.z], view: 52, wash: { weather: 'storm', wearer: 0 }, animals: [{ kind: 'rabbit-brown', x: middle.x - 0.35, z: middle.z + 0.6, yaw: 0.6 }] },
};
for (const weather of WEATHERS) {
  WASH_SHOTS[`kleren-${weather}`] = { ...GROUP, wears: weather, animals: everyone(Math.PI - 0.65) };
  WASH_SHOTS[`kleren-${weather}-achter`] = { ...GROUP, wears: weather, animals: everyone(0.45) };
  WASH_SHOTS[`kleren-${weather}-pikt`] = { ...GROUP, wears: weather, animals: everyone(Math.PI / 2 + 0.2, { pecks: 1 }), freeze: 0.215 };
  WASH_SHOTS[`kleren-${weather}-springt`] = { ...GROUP, wears: weather, animals: everyone(Math.PI / 2 + 0.2, { up: 0.2 }), freeze: 0.3 };
  for (const kind of kinds) {
    WASH_SHOTS[`kleren-${weather}-${kind}`] = { from: [0, 0.6, 3.95], to: [0, 0.3, 2.3], view: 34, wears: weather, animals: [2.55, Math.PI / 2, 0.3].map((yaw, i) => ({ kind, x: (i - 1) * 0.5, z: 2.3, yaw })) };
  }
}
