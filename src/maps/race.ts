import { raceLayout } from './raceLayout';
import { raceThings } from './raceThings';
import { raceTrack } from './raceTrack';
import { createTerrain, topOf, withTop } from './terrain';
import { collidersOf } from './thing';
import type { Collider, RaceMap } from './types';

const { bounds, pool, shed, house, bridge, hedge, thicket, thicketHeight, hills, podium } = raceLayout;
const { door, wall } = shed;
/** Hier spring je nooit overheen, en ook de camera kijkt er niet overheen. */
const TALL = 4;

/** Van 1 naar 0, zonder knik aan het begin of het eind. */
const fade = (t: number) => (t <= 0 ? 1 : t >= 1 ? 0 : 1 - t * t * (3 - 2 * t));
const rolling = createTerrain(hills);
/** Onder de plankenbrug zit een heuveltje: zo rijdt en loopt iedereen er vanzelf overheen. */
const terrain = withTop((x, z) => {
  const half = (bridge.maxX - bridge.minX) / 2;
  const along = (x - bridge.minX - half) / half;
  const rise = Math.abs(along) < 1 ? bridge.height * (1 - along * along) ** 2 * fade((Math.abs(z - bridge.z) - bridge.wide) / bridge.slope) : 0;
  return rolling(x, z) + rise;
}, topOf(rolling) + bridge.height);

const between = (minX: number, maxX: number, minZ: number, maxZ: number, height: number, base?: number): Collider => ({
  kind: 'box', x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, halfW: (maxX - minX) / 2, halfD: (maxZ - minZ) / 2, height, ...(base === undefined ? {} : { base }),
});

const [doorLeft, doorRight] = [door.x - door.width / 2, door.x + door.width / 2];
const frontInside = shed.maxZ - wall;
const { wide, height: rim } = pool.rim;

const colliders: Collider[] = [
  between(shed.minX, shed.minX + wall, shed.minZ, shed.maxZ, TALL),
  between(shed.maxX - wall, shed.maxX, shed.minZ, shed.maxZ, TALL),
  between(shed.minX, shed.maxX, shed.minZ, shed.minZ + wall, TALL),
  between(shed.minX, doorLeft, frontInside, shed.maxZ, TALL),
  between(doorRight, shed.maxX, frontInside, shed.maxZ, TALL),
  between(doorLeft, doorRight, frontInside, shed.maxZ, TALL, door.height),
  between(shed.minX - shed.eaves, shed.maxX + shed.eaves, shed.minZ - shed.eaves, shed.maxZ + shed.eaves, TALL, shed.height),
  // Een regenpijp steekt iets uit.
  between(house.minX, house.maxX, house.minZ, house.maxZ + 0.06, TALL),
  between(house.step.x - house.step.halfW, house.step.x + house.step.halfW, house.maxZ, house.maxZ + house.step.deep, house.step.height),
  between(pool.minX - wide, pool.minX, pool.minZ - wide, pool.maxZ + wide, rim),
  between(pool.maxX, pool.maxX + wide, pool.minZ - wide, pool.maxZ + wide, rim),
  between(pool.minX, pool.maxX, pool.minZ - wide, pool.minZ, rim),
  between(pool.minX, pool.maxX, pool.maxZ, pool.maxZ + wide, rim),
  between(hedge.x - hedge.width / 2, hedge.x + hedge.width / 2, hedge.z - hedge.depth / 2, hedge.z + hedge.depth / 2, hedge.height),
  ...thicket.map(({ x, z, r }): Collider => ({ kind: 'circle', x, z, r, height: thicketHeight })),
  ...raceThings.flatMap((thing) => collidersOf(thing, terrain(thing.x, thing.z))),
];

const base = { id: 'race', bounds, terrain, interactables: [], haze: 0.45, spawn: { x: 3, z: 9, radius: 1, yaw: Math.PI }, podium };

/** De Racetuin. Wie loopt begint in de schuur; een autootje begint in het startvak van de baan. */
export const race: RaceMap = {
  ...base,
  track: raceTrack,
  colliders: [...colliders, between(doorLeft, doorRight, frontInside, shed.maxZ, door.height)],
  start: {
    slots: Array.from({ length: 15 }, (_, i) => ({ x: door.x + ((i % 5) - 2) * 0.95, z: frontInside - 0.95 - Math.floor(i / 5) * 0.8 })),
    // Met de kop naar de deur.
    yaw: Math.PI,
    exit: [{ x: door.x, z: frontInside - 0.4 }, { x: door.x, z: shed.maxZ + 0.8 }],
    open: { ...base, colliders },
  },
};
