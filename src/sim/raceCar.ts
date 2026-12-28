import type { RaceMap } from '../maps/types';
import { placeOn } from '../maps/track';
import { isDropped, type RaceItem, type ThingKind } from './raceItems';
import { STEP, resolveCollisions, wrapAngle, type PigeonInput, type PigeonState } from './pigeon';
import { mayDrop } from './raceCourse';

/** Hoe een autootje rijdt. Host en gast rekenen hier allebei mee, dus een gast voelt zijn eigen stuur meteen. */

/** Vol gas en vol sturen samen mogen niet boven de 1 uitkomen, dus de invoer is zoveel keer kleiner. */
export const DRIVE_SHARE = 1.45;

export const TOP_SPEED = 7;
export const ACCU_SPEED = 9.5;
export const LAKEN_SPEED = 9.1;
export const ACCU_TIME = 2;
export const LAKEN_TIME = 4;
/** Een losse accu op de baan. */
export const LOOSE_ACCU_TIME = 1;
export const POT_TIME = 8;
/** Zo lang ben je na een treffer niet te raken, vanaf het moment dat je er geen last meer van hebt. */
export const SAFE_TIME = 2.5;
/** Hoe snel je nog bent op een andere ondergrond. */
export const GRASS_PACE = 0.6;
export const SAND_PACE = 0.78;
/** Wat een treffer doet: hoelang, en hoe snel je dan nog bent. */
export const HITS: Record<ThingKind, { time: number; pace: number }> = {
  slak: { time: 1, pace: 0.7 }, kabouter: { time: 0.6, pace: 0 }, mol: { time: 1, pace: 0.5 },
};

/** De botsvorm: twee cirkels achter elkaar, samen 0,85 lang en 0,55 breed. */
export const CAR_RADIUS = 0.275;
export const CAR_AXLE = 0.15;

/** Vanuit stilstand sta je hiermee in 0,8 seconde op topsnelheid. */
const ACCELERATION = TOP_SPEED / 0.8;
const BOOST_ACCELERATION = 14;
const BRAKES = 14;
const COASTS = 4;
/** Zo snel zakt je snelheid als je harder gaat dan hier kan. Na een treffer gaat dat sneller. */
const [SLOWS, STOPS] = [9, 40];
const REVERSE_SPEED = 2.6;
/** Zo snel draaien de voorwielen: van recht naar helemaal opzij in een zevende seconde. */
const STEERS = 7;
/** Kleiner draait een auto niet, en sneller ook niet. In een scherpe bocht op volle snelheid ga je dus wijd. */
const TURN_RADIUS = 1.45;
const TURN_SPEED = 3.1;
/** Zoveel snelheid kost helemaal insturen. */
const SCRUB = 0.12;
/** Hoe snel zijwaarts glijden ophoudt. Op een slakkenspoor duurt dat veel langer. */
const [GRIP, SLIPPERY] = [9, 1.6];
/** Zoveel veert een auto terug van iets hards. */
const BOUNCE = 0.25;

export interface CarState {
  item: RaceItem | null;
  /** Stand van de voorwielen, van -1 (rechts) tot 1 (links). */
  steer: number;
  /** Seconden dat elke versneller nog duurt. De snelste telt, dus ze tellen nooit op. */
  accu: number;
  laken: number;
  /** Seconden dat de bloempot nog om je heen zit. */
  pot: number;
  /** Waar je nu last van hebt. */
  hit: ThingKind | null;
  hitLeft: number;
  /** Seconden dat je nog niet te raken bent. Loopt pas af als `hitLeft` nul is. */
  safe: number;
}

export type Driving = PigeonState & { car: CarState };

export const freshCar = (): CarState => ({ item: null, steer: 0, accu: 0, laken: 0, pot: 0, hit: null, hitLeft: 0, safe: 0 });

export const isBoosted = ({ accu, laken }: CarState): boolean => accu > 0 || laken > 0;
/** Of een nieuwe treffer niets doet. */
export const isSafe = ({ safe, hitLeft }: CarState): boolean => safe > 0 || hitLeft > 0;

/** Een treffer. De bloempot vangt er een op. */
export function hitCar(car: CarState, kind: ThingKind): CarState {
  if (isSafe(car)) return car;
  if (car.pot > 0) return { ...car, pot: 0, safe: SAFE_TIME };
  return { ...car, accu: 0, laken: 0, hit: kind, hitLeft: HITS[kind].time, safe: SAFE_TIME };
}

/** Wat een item meteen met je eigen auto doet. De rest regelt de host. */
function useItem(car: CarState): CarState {
  const { item } = car;
  const used: CarState = { ...car, item: null };
  if (item === 'accu') return { ...used, accu: Math.max(car.accu, ACCU_TIME) };
  if (item === 'laken') return { ...used, laken: Math.max(car.laken, LAKEN_TIME) };
  if (item === 'pot') return { ...used, pot: POT_TIME };
  return used;
}

/** Zoveel meter achter het midden van je auto komt iets te liggen. */
const BEHIND = { slak: 1.75, kabouter: 0.8 };
type Spot = Pick<PigeonState, 'x' | 'z' | 'yaw'>;
export const dropSpot = ({ x, z, yaw }: Spot, kind: 'slak' | 'kabouter') => ({ x: x + Math.sin(yaw) * BEHIND[kind], z: z + Math.cos(yaw) * BEHIND[kind] });

/** Of je dit item hier mag gebruiken. Vlak bij de start en de nestkastjes leg je niets neer. */
export function maySet(state: Spot, item: RaceItem, { track }: RaceMap): boolean {
  if (!isDropped(item)) return true;
  const { x, z } = dropSpot(state, item);
  return mayDrop(track, x, z);
}

const clamp = (value: number, most: number) => Math.min(most, Math.max(-most, value));
const toward = (value: number, wanted: number, most: number) => value + clamp(wanted - value, most);
/** Wat er na één stap over is. Afgerond, want ook over het netwerk komen hooguit vier cijfers. */
const less = (left: number) => (left <= STEP + 1e-4 ? 0 : left - STEP);

/**
 * Eén stap van een auto. In een race is `moveZ` het gas (-1 is vol vooruit) en `moveX` het stuur (1 is rechts), los van waar
 * de camera heen kijkt.
 */
export function stepCar(state: Driving, input: PigeonInput, map: RaceMap): Driving {
  const { track } = map;
  let { yaw } = state;
  let car = state.car;
  if (input.peck && car.item && car.hitLeft === 0 && maySet(state, car.item, map)) car = useItem(car);

  const gas = clamp(-input.moveZ * DRIVE_SHARE, 1);
  const wheel = toward(car.steer, clamp(-input.moveX * DRIVE_SHARE, 1), STEERS * STEP);
  const place = placeOn(track, state.x, state.z);
  const pace = (place.isOn ? (place.ground === 'zand' ? SAND_PACE : 1) : GRASS_PACE) * (car.hit ? HITS[car.hit].pace : 1) * (1 - SCRUB * Math.abs(wheel));
  const best = (car.accu > 0 ? ACCU_SPEED : car.laken > 0 ? LAKEN_SPEED : TOP_SPEED) * pace;

  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  let ahead = -sin * state.vx - cos * state.vz;
  let aside = cos * state.vx - sin * state.vz;
  // Met een versneller ga je vanzelf vooruit, behalve als je remt.
  const push = isBoosted(car) && gas >= 0 ? 1 : gas;
  const wanted = push >= 0 ? push * best : ahead > 0.3 ? 0 : push * REVERSE_SPEED * Math.min(1, pace);
  const change = Math.abs(ahead) > best + 0.01 ? (car.hit ? STOPS : push < 0 ? BRAKES : SLOWS) : push < 0 ? BRAKES : push === 0 || ahead > wanted ? COASTS : isBoosted(car) ? BOOST_ACCELERATION : ACCELERATION;
  ahead = toward(ahead, wanted, change * STEP);
  aside *= Math.exp(-(car.hit === 'slak' ? SLIPPERY : GRIP) * STEP);

  // De richting draait eerst en de vaart volgt, dus in een bocht glijd je een klein beetje.
  const turn = wheel * Math.sign(ahead) * Math.min(Math.abs(ahead) / TURN_RADIUS, TURN_SPEED) * STEP;
  let [vx, vz] = [-sin * ahead + cos * aside, -cos * ahead - sin * aside];
  yaw = wrapAngle(yaw + turn);

  const free = keepOut(state.x + vx * STEP, state.z + vz * STEP, yaw, map);
  const [pushX, pushZ] = [free.x - state.x - vx * STEP, free.z - state.z - vz * STEP];
  const pushed = Math.hypot(pushX, pushZ);
  if (pushed > 1e-6) {
    const [nx, nz] = [pushX / pushed, pushZ / pushed];
    const into = vx * nx + vz * nz;
    if (into < 0) [vx, vz] = [vx - nx * into * (1 + BOUNCE), vz - nz * into * (1 + BOUNCE)];
  }
  const hitLeft = less(car.hitLeft);
  return {
    ...state, x: free.x, z: free.z, y: map.terrain(free.x, free.z), yaw: free.yaw, head: 0, vx, vz, vy: 0,
    car: {
      item: car.item, steer: wheel, accu: less(car.accu), laken: less(car.laken), pot: less(car.pot),
      hit: hitLeft > 0 ? car.hit : null, hitLeft, safe: car.hitLeft > 0 ? car.safe : less(car.safe),
    },
  };
}

/** Het midden van de twee cirkels van een auto: eerst de neus en dan de achterkant. */
export const axles = (x: number, z: number, yaw: number) => [1, -1].map((end) => ({ end, x: x - Math.sin(yaw) * CAR_AXLE * end, z: z - Math.cos(yaw) * CAR_AXLE * end }));

/** Duwt een auto uit alles wat een botsvorm heeft. Raakt alleen de neus iets, dan draait hij daar vanzelf langs. */
export function keepOut(x: number, z: number, yaw: number, map: RaceMap): { x: number; z: number; yaw: number } {
  for (let round = 0; round < 3; round++) {
    let moved = false;
    for (const { end } of axles(0, 0, 0)) {
      const [atX, atZ] = [x - Math.sin(yaw) * CAR_AXLE * end, z - Math.cos(yaw) * CAR_AXLE * end];
      const free = resolveCollisions(atX, atZ, CAR_RADIUS, map, map.terrain(atX, atZ));
      const [dx, dz] = [free.x - atX, free.z - atZ];
      if (Math.abs(dx) + Math.abs(dz) < 1e-7) continue;
      moved = true;
      x += dx;
      z += dz;
      // Naar rechts geduwd aan de neus is rechtsom draaien, en aan de achterkant juist linksom.
      yaw -= clamp((dx * Math.cos(yaw) - dz * Math.sin(yaw)) * end * 1.2, 0.09);
    }
    if (!moved) break;
  }
  return { x, z, yaw: wrapAngle(yaw) };
}

/** Twee auto's die elkaar raken, schuiven allebei opzij en geven elkaar een duwtje. Null als ze los staan. */
export function bump(a: Driving, b: Driving, map: RaceMap): [Driving, Driving] | null {
  if (Math.hypot(a.x - b.x, a.z - b.z) > 1) return null;
  let deepest = 0;
  let [nx, nz] = [0, 0];
  for (const one of axles(a.x, a.z, a.yaw)) for (const other of axles(b.x, b.z, b.yaw)) {
    const gap = Math.hypot(other.x - one.x, other.z - one.z);
    const deep = CAR_RADIUS * 2 - gap;
    if (deep <= deepest) continue;
    deepest = deep;
    [nx, nz] = gap > 1e-6 ? [(other.x - one.x) / gap, (other.z - one.z) / gap] : [Math.cos(a.yaw), -Math.sin(a.yaw)];
  }
  if (deepest === 0) return null;
  const closing = Math.max(0, (a.vx - b.vx) * nx + (a.vz - b.vz) * nz) * 0.6;
  const shift = (state: Driving, way: number): Driving => {
    const free = keepOut(state.x + (nx * way * deepest) / 2, state.z + (nz * way * deepest) / 2, state.yaw, map);
    return { ...state, ...free, y: map.terrain(free.x, free.z), vx: state.vx + nx * way * closing, vz: state.vz + nz * way * closing };
  };
  return [shift(a, -1), shift(b, 1)];
}
