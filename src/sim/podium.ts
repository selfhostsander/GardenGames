import type { Collider, GameMap, PodiumSpot } from '../maps/types';
import { ANIMALS, type AnimalKind } from './animals';
import { cameraDistance } from './camera';
import { EMOTE_TIME, type Emote } from './emotes';
import { PIGEON_HEIGHT, wrapAngle } from './pigeon';
import { isOver } from './shape';
import type { TournamentScore } from './tournament';

/**
 * Het feest na een toernooi: wie waar op het podium staat, wat het publiek doet en wanneer het vuurwerk afgaat.
 * Alles volgt uit de eindstand en de klok, dus iedereen ziet hetzelfde zonder dat er iets over het netwerk hoeft.
 *
 * Maten zijn vanaf het midden van het podium, zoals de camera het ziet: `side` is naar rechts en `front` naar de camera toe.
 */

export const DEPTH = 1;
const HEIGHTS = { 1: 0.62, 2: 0.42, 3: 0.27 } as const;
const STEP_WIDTH = 0.95;
/** Zoveel ruimte krijgt elk dier op een trede, naast en achter elkaar. */
const ELBOW = 0.42;
const ROW = 0.44;
/** Met meer dan zoveel op één trede staan ze in twee rijen. */
const FULL_ROW = 4;
/** Breder wordt het podium nooit, ook niet als alle 8 spelers erop staan. */
export const WIDEST = 3.8;

/** Zoveel dieren staan er om het podium heen: de spelers die er niet op staan, aangevuld met AI-dieren. */
export const CROWD = 12;
/** Zo ver uit elkaar, zodat ze elkaar ook al draaiend niet raken. */
export const CROWD_SPACE = 0.72;
/** Zoveel ruimte heeft een draaiend dier om zich heen nodig. */
export const TURN_ROOM = 0.3;
const HIGHEST_HOP = 0.3;

/** Hoe ver de camera staat, hoe hoog, en hoe ver hij opzij zwaait in radialen. */
export const CAMERA = { near: 4, far: 5.4, height: 1.55, sway: 0.13 } as const;
/** In zoveel seconden zwaait de camera één keer heen en weer. */
const SWAY_TIME = 44;

export type Place = 1 | 2 | 3;

export interface Step {
  place: Place;
  side: number;
  width: number;
  height: number;
  players: number[];
}

/** De drie treden, met 2 links en 3 rechts van de winnaar. Wie een plaats deelt, staat samen op een bredere trede. */
export function stepsFor(scores: readonly Pick<TournamentScore, 'player' | 'place'>[]): Step[] {
  const step = (place: Place): Step => {
    const players = scores.filter((score) => score.place === place).map(({ player }) => player).slice(0, 2 * FULL_ROW);
    return { place, side: 0, width: Math.max(STEP_WIDTH, perRow(players.length) * ELBOW + 0.2), height: HEIGHTS[place], players };
  };
  const steps = [step(2), step(1), step(3)];
  let side = -steps.reduce((sum, { width }) => sum + width, 0) / 2;
  for (const one of steps) {
    one.side = side + one.width / 2;
    side += one.width;
  }
  return steps;
}

const perRow = (count: number) => (count > FULL_ROW ? Math.ceil(count / 2) : count);

/** Waar iedereen op een trede staat. De achterste rij staat tussen de voorste in. */
export function standsOn({ side, players }: Step): { player: number; side: number; front: number }[] {
  const wide = perRow(players.length);
  const rows = players.length > wide ? 2 : 1;
  return players.map((player, i) => {
    const row = Math.floor(i / wide);
    const here = row === 0 ? wide : players.length - wide;
    const shift = row === 1 && here === wide ? ELBOW / 4 : row === 0 && rows === 2 && players.length === 2 * wide ? -ELBOW / 4 : 0;
    return { player, side: side + ((i % wide) - (here - 1) / 2) * ELBOW + shift, front: rows === 1 ? 0.04 : ROW / 2 - row * ROW };
  });
}

interface Flat { side: number; front: number }

/** Van het podium naar de tuin. */
export function placeAt({ x, z, yaw }: PodiumSpot, { side, front }: Flat): { x: number; z: number } {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  return { x: x - side * cos - front * sin, z: z + side * sin - front * cos };
}

/** Alle plekken waar de camera ongeveer kan staan. */
const lenses: readonly (Flat & { up: number })[] = [CAMERA.near, 4.7, CAMERA.far].flatMap((far) =>
  [-CAMERA.sway, 0, CAMERA.sway].map((angle) => ({ side: Math.sin(angle) * far, front: Math.cos(angle) * far, up: CAMERA.height })));

/** Zou een springend dier op deze plek iets op het podium afdekken? `lift` is hoeveel hoger het gras hier ligt dan bij het podium. */
function hides(spot: Flat, lift: number, sights: readonly (Flat & { up: number })[]): boolean {
  return lenses.some((lens) => sights.some((sight) => {
    const [ds, df] = [sight.side - lens.side, sight.front - lens.front];
    const along = ((spot.side - lens.side) * ds + (spot.front - lens.front) * df) / (ds * ds + df * df);
    if (along <= 0 || along >= 1) return false;
    const beside = Math.hypot(lens.side + ds * along - spot.side, lens.front + df * along - spot.front);
    return beside < TURN_ROOM && lens.up + (sight.up - lens.up) * along < lift + PIGEON_HEIGHT + HIGHEST_HOP;
  }));
}

/** Vrije plekken voor het publiek, om en om links en rechts, met de beste vooraan. */
export function crowdSpots(map: GameMap, spot: PodiumSpot, ground: number, steps: readonly Step[], count: number): Flat[] {
  const half = steps.reduce((sum, { width }) => sum + width, 0) / 2;
  const sights = steps.flatMap((step) => [
    ...standsOn(step).map(({ side, front }) => ({ side, front, up: step.height + 0.05 })),
    // Ook het cijfer op de voorkant blijft in zicht.
    { side: step.side, front: DEPTH / 2, up: step.height * 0.45 },
  ]);
  const { bounds } = map;
  const near = map.colliders.filter((c) => Math.hypot(c.x - spot.x, c.z - spot.z) < 8 + (c.kind === 'circle' ? c.r : Math.hypot(c.halfW, c.halfD)));
  const free: (Flat & { far: number })[] = [];
  for (let i = -44; i <= 44; i++) for (let j = -14; j <= 36; j++) {
    const at = { side: i / 10, front: j / 10 };
    const out = Math.hypot(Math.max(0, Math.abs(at.side) - half), Math.max(0, Math.abs(at.front) - DEPTH / 2));
    // Vlak achter het podium steek je alleen met je kop boven de winnaars uit.
    if (out < TURN_ROOM + 0.1 || (at.front < 0 && Math.abs(at.side) < half + 0.25)) continue;
    const { x, z } = placeAt(spot, at);
    if (x < bounds.minX + TURN_ROOM || x > bounds.maxX - TURN_ROOM || z < bounds.minZ + TURN_ROOM || z > bounds.maxZ - TURN_ROOM) continue;
    if (near.some((c) => isOver(c, x, z, TURN_ROOM)) || hides(at, map.terrain(x, z) - ground, sights)) continue;
    // Vlak voor de camera is een dier te groot in beeld, en wie achter het podium staat zie je minder goed.
    if (lenses.some((lens) => Math.hypot(lens.side - at.side, lens.front - at.front) < 1.5)) continue;
    free.push({ ...at, far: out + (at.front < -0.4 ? 0.5 : 0) });
  }
  free.sort((a, b) => a.far - b.far);
  const chosen: Flat[] = [];
  while (chosen.length < count) {
    const fits = (at: Flat) => chosen.every((other) => Math.hypot(other.side - at.side, other.front - at.front) >= CROWD_SPACE);
    const wanted = chosen.length % 2 ? 1 : -1;
    const next = free.find((at) => at.side * wanted > 0 && fits(at)) ?? free.find(fits);
    if (!next) break;
    chosen.push({ side: next.side, front: next.front });
  }
  return chosen;
}

/** Een vast, willekeurig getal van 0 tot 1. */
function chance(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7 + 7.3) * 43758.5453;
  return s - Math.floor(s);
}

// --- Vuurwerk ---

/** Een vuurpijl die op `at` seconden openspat. `up` is meters boven de grond. */
export interface Burst extends Flat {
  at: number;
  up: number;
  size: number;
  /** Welke kleur, van 0 tot 1. */
  tone: number;
}

/** Ruim genoeg voor het hele podium, ook als de host wat later terug is. */
const SHOW_TIME = 40;
/** Zoveel seconden zit er minstens tussen twee vuurpijlen. Zo flitst het nooit snel achter elkaar. */
export const BURST_PAUSE = 0.7;
/** Zoveel seconden is een vuurpijl onderweg. */
export const CLIMB = 0.8;

export const bursts: readonly Burst[] = (() => {
  const all: Burst[] = [];
  for (let at = 1.6, i = 0; at < SHOW_TIME; at += BURST_PAUSE + chance(i, 1) * 0.8, i++) {
    all.push({
      at, side: (i % 2 ? 1 : -1) * (0.5 + chance(i, 2) * 2), front: -1.4 - chance(i, 3) * 1.8, up: 3.2 + chance(i, 4) * 1.7,
      size: 1.25 + chance(i, 5) * 0.6, tone: (i * 0.382 + chance(i, 6) * 0.1) % 1,
    });
  }
  return all;
})();

/** Wie weinig beweging wil zien, krijgt maar een enkele, rustige vuurpijl. */
export const burstsFor = (calm: boolean): readonly Burst[] => (calm ? bursts.filter((_, i) => i % 4 === 0) : bursts);

// --- Dieren ---

export interface Guest {
  name: string;
  animal: AnimalKind;
}

interface Creature extends Flat {
  id: number;
  kind: AnimalKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Alleen voor wie op het podium staat. */
  place: Place | null;
}

export interface CeremonyPose {
  id: number;
  kind: AnimalKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  head: number;
  speed: number;
  pecks: number;
  emotes: number;
  emote: Emote | 0;
}

/** Nummers voor het publiek. Spelers houden hun eigen nummer. */
const FIRST_EXTRA = 5000;

/** Wat een dier op het podium steeds opnieuw doet, met een pauze ertussen. */
const ROUTINE: readonly Emote[] = [2, 3, 4];
const REST = 0.9;

/** Hoeveel emotes er na zoveel seconden begonnen zijn, en welke er bezig is. */
function routine(time: number): { emotes: number; emote: Emote | 0; rest: number } {
  let left = time;
  for (let emotes = 0; ; emotes++) {
    if (left < REST) return { emotes, emote: 0, rest: left / REST };
    left -= REST;
    const next = ROUTINE[emotes % ROUTINE.length]!;
    if (left < EMOTE_TIME[next]) return { emotes: emotes + 1, emote: next, rest: 0 };
    left -= EMOTE_TIME[next];
  }
}

const hop = (share: number) => (share <= 0 || share >= 1 ? 0 : 4 * share * (1 - share));
const smooth = (share: number) => share * share * (3 - 2 * share);

export class Ceremony {
  readonly steps: readonly Step[];
  /** Dezelfde tuin met het podium erin, en zonder het kindje van Petryk. */
  readonly map: GameMap;
  readonly ground: number;
  readonly half: number;
  /** Iedereen die er is. Vooraan staat wie er op het podium staat. */
  readonly creatures: readonly Creature[];
  /** De namen per trede, met de plek waar ze boven horen te hangen. */
  readonly names: readonly { place: Place; names: string[]; x: number; y: number; z: number }[];

  constructor(garden: GameMap, readonly spot: PodiumSpot, scores: readonly Pick<TournamentScore, 'player' | 'place'>[], guest: (player: number) => Guest) {
    const { petryk, hide: _hide, ...rest } = garden;
    // Helt het gras een beetje, dan telt het hoogste punt. Het hout loopt onder de grond door.
    const corners = [-1.4, 0, 1.4].flatMap((side) => [-DEPTH / 2, DEPTH / 2].map((front) => placeAt(spot, { side, front })));
    this.ground = Math.max(...corners.map(({ x, z }) => garden.terrain(x, z)));
    this.steps = stepsFor(scores);
    this.half = this.steps.reduce((sum, { width }) => sum + width, 0) / 2;
    const open = petryk ? garden.colliders.filter(({ x, z }) => x !== petryk.child.x || z !== petryk.child.z) : garden.colliders;
    const blocks = this.steps.map(({ side, width, height }): Collider =>
      ({ kind: 'box', ...placeAt(spot, { side, front: 0 }), halfW: width / 2, halfD: DEPTH / 2, height: this.ground + height, turn: spot.yaw + Math.PI }));
    this.map = { ...rest, colliders: [...open, ...blocks] };

    const winners = this.steps.flatMap((step) => standsOn(step).map(({ player, side, front }): Creature => ({
      id: player, kind: guest(player).animal, side, front, ...placeAt(spot, { side, front }), y: this.ground + step.height, yaw: spot.yaw, place: step.place,
    })));
    const others = scores.filter(({ player }) => !winners.some(({ id }) => id === player)).map(({ player }) => player);
    const spots = crowdSpots({ ...rest, colliders: open }, spot, this.ground, this.steps, Math.max(CROWD, others.length));
    const crowd = spots.map((at, i): Creature => {
      const { x, z } = placeAt(spot, at);
      const player = others[i];
      return {
        id: player ?? FIRST_EXTRA + i, kind: player === undefined ? ANIMALS[(i * 7 + 3) % ANIMALS.length]!.kind : guest(player).animal,
        ...at, x, z, y: garden.terrain(x, z), yaw: Math.atan2(x - spot.x, z - spot.z), place: null,
      };
    });
    this.creatures = [...winners, ...crowd];
    this.names = this.steps.filter(({ players }) => players.length > 0).map(({ place, side, height, players }) => ({
      place, names: players.map((player) => guest(player).name), ...placeAt(spot, { side, front: 0 }), y: this.ground + height + (place === 1 ? 0.86 : 0.62),
    }));
  }

  /** Hoe iedereen er na zoveel seconden bij staat. */
  poses(time: number, calm: boolean): CeremonyPose[] {
    return this.creatures.map((creature, i) => (creature.place ? this.onStage(creature, i, time, calm) : this.cheering(creature, i, time, calm)));
  }

  /** De top 3 danst, laat een kunstje zien en draait een rondje. De winnaar springt er tussendoor ook bij. */
  private onStage(creature: Creature, i: number, time: number, calm: boolean): CeremonyPose {
    const { emotes, emote, rest } = routine(Math.max(0, time - i * 0.55));
    const up = calm || creature.place !== 1 ? 0 : hop((rest - 0.1) / 0.8) * 0.2;
    return { ...bare(creature), y: creature.y + up, head: emote ? 0 : Math.sin(time * 0.7 + i * 2) * 0.3, emotes, emote };
  }

  /** Elk dier in het publiek heeft zijn eigen tempo, en springt, draait of doet het allebei tegelijk. */
  private cheering(creature: Creature, i: number, time: number, calm: boolean): CeremonyPose {
    const pace = (calm ? 6.5 : 1.25) + chance(i, 11) * (calm ? 3 : 0.7);
    const clock = time / pace + chance(i, 12);
    const beat = Math.floor(clock);
    const share = clock - beat;
    const move = (beat + i) % 4;
    const up = calm || move === 1 ? 0 : hop(share / 0.45) * (0.14 + chance(i, beat) * (HIGHEST_HOP - 0.14)) + (move === 2 ? hop((share - 0.5) / 0.35) * 0.12 : 0);
    const turns = calm ? move === 1 : move === 1 || move === 3;
    const turn = turns ? smooth(Math.min(1, share / (move === 1 ? 0.85 : 0.6))) * Math.PI * 2 * (chance(i, 13) > 0.5 ? 1 : -1) : 0;
    return {
      ...bare(creature), y: creature.y + up, yaw: wrapAngle(creature.yaw + turn), head: turns ? 0 : Math.sin(time * 0.9 + i * 1.7) * 0.4, emotes: 0, emote: 0,
    };
  }
}

const bare = ({ id, kind, x, z, yaw }: Creature) => ({ id, kind, x, z, yaw, speed: 0, pecks: 0 });

// --- Camera ---

export interface Frame {
  /** Maat van het beeld in pixels. */
  width: number;
  height: number;
  /** Tangens van de halve kijkhoek omhoog. */
  tall: number;
  /** Het deel van het beeld waar geen paneel overheen staat, in pixels vanaf linksboven. */
  free: { left: number; top: number; right: number; bottom: number };
}

export interface Shot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  /** Hoe ver de camera had willen staan, en hoe ver hij echt staat. */
  wanted: number;
  distance: number;
}

/** Zoveel meter moet er naast en boven het podium in beeld passen. */
const BESIDE = 0.75;
const ABOVE = 2.6;
/** Zo hoog in het vrije deel van het beeld begint het podium. */
const LOW = 0.17;

/** Zet de camera zo dat het hele podium in het vrije deel van het beeld past, met lucht erboven voor het vuurwerk. */
export function shootPodium({ map, spot, ground, half }: Ceremony, { width, height, tall, free }: Frame, time: number, calm: boolean): Shot {
  const wide = (tall * width) / height;
  const [spanX, spanY] = [Math.max(0.2, (free.right - free.left) / width) * 2, Math.max(0.2, (free.bottom - free.top) / height) * 2];
  const wanted = Math.min(CAMERA.far, Math.max(CAMERA.near, (2 * (half + BESIDE)) / (wide * spanX), ABOVE / (tall * spanY)));
  const angle = calm ? 0 : Math.sin((time / SWAY_TIME) * Math.PI * 2) * CAMERA.sway;
  const target = { x: spot.x, y: ground + 1, z: spot.z };
  const flat = placeAt({ ...spot, x: 0, z: 0 }, { side: Math.sin(angle) * wanted, front: Math.cos(angle) * wanted });
  const rise = CAMERA.height - 1;
  const long = Math.hypot(wanted, rise);
  const direction = { x: flat.x / long, y: rise / long, z: flat.z / long };
  const distance = cameraDistance(map, target, direction, long);
  const [x, y, z] = [target.x + direction.x * distance, target.y + direction.y * distance, target.z + direction.z * distance];

  // Het podium komt in het midden van het vrije deel, een stukje boven de onderkant.
  const middle = (free.left + free.right) / width - 1;
  const low = 1 - (2 * (free.bottom - LOW * (free.bottom - free.top))) / height;
  const far = Math.max(0.5, Math.hypot(x - spot.x, z - spot.z) - DEPTH / 2);
  return {
    x, y, z, wanted: long, distance,
    yaw: Math.atan2(x - spot.x, z - spot.z) + Math.atan(middle * wide),
    pitch: Math.atan2(ground - y, far) - Math.atan(low * tall),
  };
}
