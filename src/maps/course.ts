import { PIGEON_RADIUS, groundHeight, type PigeonState } from '../sim/pigeon';
import { isOver } from '../sim/shape';
import { block, collidersOf, round, type Part, type Thing } from './thing';
import type { Collider, GameMap, ParkourMap, RoundMap } from './types';

/** Alles waar een parkourbaan uit bestaat. Hoe het eruitziet, staat op dezelfde naam in src/render/course.ts. */
export const ROUND_KINDS = ['bloempot', 'boomstam', 'paal', 'regenton', 'kruk', 'ronde tafel'] as const;
export const SQUARE_KINDS = [
  'zak potgrond', 'krat', 'tuintafel', 'oppottafel', 'compostbak', 'stapel tegels', 'kweekbak', 'plank', 'balk', 'kruiwagen', 'plantenbak',
  'muurtje', 'kliko', 'kussenbox', 'houtstapel', 'konijnenhok', 'pallets', 'barbecue', 'vogelhuisje', 'tuinkast', 'speeltoren',
] as const;
export type Kind = (typeof ROUND_KINDS)[number] | (typeof SQUARE_KINDS)[number];
const isRound = (kind: Kind) => (ROUND_KINDS as readonly Kind[]).includes(kind);

/** Eén ding op de baan. De bovenkant is `w` bij `d` meter, op `h` meter boven de grond. Bij iets ronds zijn `w` en `d` de doorsnede. */
export interface Obstacle {
  id: string;
  kind: Kind;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  turn?: number;
}

/** Een baan voor een tuin. Elke tuin kan er zelf een krijgen: alleen deze gegevens zijn dan anders. */
export interface Course {
  /** Waar iedereen begint: een vrij vlak op de grond, met waar je heen kijkt. */
  start: { x: number; z: number; w: number; d: number; yaw: number };
  /** Zolang je nog niet op de baan was, mag je hier rondlopen. Daarna is elke grond een val. */
  floor: { minX: number; maxX: number; minZ: number; maxZ: number };
  obstacles: readonly Obstacle[];
  /** De veilige weg, van het eerste ding tot en met de finish. */
  route: readonly string[];
  /** Een verre sprong die een stuk van de veilige weg overslaat. Daar moet je voor rennen. */
  shortcuts: readonly { from: string; to: string }[];
  /** In deze volgorde moet je ze aanraken. De finish hoort er niet bij: dat is het laatste ding van de route. */
  checkpoints: readonly string[];
  /** Hier kun je vanaf de grond op. Al het andere is daar te hoog voor. */
  entry: readonly string[];
}

const SLAB = 0.05;
const twice = [-1, 1] as const;

/** De botsvormen, met het midden van het ding op nul. */
function partsOf({ kind, w, d, h }: Obstacle): Part[] {
  const legs = (inset: number, thick: number, top: number) =>
    twice.flatMap((a) => twice.map((b) => block('been', [thick, top, thick], [a * (w / 2 - inset), 0, b * (d / 2 - inset)])));
  const top = (thick: number) => block('blad', [w, thick, d], [0, h - thick, 0]);
  switch (kind) {
    case 'tuintafel':
    case 'oppottafel': return [top(SLAB), ...legs(0.06, 0.07, h - SLAB)];
    case 'kweekbak': return [top(0.3), ...legs(0.05, 0.07, h - 0.3)];
    case 'ronde tafel': return [round('blad', [w / 2, w / 2, SLAB], [0, h - SLAB, 0]), round('poot', [0.05, 0.05, h - SLAB], [0, 0, 0])];
    // De schragen zijn breder dan de plank.
    case 'plank': return [top(SLAB), ...twice.map((side) => block('schraag', [0.34, h - SLAB, Math.max(d, 0.36)], [side * (w / 2 - 0.3), 0, 0]))];
    case 'balk': return [top(0.12), ...twice.map((side) => block('paal', [0.12, h - 0.12, 0.12], [side * (w / 2 - 0.08), 0, 0]))];
    // De handvatten zitten hoog, zodat je er vanaf de grond niet op kunt.
    case 'kruiwagen': return [block('bak', [w, h, d], [0, 0, 0]), ...twice.map((side) => block('handvat', [0.42, 0.07, 0.06], [w / 2 + 0.21, h - 0.07, side * (d / 2 - 0.05)]))];
    case 'vogelhuisje': return [block('huisje', [w, 0.36, d], [0, h - 0.36, 0]), block('paal', [0.1, h - 0.36, 0.1], [0, 0, 0])];
    case 'speeltoren': return [
      top(0.12), ...legs(0.06, 0.1, h - 0.12),
      block('hek', [w, 0.5, 0.06], [0, h, d / 2 - 0.03]),
      block('ladder', [0.08, h + 0.35, 0.44], [w / 2 + 0.04, 0, 0]),
    ];
    default: return [isRound(kind) ? round('geheel', [w / 2, w / 2, h], [0, 0, 0]) : block('geheel', [w, h, d], [0, 0, 0])];
  }
}

export const thingOf = (obstacle: Obstacle): Thing => ({ name: obstacle.kind, x: obstacle.x, z: obstacle.z, turn: obstacle.turn ?? 0, parts: partsOf(obstacle) });

/** De grond waar iets op staat: het gras, of een vlonder of terras. Dat is nooit hoger dan een klein opstapje. */
export const floorOf = (map: GameMap, x: number, z: number): number => groundHeight(x, z, map.terrain(x, z) + 0.3, map);

/** Zet een baan in een tuin. Alles staat op de grond, ook als die glooit. */
export function withCourse<M extends GameMap>(map: M, course: Course): M & { course: Course; bare: M } {
  return { ...map, course, bare: map, colliders: [...map.colliders, ...course.obstacles.flatMap((o) => collidersOf(thingOf(o), floorOf(map, o.x, o.z)))] };
}

/** Maakt van een tuin met een startplek een tuin om parkour in te spelen. */
export function parkourMap(map: RoundMap, course: Course): ParkourMap {
  const open = withCourse(map.start.open, course);
  const { kind, x, z, w, d, turn } = obstacleOf(course, course.route.at(-1)!);
  // Staat de finish recht, dan is hij helemaal van jou. Anders het grootste vlak dat er zeker op past.
  const inside = (Math.min(w, d) / 2) * Math.SQRT1_2;
  const [halfW, halfD] = turn || isRound(kind) ? [inside, inside] : [w / 2, d / 2];
  const [roomX, roomZ] = [halfW + PIGEON_RADIUS, halfD + PIGEON_RADIUS];
  return {
    ...withCourse(map, course),
    // Je komt binnen met je kop naar de baan.
    spawn: { ...map.spawn, yaw: map.start.yaw },
    start: { ...map.start, open },
    home: { ...open, bounds: { minX: x - roomX, maxX: x + roomX, minZ: z - roomZ, maxZ: z + roomZ } },
  };
}

export function obstacleOf(course: Course, id: string): Obstacle {
  const found = course.obstacles.find((obstacle) => obstacle.id === id);
  if (!found) throw new Error(`Er staat geen "${id}" op de baan.`);
  return found;
}

/** Hoogte van de bovenkant, gemeten vanaf nul. `map` is de tuin zonder baan. */
export const topOf = (map: GameMap, obstacle: Obstacle): number => floorOf(map, obstacle.x, obstacle.z) + obstacle.h;

const shapeOf = ({ kind, x, z, w, d, turn = 0 }: Obstacle): Collider =>
  isRound(kind) ? { kind: 'circle', x, z, r: w / 2, height: 0 } : { kind: 'box', x, z, halfW: w / 2, halfD: d / 2, turn, height: 0 };

/** Of een dier met zijn poten op dit ding staat. Zo weet het spel welke controlepunten je gehad hebt. */
export const standsOn = (map: GameMap, obstacle: Obstacle, { x, y, z }: { x: number; y: number; z: number }): boolean =>
  Math.abs(y - topOf(map, obstacle)) < 0.02 && isOver(shapeOf(obstacle), x, z, PIGEON_RADIUS);

/** Hoeveel controlepunten je hebt, met de finish als laatste. Alleen het eerstvolgende telt, dus overslaan helpt niet. */
export function reached(map: GameMap, course: Course, had: number, at: { x: number; y: number; z: number }): number {
  const next = [...course.checkpoints, course.route.at(-1)!][had];
  return next !== undefined && standsOn(map, obstacleOf(course, next), at) ? had + 1 : had;
}

/** Waar je na een val weer staat: midden op je laatste controlepunt, met je kop naar het volgende ding. */
export function respawnAt(map: GameMap, course: Course, had: number): { x: number; y: number; z: number; yaw: number } {
  const id = course.checkpoints[had - 1];
  if (id === undefined) return { x: course.start.x, z: course.start.z, y: floorOf(map, course.start.x, course.start.z), yaw: course.start.yaw };
  const here = obstacleOf(course, id);
  const next = obstacleOf(course, course.route[course.route.indexOf(id) + 1]!);
  return { x: here.x, z: here.z, y: topOf(map, here), yaw: Math.atan2(here.x - next.x, here.z - next.z) };
}

type Feet = Pick<PigeonState, 'x' | 'y' | 'z' | 'vy'>;
/** Hoogtes komen afgerond over het netwerk. */
const MARGIN = 0.001;
const standsIn = (map: GameMap, { x, y, z, vy }: Feet): boolean => vy <= 0 && y <= groundHeight(x, z, y, map) + MARGIN;

/**
 * Waar een dier op staat: op iets van de baan, ernaast, of nergens omdat het springt of valt. Naast de baan is alles wat er
 * ook zonder baan al was: de grond, maar ook een tuinstoel of het schaduwdoek. `map` is de tuin met de baan erin.
 */
export function footing(map: GameMap & { bare: GameMap }, at: Feet): 'course' | 'beside' | null {
  return standsIn(map.bare, at) ? 'beside' : standsIn(map, at) ? 'course' : null;
}

/** Of iemand hier mag rondlopen voordat hij aan de baan begint. */
export const isOnFloor = ({ floor }: Course, { x, z }: { x: number; z: number }): boolean =>
  x >= floor.minX - PIGEON_RADIUS && x <= floor.maxX + PIGEON_RADIUS && z >= floor.minZ - PIGEON_RADIUS && z <= floor.maxZ + PIGEON_RADIUS;
