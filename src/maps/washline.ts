import { WEATHERS, type Weather } from '../sim/weather';
import type { GardenLook } from './gardenThings';
import { layout } from './layout';
import { round, type Thing } from './thing';

/** De waslijn in de lobbytuin: vijf kledingstukken, en elk hoort bij een soort weer. Pik je er een, dan heb je het aan. */

const { left, right } = layout.washline;
/** Een paal, tot waar de lijn eraan vastzit, en hoeveel de lijn in het midden doorhangt. */
export const washPost = { height: 1.1, radius: 0.034, line: 1.01, sag: 0.05 } as const;

const [dx, dz] = [right.x - left.x, right.z - left.z];
const length = Math.hypot(dx, dz);
/** `turn` draait de lijn, met de voorkant naar het kleed. */
export const washline = { x: (left.x + right.x) / 2, z: (left.z + right.z) / 2, turn: Math.atan2(-dz, dx), length } as const;

/** Waar iets hangt, van -0.5 (links) tot 0.5 (rechts) langs de lijn. */
export const alongLine = (share: number): { x: number; z: number } => ({ x: washline.x + dx * share, z: washline.z + dz * share });
/** Hoe hoog de lijn daar hangt. */
export const lineHeight = (share: number): number => washPost.line - washPost.sag * (1 - 4 * share * share);

/** Waar elk kledingstuk hangt, in meters vanaf het midden. De jas is breed, dus daar zit wat meer ruimte omheen. */
const AT: Record<Weather, number> = { sun: -0.65, rain: -0.255, mist: 0.11, storm: 0.375, night: 0.655 };
export const pegShare = (weather: Weather): number => AT[weather] / length;
export const pegs = Object.fromEntries(WEATHERS.map((weather) => [weather, alongLine(pegShare(weather))])) as Record<Weather, { x: number; z: number }>;

/** Alleen de palen zijn solide: onder de was loop je door. */
export const washThings: readonly Thing<GardenLook>[] = [left, right].map((at): Thing<GardenLook> => ({
  name: 'paal van de waslijn',
  ...at,
  turn: washline.turn,
  shadow: [0.3, 0.3],
  parts: [round('wood', [washPost.radius, washPost.radius, washPost.height], [0, 0, 0], { hidden: true })],
}));
