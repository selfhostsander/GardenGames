import type { GameMap, PetrykMap } from '../maps/types';
import type { Spot } from './bot';
import { nextStep, type Hiker } from './path';
import { STEP, nearThings, wrapAngle } from './pigeon';
import { isOver } from './shape';
import { Walker, gapTo, type Legs } from './walker';

/** Een dreumes trekt langzaam op, remt slecht en draait met zijn hele lijf. */
export const TODDLER: Legs = { top: 0.95, gain: 1.5, brake: 2, turn: 3.4 };
/** Naar zijn volgende plek maakt hij haast. In meters per seconde. */
const HURRY = 1.2;
/**
 * Zoveel ruimte houdt hij aan elke kant op de punten waar hij omheen loopt. Ertussenin iets minder: anders is de weg tussen twee
 * vrije vakjes langs een hoek soms net niet vrij, en komt hij nooit verder.
 */
const ROOM = 0.3;
const PASSING = 0.24;
/** Zo hoog is hij. Hij past dus niet overal waar een dier onderdoor kan. */
const TALL = 1.1;

/** Het kindje is onderweg: vanaf welke plek, en hoeveel seconden al. */
export interface ChildWalk { from: number; time: number }
type Stand = Spot & { yaw: number };

const hasRoom = (map: GameMap, x: number, z: number, room: number): boolean => {
  const { minX, maxX, minZ, maxZ } = map.bounds;
  if (x < minX + room || x > maxX - room || z < minZ + room || z > maxZ - room) return false;
  const floor = map.terrain(x, z);
  return !nearThings(map, x, z, room).some(({ c }) => c.height > floor && (c.base ?? 0) < floor + TALL && isOver(c, x, z, room));
};

const CHILD: Hiker = {
  fits: (map, x, z) => hasRoom(map, x, z, ROOM),
  isClear(map, from, to) {
    const steps = Math.ceil(gapTo(from, to) / 0.05);
    for (let i = 1; i <= steps; i++) if (!hasRoom(map, from.x + ((to.x - from.x) * i) / steps, from.z + ((to.z - from.z) * i) / steps, PASSING)) return false;
    return true;
  },
  grids: new WeakMap(),
};

/** Alle punten waar hij omheen moet, met zijn doel als laatste. */
function routeOf(map: GameMap, from: Spot, to: Spot): Spot[] {
  const route: Spot[] = [];
  for (let at = from; at !== to;) {
    at = nextStep(map, at, to, CHILD) ?? to;
    route.push(at);
  }
  return route;
}

/** Zet de hele tocht van tevoren, stap voor stap: hoe hij optrekt, bochten neemt, afremt en zich op zijn plek omdraait. */
function rehearse(map: GameMap, from: Stand, to: Stand): Stand[] {
  const walker = new Walker(TODDLER);
  walker.put(from);
  const steps: Stand[] = [from];
  const note = () => steps.push({ x: walker.x, z: walker.z, yaw: walker.yaw });
  const route = routeOf(map, from, to);
  while (!walker.go(route, STEP, HURRY)) note();
  const arrived = steps.length;
  while (!walker.face(to.yaw, STEP) || steps.length < arrived + 10) note();
  // Hij stopt een paar centimeter van zijn plek. Dat haalt hij in terwijl hij zich omdraait.
  const [offX, offZ, offYaw] = [to.x - walker.x, to.z - walker.z, wrapAngle(to.yaw - walker.yaw)];
  return [...steps, to].map((step, i, all) => {
    const share = Math.max(0, i - arrived) / (all.length - 1 - arrived);
    return i === all.length - 1 ? to : { x: step.x + offX * share, z: step.z + offZ * share, yaw: step.yaw + offYaw * share };
  });
}

type Places = readonly PetrykMap[];
const walks = new WeakMap<Places, Map<string, Stand[]>>();

/** Overal hetzelfde: de host, elke speler en wie later binnenkomt zien hem dezelfde weg lopen. */
function walkOf(places: Places, from: number, to: number): Stand[] {
  let known = walks.get(places);
  if (!known) walks.set(places, (known = new Map()));
  const name = `${from} ${to}`;
  let walk = known.get(name);
  // Zoeken doet hij altijd op dezelfde map, zodat die maar één keer in vakjes verdeeld wordt.
  if (!walk) known.set(name, (walk = rehearse(places[0]!.petryk.away, places[from]!.petryk.child, places[to]!.petryk.child)));
  return walk;
}

/** Rekent alle tochten van een tuin alvast uit, want tijdens het spelen zou dat haperen. */
export function prepareWalks(places: Places): void {
  for (const from of places.keys()) for (const to of places.keys()) if (from !== to) walkOf(places, from, to);
}

/** Zoveel seconden duurt de tocht tussen twee plekken. */
export const walkTime = (places: Places, from: number, to: number): number => (walkOf(places, from, to).length - 1) * STEP;

/** Waar het kindje nu is en waar het heen kijkt, op zijn plek of onderweg erheen. */
export function childAt(places: Places, place: number, walk: ChildWalk | null): Stand {
  if (!walk) return places[place]!.petryk.child;
  const steps = walkOf(places, walk.from, place);
  const at = Math.min(steps.length - 1, Math.max(0, walk.time / STEP));
  const [a, b] = [steps[Math.floor(at)]!, steps[Math.ceil(at)]!];
  const share = at % 1;
  return { x: a.x + (b.x - a.x) * share, z: a.z + (b.z - a.z) * share, yaw: a.yaw + wrapAngle(b.yaw - a.yaw) * share };
}
