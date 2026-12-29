import { CAGE, layout, type CageSpot } from '../../maps/layout';
import type { GameMap } from '../../maps/types';
import { GRAVITY, resolveCollisions, wrapAngle } from '../../sim/pigeon';
import { clamp } from '../animals/flesh';
import { DISH } from './hen';
import { gapTo, type Spot } from '../../sim/walker';

/**
 * Hoe het autootje van de racekip rijdt. Een auto draait om zijn achterwielen: hij kan nooit opzij of op de plek draaien, dus
 * elke rit wordt vooraf uitgezet als een spoor van rechte stukken en bochten, met waar nodig een stukje achteruit. Alles hier
 * rekent met het midden van de achteras. Er zit geen beeld in, zodat de tests het kunnen narekenen.
 */

/** Zo klein is de auto naast die uit de race. */
export const SCALE = 0.63;
export const CAR = {
  /** Van achteras naar vooras, en van achteras naar het midden. */
  base: 0.57 * SCALE, back: 0.28 * SCALE,
  /** Halve breedte en halve lengte. */
  half: 0.27 * SCALE, long: 0.425 * SCALE,
  wheel: 0.105 * SCALE,
  /** Verder draaien de voorwielen niet. */
  steer: 0.42,
} as const;
/** De krapste bocht, en de bocht waar een spoor mee rekent. Het verschil is speling om bij te sturen. */
export const TIGHTEST = CAR.base / Math.tan(CAR.steer);
const BEND = TIGHTEST * 1.07;

/** Een plek met een kant. Vooruit is naar (-sin yaw, -cos yaw), en positief draaien is naar links. */
export interface Stance extends Spot { yaw: number }
/** Een recht stuk of een bocht: 1 is naar links, -1 naar rechts. */
interface Leg { turn: -1 | 0 | 1; far: number; back?: boolean }
/** Een rit van niets. */
const STILL: Leg = { turn: 0, far: 0 };
interface Mark extends Stance { bend: number; back: boolean }

/** Verder langs een cirkel (of recht vooruit). Achteruit is `far` onder nul. */
export function along({ x, z, yaw }: Stance, bend: number, far: number): Stance {
  if (Math.abs(bend) < 1e-6) return { x: x - Math.sin(yaw) * far, z: z - Math.cos(yaw) * far, yaw };
  const next = yaw + bend * far;
  return { x: x + (Math.cos(next) - Math.cos(yaw)) / bend, z: z - (Math.sin(next) - Math.sin(yaw)) / bend, yaw: wrapAngle(next) };
}

const circle = (angle: number) => ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);

/** Alle kortste manieren om van de ene stand in de andere te komen: bocht, recht, bocht, of drie bochten. */
function ways(from: Stance, to: Stance, back: boolean): Leg[][] {
  // Achteruit rijden is vooruit rijden met een omgekeerde neus, en dan zijn links en rechts ook omgekeerd.
  const flip = back ? Math.PI : 0;
  const [dx, dy] = [(from.z - to.z) / BEND, (from.x - to.x) / BEND];
  const d = Math.hypot(dx, dy);
  const line = Math.atan2(dy, dx);
  const [a, b] = [circle(from.yaw + flip - line), circle(to.yaw + flip - line)];
  const [sa, sb, ca, cb, cab] = [Math.sin(a), Math.sin(b), Math.cos(a), Math.cos(b), Math.cos(a - b)];
  const found: Leg[][] = [];
  const add = (turns: readonly [Leg['turn'], Leg['turn'], Leg['turn']], t: number, p: number, q: number) => {
    if (![t, p, q].every(Number.isFinite)) return;
    found.push(turns.map((turn, i): Leg => ({ turn: (back ? -turn : turn) as Leg['turn'], far: [circle(t), turns[1] ? circle(p) : p, circle(q)][i]! * BEND, back })).filter(({ far }) => far > 1e-4));
  };
  const same = Math.atan2(cb - ca, d + sa - sb);
  add([1, 0, 1], same - a, Math.sqrt(2 + d * d - 2 * cab + 2 * d * (sa - sb)), b - same);
  const mirror = Math.atan2(ca - cb, d - sa + sb);
  add([-1, 0, -1], a - mirror, Math.sqrt(2 + d * d - 2 * cab + 2 * d * (sb - sa)), mirror - b);
  const cross = Math.sqrt(-2 + d * d + 2 * cab + 2 * d * (sa + sb));
  const left = Math.atan2(-ca - cb, d + sa + sb) - Math.atan2(-2, cross);
  add([1, 0, -1], left - a, cross, left - b);
  const other = Math.sqrt(-2 + d * d + 2 * cab - 2 * d * (sa + sb));
  const right = Math.atan2(ca + cb, d - sa - sb) - Math.atan2(2, other);
  add([-1, 0, 1], a - right, other, b - right);
  return found;
}

const lengthOf = (legs: readonly Leg[]) => legs.reduce((sum, { far, back }) => sum + far * (back ? 1.9 : 1), 0);
/** Wat een rit kost: achteruit is langzamer, en schakelen kost tijd. */
export const priceOf = (legs: readonly Leg[]) => lengthOf(legs) + legs.filter(({ back }, i) => i > 0 && back !== legs[i - 1]!.back).length * 0.7;
/** De kortste van deze ritten, zonder te kijken of er iets in de weg staat. */
const nearest = (options: readonly Leg[][]) => options.reduce((least, legs) => Math.min(least, lengthOf(legs)), Infinity);
/** Stapjes met dezelfde bocht achter elkaar worden één stuk. */
const joined = (legs: readonly Leg[]) => legs.reduce<Leg[]>((all, leg) => {
  const last = all.at(-1);
  if (last && last.turn === leg.turn && (last.back ?? false) === (leg.back ?? false)) all[all.length - 1] = { ...last, far: last.far + leg.far };
  else all.push(leg);
  return all;
}, []);
/** Dezelfde weg terug, zo ver: van achteren naar voren, en vooruit wordt achteruit. */
function undone(came: readonly Leg[], far: number): Leg[] {
  const legs: Leg[] = [];
  for (let i = came.length - 1; i >= 0 && far > 1e-6; i--) {
    const leg = came[i]!;
    legs.push({ turn: leg.turn, far: Math.min(leg.far, far), back: !leg.back });
    far -= leg.far;
  }
  return legs;
}
const endOf = (from: Stance, legs: readonly Leg[]) => legs.reduce((at, { turn, far, back }) => along(at, turn / BEND, back ? -far : far), from);

/** Een deel van een rit in één richting. Aan het eind staat ze stil om te schakelen. */
interface Section { from: number; to: number; back: boolean }

/** Eén rit: een rij stukken achter elkaar, en een plek voor elke afstand. */
export class Track {
  readonly length: number;
  readonly sections: Section[] = [];
  /** Tussen deze twee afstanden breekt de achterkant uit, met zoveel radialen. */
  slide: { from: number; to: number; angle: number } | null = null;
  /** Waar elk stuk begint. */
  private readonly starts: { from: number; at: Stance; leg: Leg }[] = [];

  constructor(from: Stance, readonly legs: readonly Leg[]) {
    let at: Stance = { x: from.x, z: from.z, yaw: from.yaw };
    let done = 0;
    for (const leg of legs.length ? legs : [STILL]) {
      const back = leg.back ?? false;
      this.starts.push({ from: done, at, leg });
      const last = this.sections.at(-1);
      if (last && last.back === back) last.to += leg.far;
      else this.sections.push({ from: done, to: done + leg.far, back });
      at = along(at, leg.turn / BEND, back ? -leg.far : leg.far);
      done += leg.far;
    }
    this.length = done;
  }

  /** De plek na zoveel meter. Precies op een keerpunt hangt het van `section` af of ze nog aankomt of al terugrijdt. */
  at(far: number, section?: Section): Mark {
    const goal = clamp(far, section?.from ?? 0, section?.to ?? this.length);
    let i = this.starts.length - 1;
    while (i > 0 && (this.starts[i]!.from > goal || (section && (this.starts[i]!.leg.back ?? false) !== section.back))) i--;
    const { from, at, leg: { turn, back = false } } = this.starts[i]!;
    return { ...along(at, turn / BEND, (goal - from) * (back ? -1 : 1)), bend: turn / BEND, back };
  }

  /** Wat ze ervan gereden heeft, als stukken. */
  driven(far: number): Leg[] {
    const legs: Leg[] = [];
    for (const leg of this.legs) {
      if (far > 1e-3) legs.push({ ...leg, far: Math.min(leg.far, far) });
      far -= leg.far;
    }
    return legs;
  }
}

/** Iets wat in de weg staat. */
export interface Block extends Spot { r: number }

/** De plek van de auto in haar kooi, links van het voerbakje, met de neus naar buiten. */
const LANE = -0.08;

/** Staat haar kooi in deze tuin? In de tuin van een ronde ligt daar iets anders. */
export const hasCage = (map: GameMap): boolean => !('start' in map);

/** Zoekt een weg in kleine hapjes: na elke plek die nagerekend is een pauze, zodat een telefoon het over beelden kan verdelen. */
export type Search<T = Track | null> = Generator<void, T>;

/** Rekent een zoektocht in één keer uit. Alleen voor korte ritjes. */
export function atOnce<T>(search: Search<T>): T {
  for (;;) {
    const { done, value } = search.next();
    if (done) return value;
  }
}

/** Zoveel ruimte houdt de auto opzij over. */
const MARGIN = 0.03;
/** Zover van het midden liggen de voorste en de achterste van de drie cirkels die samen de auto zijn. */
const ENDS = 0.17;
/** Het speuren naar een weg: zo lang is een stapje, zo fijn het rooster, en na zoveel plekken houdt ze op. */
const HUNT = { step: 0.14, cell: 0.1, turns: 36, most: 2600 } as const;

/** Een plek waar het speuren langs kwam. `short` is hoeveel ruimte ze daar tekortkomt. */
interface Node { at: Stance; from: Node | null; leg: Leg | null; cost: number; guess: number; short: number }

/** Een stapel waar altijd de beste bovenop ligt. */
class Heap {
  private readonly all: Node[] = [];
  get size(): number { return this.all.length; }
  push(node: Node): void {
    const { all } = this;
    let i = all.push(node) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (all[up]!.guess <= node.guess) break;
      all[i] = all[up]!;
      i = up;
    }
    all[i] = node;
  }
  pop(): Node {
    const { all } = this;
    const best = all[0]!;
    const last = all.pop()!;
    if (all.length === 0) return best;
    let i = 0;
    for (;;) {
      let down = i * 2 + 1;
      if (down >= all.length) break;
      if (down + 1 < all.length && all[down + 1]!.guess < all[down]!.guess) down++;
      if (all[down]!.guess >= last.guess) break;
      all[i] = all[down]!;
      i = down;
    }
    all[i] = last;
    return best;
  }
}

/** `came` is de weg waarlangs ze gekomen is. `isKeen` is of ze net zo lang blijft zoeken tot er echt geen weg is. */
interface Way { came?: readonly Leg[]; isKeen?: boolean }

/** Kent de weg: zet een rit uit waar de hele auto past. */
export class Planner {
  private readonly cage: CageSpot = layout.cages.race;
  /** Per tuin: de voorwerpen zonder haar eigen kooi, en per vierkante centimeter hoeveel ruimte de auto daar tekortkomt. */
  private readonly known = new WeakMap<GameMap, { rest: GameMap; short: Map<number, number> }>();
  /** Zo staat de achteras in de kooi, en op haar plek op het gras. */
  readonly home: Stance;
  start: Stance;

  constructor() {
    this.home = this.lane(-0.02);
    this.start = behind({ ...layout.henSpot });
  }

  /** Recht voor of in de kooi, met het midden van de auto zo ver naar voren. */
  lane(front: number): Stance {
    const { x, z, turn } = this.cage;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    return behind({ x: x + c * LANE + s * front, z: z - s * LANE + c * front, yaw: wrapAngle(turn + Math.PI) });
  }

  /** Een plek gezien vanuit de kooi: naar rechts en naar voren. */
  seen({ x, z }: Spot): { right: number; front: number } {
    const { cage } = this;
    const [dx, dz, c, s] = [x - cage.x, z - cage.z, Math.cos(cage.turn), Math.sin(cage.turn)];
    return { right: dx * c - dz * s, front: dx * s + dz * c };
  }

  /** Staat de auto recht in de baan van haar kooi, en nog niet voorbij het plankje? */
  inLane(at: Stance): boolean {
    const { right, front } = this.seen(at);
    return front < 0.62 && front > -0.6 && Math.abs(right - LANE) < 0.05 && Math.abs(wrapAngle(at.yaw - this.home.yaw)) < 0.12;
  }

  /** Staat ze netjes op haar plek in de kooi? */
  isHome(at: Stance): boolean {
    return Math.hypot(at.x - this.home.x, at.z - this.home.z) < 0.04 && Math.abs(wrapAngle(at.yaw - this.home.yaw)) < 0.06;
  }

  /** Hoeveel meter een rond stuk van de auto hier in een voorwerp zou steken. Eén keer rekenen per centimeter, want ze komt er vaak langs. */
  private tight(x: number, z: number, map: GameMap): number {
    let known = this.known.get(map);
    if (!known) {
      const { cage } = this;
      const rest = hasCage(map) ? { ...map, colliders: map.colliders.filter((c) => Math.hypot(c.x - cage.x, c.z - cage.z) > 0.05) } : map;
      this.known.set(map, (known = { rest, short: new Map() }));
    }
    const [i, j] = [Math.round(x * 100), Math.round(z * 100)];
    const key = i * 100003 + j;
    const before = known.short.get(key);
    if (before !== undefined) return before;
    const [cx, cz] = [i / 100, j / 100];
    const free = resolveCollisions(cx, cz, CAR.half + MARGIN, known.rest, map.terrain(cx, cz));
    const short = Math.hypot(free.x - cx, free.z - cz);
    if (known.short.size > 40000) known.short.clear();
    known.short.set(key, short < 1e-6 ? 0 : short);
    return short < 1e-6 ? 0 : short;
  }

  /** Hoeveel meter ruimte de auto hier tekortkomt. Nul is: ze past. */
  short(at: Stance, map: GameMap, blocks: readonly Block[] = []): number {
    const [fx, fz] = [-Math.sin(at.yaw), -Math.cos(at.yaw)];
    let worst = 0;
    for (let k = -1; k <= 1; k++) {
      const far = CAR.back + k * ENDS;
      const [x, z] = [at.x + fx * far, at.z + fz * far];
      worst = Math.max(worst, this.tight(x, z, map));
      for (const block of blocks) worst = Math.max(worst, block.r + CAR.half - Math.hypot(block.x - x, block.z - z));
    }
    const { right, front } = this.seen(at);
    if (!hasCage(map) || Math.abs(right) > 1 || Math.abs(front) > 1) return worst;
    // Van haar eigen kooi tellen de stijlen, het deurtje en het voerbakje.
    for (const far of [CAR.back - CAR.long, CAR.back - 0.1, CAR.back + 0.1, CAR.back + CAR.long]) for (const side of [-1, 1]) {
      const corner = this.seen({ x: at.x + fx * far - fz * side * CAR.half, z: at.z + fz * far + fx * side * CAR.half });
      if (Math.abs(corner.right) > CAGE.width / 2 + 0.02 || Math.abs(corner.front) > CAGE.depth / 2 + 0.02) continue;
      worst = Math.max(worst, Math.abs(corner.right) - 0.275, 0.02 - CAGE.depth / 2 - corner.front, DISH.radius - Math.hypot(corner.right - DISH.right, corner.front - DISH.front));
    }
    return worst;
  }

  fits(at: Stance, map: GameMap, blocks: readonly Block[] = []): boolean {
    return this.short(at, map, blocks) <= 0;
  }

  /**
   * Is deze rit helemaal vrij? Staat ze nu al te krap, omdat er een speler tegen haar aan kwam staan, dan mag ze weg zolang het
   * onderweg niet krapper wordt.
   */
  private *clear(track: Track, map: GameMap, blocks: readonly Block[]): Search<boolean> {
    let before = this.short(track.at(0), map, blocks);
    // Om de zes centimeter.
    for (let far = 0.06; ; far += 0.06) {
      const isLast = far >= track.length;
      const short = this.short(track.at(far), map, blocks);
      if (short > 0 && short > before + 0.002) return false;
      if (isLast) return true;
      before = Math.min(before, short);
      yield;
    }
  }

  /** De beste rit die past. Past er geen, dan null. */
  private *best(from: Stance, options: Leg[][], map: GameMap, blocks: readonly Block[]): Search {
    for (const { legs } of options.map((legs) => ({ legs, cost: priceOf(legs) })).sort((a, b) => a.cost - b.cost)) {
      const track = new Track(from, legs);
      if (yield* this.clear(track, map, blocks)) return track;
      yield;
    }
    return null;
  }

  /** Een stuk terug zoals ze gekomen is, en vandaar verder. Waar ze langs kwam past ze, dus klem zitten kan ze zo nooit. */
  private *retrace(from: Stance, came: readonly Leg[], ends: (at: Stance) => Leg[][], map: GameMap, blocks: readonly Block[]): Search {
    for (let far = 0.3; far < lengthOf(came) + 0.3; far += far < 2 ? 0.3 : 0.6) {
      const legs = undone(came, far);
      const at = endOf(from, legs);
      const track = yield* this.best(from, ends(at).sort((a, b) => priceOf(a) - priceOf(b)).slice(0, 5).map((end) => joined([...legs, ...end])), map, blocks);
      if (track) return track;
    }
    return null;
  }

  /**
   * Speurt naar een weg met steken, als het niet in één keer gaat. Probeert vanaf elke plek een stukje vooruit en achteruit, recht en
   * met het stuur om, de kansrijkste eerst, tot er een van `ends` recht op het doel af kan. `far` schat hoe ver het nog is.
   */
  private *hunt(from: Stance, far: (at: Stance) => number, ends: (at: Stance) => Leg[][], map: GameMap, blocks: readonly Block[]): Search {
    const { step, cell, turns, most } = HUNT;
    const keyOf = ({ x, z, yaw }: Stance) => ((Math.round(x / cell) + 500) * 1000 + Math.round(z / cell) + 500) * turns + (Math.round((circle(yaw) / (Math.PI * 2)) * turns) % turns);
    const open = new Heap();
    const cheapest = new Map<number, number>();
    open.push({ at: from, from: null, leg: null, cost: 0, guess: far(from), short: this.short(from, map, blocks) });
    for (let count = 0; open.size > 0 && count < most; count++) {
      const node = open.pop();
      if (node.cost > (cheapest.get(keyOf(node.at)) ?? Infinity)) continue;
      // Het laatste stuk narekenen kost het meest, dus dat doet ze steeds minder vaak.
      if (count % (count < 40 ? 4 : 12) === 0) {
        const legs: Leg[] = [];
        for (let back: Node | null = node; back?.leg; back = back.from) legs.unshift(back.leg);
        for (const end of ends(node.at).sort((a, b) => priceOf(a) - priceOf(b)).slice(0, 2)) {
          if (yield* this.clear(new Track(node.at, end), map, blocks)) return new Track(from, joined([...legs, ...end]));
          yield;
        }
      }
      for (const back of [false, true]) for (const turn of [0, 1, -1] as const) {
        const leg: Leg = { turn, far: step, back };
        const way = back ? -1 : 1;
        const at = along(node.at, turn / BEND, way * step);
        const turned = node.leg && (node.leg.back ?? false) !== back ? 0.7 : 0;
        const cost = node.cost + step * (back ? 1.5 : 1) + turned + (turn ? 0.01 : 0);
        const key = keyOf(at);
        if (cost >= (cheapest.get(key) ?? Infinity)) continue;
        const short = Math.max(this.short(along(node.at, turn / BEND, (way * step) / 2), map, blocks), this.short(at, map, blocks));
        yield;
        if (short > 0 && short > node.short + 0.002) continue;
        cheapest.set(key, cost);
        open.push({ at, from: node, leg, cost, guess: cost + far(at) * 1.6, short });
      }
    }
    return null;
  }

  /** Vooruit naar een plek. Staat ze nog in haar kooi, dan rijdt ze eerst recht naar buiten. */
  *to(from: Stance, goal: Stance, map: GameMap, blocks: readonly Block[] = [], { came = [], isKeen = true }: Way = {}): Search {
    const { front } = this.seen(from);
    const first: Leg[][] = this.inLane(from) ? [0.5, 0.6, 0.72, 0.9].filter((out) => out > front).map((out) => [{ turn: 0, far: out - front, back: false }]) : [[]];
    const options = first.flatMap((start) => ways(endOf(from, start), goal, false).map((legs) => [...start, ...legs]));
    // Staat er iemand op haar plek, dan helpt zoeken niet.
    if (blocks.length > 0 && this.short(goal, map, blocks) > this.short(goal, map)) return null;
    const ends = (at: Stance) => ways(at, goal, false);
    return (yield* this.best(from, options, map, blocks)) ?? (yield* this.retrace(from, came, ends, map, blocks)) ?? (isKeen ? yield* this.hunt(from, (at) => nearest(ends(at)), ends, map, blocks) : null);
  }

  /** Terug naar haar kooi: het laatste stuk altijd achteruit, recht het plankje op. */
  *back(from: Stance, map: GameMap, blocks: readonly Block[] = [], { came = [], isKeen = true }: Way = {}): Search {
    const { home } = this;
    // Staat er iemand voor haar deurtje, dan helpt zoeken niet.
    if (blocks.length > 0 && [0.25, 0.52].some((out) => this.short(this.lane(out), map, blocks) > this.short(this.lane(out), map))) return null;
    const isIn = this.inLane(from);
    const ends: { from: Stance; legs: Leg[] }[] = [];
    for (const out of [0.52, 0.68, 0.9]) {
      const gate = this.lane(out);
      const straight: Leg = { turn: 0, far: gapTo(gate, home), back: true };
      ends.push({ from: gate, legs: [straight] });
      for (const turn of [1, -1] as const) for (const angle of [0.35, 0.7, 1.05, 1.4, 1.75]) {
        // Wie hier vooruit vandaan zou rijden, komt er achteruit weer langs.
        ends.push({ from: along(gate, turn / BEND, angle * BEND), legs: [{ turn, far: angle * BEND, back: true }, straight] });
      }
    }
    const reach = (at: Stance, some: typeof ends, back: boolean) => some.flatMap((end) => ways(at, end.from, back).map((legs) => [...legs, ...end.legs]));
    // In het laantje gaat ze recht achteruit. Staat ze te scheef, dan rijdt ze eerst een stukje naar buiten om recht te komen.
    if (isIn) {
      const straight: Leg = { turn: 0, far: Math.max(0.01, this.seen(from).front - this.seen(home).front), back: true };
      const track = yield* this.best(from, this.isHome(endOf(from, [straight])) ? [[straight]] : ways(from, home, true).filter((legs) => lengthOf(legs) < 4), map, blocks);
      if (track) return track;
    }
    const track = isIn ? null : yield* this.best(from, [...reach(from, ends, false), ...reach(from, ends.slice(0, 1), true)], map, blocks);
    const gates = ends.filter(({ legs }) => legs.length === 1);
    const gate = gates[1]!.from;
    const goOn = (at: Stance) => [...reach(at, gates, false), ...reach(at, gates, true), ...(this.inLane(at) ? ways(at, home, true) : [])];
    return track ?? (yield* this.retrace(from, came, goOn, map, blocks)) ?? (isKeen ? yield* this.hunt(from, (at) => Math.min(nearest(ways(at, gate, false)), nearest(ways(at, gate, true))), goOn, map, blocks) : null);
  }

  /** Langs een paar punten, zonder dat het uitmaakt met welke kant ze daar aankomt. Kan ze ergens niet verder, dan houdt de rit daar op. */
  *past(from: Stance, spots: readonly Spot[], map: GameMap): Search {
    let at = from;
    const legs: Leg[] = [];
    if (hasCage(map) && this.inLane(from)) legs.push({ turn: 0, far: 0.55 - Math.min(0.5, this.seen(from).front), back: false });
    at = endOf(at, legs);
    for (const [i, spot] of spots.entries()) {
      const next = spots[i + 1];
      const reach = (from: Stance, sides: number) => Array.from({ length: sides }, (_, k) => (k * Math.PI * 2) / sides).flatMap((yaw) => {
        const off = next ? Math.abs(wrapAngle(Math.atan2(spot.x - next.x, spot.z - next.z) - yaw)) : 0;
        return ways(from, { ...spot, yaw }, false).map((way) => ({ way, cost: lengthOf(way) + off * 0.35 }));
      }).sort((a, b) => a.cost - b.cost).map(({ way }) => way);
      let found: Track | null = null;
      for (const way of reach(at, 16).slice(0, 24)) {
        const track = new Track(at, way);
        if (yield* this.clear(track, map, [])) {
          found = track;
          break;
        }
      }
      found ??= yield* this.hunt(at, (from) => gapTo(from, spot), (from) => reach(from, 8), map, []);
      if (!found) break;
      legs.push(...found.legs);
      at = endOf(at, found.legs);
    }
    return legs.length ? new Track(from, legs) : null;
  }

  /** Een rondje langs vaste plekken, dat eindigt waar het laatste punt ligt. */
  *through(from: Stance, stops: readonly Stance[], map: GameMap, blocks: readonly Block[]): Search {
    let at = from;
    const legs: Leg[] = [];
    for (const stop of stops) {
      const way = ways(at, stop, false).sort((a, b) => lengthOf(a) - lengthOf(b))[0]!;
      legs.push(...way);
      at = endOf(at, way);
    }
    const track = new Track(from, legs);
    return (yield* this.clear(track, map, blocks)) ? track : null;
  }

  /** Een stukje recht vooruit of achteruit, met een flauwe bocht als dat beter past. */
  *nudge(from: Stance, far: number, map: GameMap): Search {
    return yield* this.best(from, ([0, 1, -1] as const).map((turn): Leg[] => [{ turn, far: Math.abs(far), back: far < 0 }]), map, []);
  }
}

/** De achteras bij een auto die met zijn midden op deze plek staat. */
export const behind = ({ x, z, yaw }: Stance): Stance => ({ x: x + Math.sin(yaw) * CAR.back, z: z + Math.cos(yaw) * CAR.back, yaw });

/** Meters per seconde erbij en eraf, elke seconde. */
const GAIN = 2.1;
const BRAKE = 3.4;
/** Zo hard mag ze door een bocht getrokken worden. */
const GRIP = 2.6;
/** Zoveel meter onthoudt ze van waar ze langs kwam. */
const TRAIL = 16;
/** Zo lang duurt schakelen tussen vooruit en achteruit. */
const SHIFT = 0.22;

/** De auto zelf: rijdt een spoor af met een stuur dat even nodig heeft om te draaien. */
export class Drive {
  /** Het midden van de achteras, en de kant op waar de neus wijst. */
  x = 0;
  z = 0;
  yaw = 0;
  /** Meters per seconde, onder nul is achteruit. */
  speed = 0;
  steer = 0;
  /** Zoveel meter hebben de achterwielen gereden. */
  rolled = 0;
  /** Hoe hard ze optrekt (positief) of remt, in meters per seconde per seconde. */
  thrust = 0;
  /** Zoveel is de achterkant uitgebroken. Nul zolang de banden grip hebben. */
  slip = 0;
  track: Track | null = null;
  done = 0;
  private section = 0;
  /** Waar het stuur heen draait als ze nergens heen rijdt. */
  aim = 0;
  private pause = 0;

  put({ x, z, yaw }: Stance): void {
    this.came.length = 0;
    Object.assign(this, { x, z, yaw, speed: 0, steer: 0, thrust: 0, slip: 0, track: null, done: 0, section: 0, pause: 0 });
  }

  /** De laatste meters die ze reed. Langs die weg kan ze altijd terug. */
  readonly came: Leg[] = [];

  take(track: Track | null): void {
    if (this.track) this.came.push(...this.track.driven(this.done));
    for (let far = lengthOf(this.came); far > TRAIL && this.came.length > 1; far = lengthOf(this.came)) this.came.shift();
    this.track = track;
    this.done = this.section = 0;
  }

  /** Waar het midden van de auto is, met een uitgebroken achterkant erbij. Dan draait ze om haar voorwielen. */
  get middle(): Stance {
    const [fx, fz] = [this.x - Math.sin(this.yaw) * CAR.base, this.z - Math.cos(this.yaw) * CAR.base];
    const yaw = wrapAngle(this.yaw + this.slip);
    const far = CAR.base - CAR.back;
    return { x: fx + Math.sin(yaw) * far, z: fz + Math.cos(yaw) * far, yaw };
  }

  /** De stand van de voorwielen. In een slip stuurt ze tegen. */
  get wheels(): number {
    return clamp(this.steer - this.slip * 0.9, -CAR.steer, CAR.steer);
  }

  get back(): boolean {
    return this.track?.sections[this.section]!.back ?? false;
  }

  /** Zoveel meter kan ze over dit stuk van haar spoor terug, en verder. Daarna moet ze schakelen. */
  get span(): { back: number; ahead: number } {
    const { from, to } = this.track?.sections[this.section] ?? { from: 0, to: 0 };
    return { back: this.done - from, ahead: to - this.done };
  }

  /** Zoveel meter is het nog tot ze stil moet staan. */
  get left(): number {
    return this.track ? this.track.length - this.done : 0;
  }

  /**
   * Eén stap. `pace` is hoe hard ze wil, `room` hoeveel meter er vrij is. Met een `pace` onder nul gaat ze over haar spoor een stukje
   * terug, en is `room` hoe ver. Geeft true terug als ze er is en stilstaat.
   */
  step(dt: number, pace: number, room = Infinity): boolean {
    if (dt <= 0) return false;
    const { track } = this;
    let [wanted, bend] = [0, this.speed ? Math.tan(this.steer) / CAR.base : Math.tan(this.aim) / CAR.base];
    if (track) {
      const returns = pace < 0;
      if (!returns && track.sections[this.section]!.to - this.done < 0.012 && Math.abs(this.speed) < 0.12 && this.section < track.sections.length - 1) {
        this.done = track.sections[++this.section]!.from;
        this.pause = SHIFT;
      }
      const section = track.sections[this.section]!;
      // De kant die ze nu echt op gaat.
      const back = section.back !== returns;
      const way = back ? -1 : 1;
      this.pause = Math.max(0, this.pause - dt);
      const left = Math.min(returns ? this.done - section.from : section.to - this.done, room);
      const ahead = track.at(this.done + (Math.abs(this.speed) * 0.09 + 0.012) * (returns ? -1 : 1), section);
      const most = Math.min(back ? Math.abs(pace) * 0.62 : Math.abs(pace), Math.sqrt(GRIP / Math.max(0.01, Math.abs(ahead.bend))), Math.sqrt(2 * BRAKE * 0.62 * Math.max(0, left)));
      // Rijdt ze nog de verkeerde kant op, dan moet ze eerst stilstaan.
      const stops = this.speed * way < -0.02 || this.pause > 0 || left < 0.006;
      wanted = stops ? 0 : way * Math.max(left < 0.05 && room > left ? 0.05 : 0, most);
      const mark = track.at(this.done, track.sections[this.section]);
      const [dx, dz] = [this.x - mark.x, this.z - mark.z];
      const side = -Math.cos(mark.yaw) * dx + Math.sin(mark.yaw) * dz;
      const off = wrapAngle(this.yaw - mark.yaw);
      // Vooruit en achteruit sturen de voorwielen omgekeerd bij.
      bend = ahead.bend + (back ? off * 7 - side * 13 : -off * 7 - side * 13);
    }
    const aim = clamp(Math.atan(bend * CAR.base), -CAR.steer, CAR.steer);
    // Vanuit stilstand draait ze eerst haar wielen goed, anders begint ze meteen naast haar spoor.
    if (track && Math.abs(this.speed) < 0.04 && Math.abs(aim - this.steer) > 0.1) wanted = 0;
    this.steer += clamp((aim - this.steer) * (1 - Math.exp(-dt * 20)), -5 * dt, 5 * dt);
    const before = this.speed;
    const slows = Math.abs(wanted) < Math.abs(before) || wanted * before < 0;
    this.speed += clamp(wanted - before, -(slows ? BRAKE : GAIN) * dt, (slows ? BRAKE : GAIN) * dt);
    this.thrust = (this.speed - before) / dt;
    const far = this.speed * dt;
    Object.assign(this, along(this, Math.tan(this.steer) / CAR.base, far));
    this.rolled += far;
    let slide = 0;
    if (track) {
      const mark = track.at(this.done, track.sections[this.section]);
      const way = mark.back ? -1 : 1;
      const gone = way * (-Math.sin(mark.yaw) * (this.x - mark.x) - Math.cos(mark.yaw) * (this.z - mark.z));
      // In een bocht telt de weg langs de bocht, niet de rechte lijn. Over één beeld is dat hetzelfde.
      this.done = clamp(this.done + gone, track.sections[this.section]!.from, track.sections[this.section]!.to);
      if (track.slide && this.done > track.slide.from && this.done < track.slide.to) slide = track.slide.angle * clamp(Math.abs(this.speed) / 0.9);
    }
    this.slip += (slide - this.slip) * (1 - Math.exp(-dt * (slide ? 5.5 : 4)));
    if (!slide && Math.abs(this.slip) < 0.002) this.slip = 0;
    return !track || (this.left < 0.02 && Math.abs(this.speed) < 0.06);
  }

  /** Uitrijden zonder spoor. */
  coast(dt: number): void {
    if (this.track) this.take(null);
    this.step(dt, 0);
  }

  /** Hoe ver ze door kan rijden voor ze tegen een van deze aan komt. */
  room(blocks: readonly Block[]): number {
    const { track } = this;
    if (!track || blocks.length === 0) return Infinity;
    // Voorbij een keerpunt kijkt ze pas als ze daar staat.
    const { to, back } = track.sections[this.section]!;
    const end = Math.min(to, this.done + 1.5);
    // De voorste of achterste cirkel waar `short` mee rekent. Zo houdt een weg die de planner vrij vond haar niet alsnog op.
    const reach = back ? ENDS - CAR.back : ENDS + CAR.back;
    // Bumper aan bumper wil niemand: ze stopt een stukje eerder.
    const gap = 0.06 + CAR.long - ENDS;
    for (let far = this.done; far <= end; far += 0.05) {
      const { x, z, yaw } = track.at(far, track.sections[this.section]);
      const way = back ? -1 : 1;
      const [nx, nz] = [x - Math.sin(yaw) * way * reach, z - Math.cos(yaw) * way * reach];
      if (blocks.some((block) => Math.hypot(block.x - nx, block.z - nz) < block.r + CAR.half)) return Math.max(0, far - this.done - gap);
    }
    return Infinity;
  }
}

/** Een veer: gaat naar een doel en schiet er iets voorbij. */
class Spring {
  value = 0;
  speed = 0;
  constructor(private readonly quick: number, private readonly damping: number) {}
  update(goal: number, dt: number): number {
    const steps = Math.ceil(dt / 0.008);
    for (let i = 0; i < steps; i++) {
      this.speed += ((goal - this.value) * this.quick ** 2 - 2 * this.damping * this.quick * this.speed) * (dt / steps);
      this.value += this.speed * (dt / steps);
    }
    return this.value;
  }
}

/** Hoe de auto op zijn wielen en zijn veren staat: over een randje, omlaag met de neus bij remmen, naar buiten in de bocht. */
export class Ride {
  /** Onderkant van de voorwielen en de achterwielen. */
  front = 0;
  rear = 0;
  private falls = [0, 0];
  readonly nose = new Spring(17, 0.32);
  readonly side = new Spring(15, 0.34);
  readonly heave = new Spring(23, 0.26);

  settle(floor: number): void {
    [this.front, this.rear, this.falls] = [floor, floor, [0, 0]];
    for (const spring of [this.nose, this.side, this.heave]) [spring.value, spring.speed] = [0, 0];
  }

  /** `ground` geeft de hoogte van de grond, zo ver voor of achter de achteras. Geeft terug hoe hard er iets neerkwam. */
  update(dt: number, drive: Drive, ground: (far: number) => number): number {
    if (dt <= 0) return 0;
    let hit = 0;
    const axle = (i: 0 | 1, now: number, far: number) => {
      // Een rond wiel ligt op het hoogste punt eronder, ook als dat er net voor of achter zit.
      let under = -Infinity;
      for (let k = -3; k <= 3; k++) {
        const off = (k / 3) * CAR.wheel * 0.92;
        under = Math.max(under, ground(far + off) + Math.sqrt(CAR.wheel ** 2 - off * off) - CAR.wheel);
      }
      this.falls[i]! -= GRAVITY * dt;
      const next = now + this.falls[i]! * dt;
      if (next > under) return next;
      const push = (under - now) / dt - Math.max(-3, this.falls[i]!);
      // Klein gewiebel van het gras telt niet als een klap.
      if (Math.abs(push) > 0.35) {
        hit = Math.max(hit, Math.abs(push));
        this.heave.speed -= clamp(push, -1.2, 1.2) * 0.16;
        this.nose.speed += (i === 0 ? 1 : -1) * clamp(push, -1.2, 1.2) * 0.5;
      }
      this.falls[i] = Math.max(0, Math.min(1.2, (under - now) / dt));
      return under;
    };
    this.front = axle(0, this.front, CAR.base);
    this.rear = axle(1, this.rear, 0);
    const pull = drive.speed ** 2 * Math.tan(drive.steer) / CAR.base;
    this.nose.update(clamp(drive.thrust * 0.02, -0.085, 0.06), dt);
    // Naar buiten: in een bocht naar links helt ze naar rechts.
    this.side.update(clamp(pull * 0.036 + drive.slip * 0.09, -0.1, 0.1), dt);
    this.heave.update(0, dt);
    return hit;
  }

  /** Hoogte van het midden, en hoe schuin de auto op zijn wielen staat. Omhoog met de neus is positief. */
  get height(): number {
    return this.rear + ((this.front - this.rear) * CAR.back) / CAR.base;
  }

  get slope(): number {
    return Math.atan2(this.front - this.rear, CAR.base);
  }
}
