import { CAGE, layout, type CageSpot } from '../../maps/layout';
import type { GameMap } from '../../maps/types';
import { GRAVITY, resolveCollisions, wrapAngle } from '../../sim/pigeon';
import { clamp } from '../animals/flesh';
import { DISH } from './hen';
import type { Spot } from './mover';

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
const endOf = (from: Stance, legs: readonly Leg[]) => legs.reduce((at, { turn, far, back }) => along(at, turn / BEND, back ? -far : far), from);

/** Eén rit: om de twee centimeter een plek, met de bocht die daar hoort. */
export class Track {
  static readonly STEP = 0.02;
  readonly marks: Mark[] = [];
  readonly length: number;
  /** Tussen deze twee afstanden breekt de achterkant uit, met zoveel radialen. */
  slide: { from: number; to: number; angle: number } | null = null;
  private readonly turns: number[] = [];

  constructor(from: Stance, legs: readonly Leg[]) {
    let at = from;
    let done = 0;
    let kept = 0;
    const back = legs[0]?.back ?? false;
    this.marks.push({ ...from, bend: (legs[0]?.turn ?? 0) / BEND, back });
    legs.forEach(({ turn, far, back = false }, i) => {
      if (i > 0 && back !== (legs[i - 1]!.back ?? false)) this.turns.push(done);
      while (kept + Track.STEP <= done + far) {
        kept += Track.STEP;
        this.marks.push({ ...along(at, turn / BEND, (kept - done) * (back ? -1 : 1)), bend: turn / BEND, back });
      }
      at = along(at, turn / BEND, back ? -far : far);
      done += far;
    });
    this.length = done;
    this.turns.push(done);
  }

  at(far: number): Mark {
    const i = clamp(far / Track.STEP, 0, this.marks.length - 1);
    const mark = this.marks[Math.floor(i)]!;
    return { ...along(mark, mark.bend, (far - Math.floor(i) * Track.STEP) * (mark.back ? -1 : 1)), bend: mark.bend, back: mark.back };
  }

  /** Tot hier rijdt ze dezelfde kant op. Daarna moet ze stilstaan om te schakelen. */
  until(far: number): number {
    return this.turns.find((turn) => turn > far + 1e-3) ?? this.length;
  }
}

/** Iets wat in de weg staat. */
export interface Block extends Spot { r: number }

/** De plek van de auto in haar kooi, links van het voerbakje, met de neus naar buiten. */
const LANE = -0.08;

/** Kent de weg: zet een rit uit waar de hele auto past. */
export class Planner {
  private readonly cage: CageSpot = layout.cages.race;
  private readonly others = new WeakMap<GameMap, GameMap>();
  /** Zo staat de achteras in de kooi, en bij Start. */
  readonly home: Stance;
  readonly start: Stance;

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
    return front < 0.62 && Math.abs(right - LANE) < 0.05 && Math.abs(wrapAngle(at.yaw - this.home.yaw)) < 0.12;
  }

  /** Past de hele auto hier? */
  fits(at: Stance, map: GameMap, blocks: readonly Block[] = []): boolean {
    let rest = this.others.get(map);
    if (!rest) {
      const { x, z } = this.cage;
      rest = { ...map, colliders: map.colliders.filter((c) => Math.hypot(c.x - x, c.z - z) > 0.05) };
      this.others.set(map, rest);
    }
    const [fx, fz] = [-Math.sin(at.yaw), -Math.cos(at.yaw)];
    for (const far of [CAR.back - 0.17, CAR.back, CAR.back + 0.17]) {
      const [x, z] = [at.x + fx * far, at.z + fz * far];
      const free = resolveCollisions(x, z, CAR.half + 0.025, rest, map.terrain(x, z));
      if (Math.hypot(free.x - x, free.z - z) > 1e-6) return false;
      if (blocks.some((block) => Math.hypot(block.x - x, block.z - z) < block.r + CAR.half)) return false;
    }
    // Van haar eigen kooi tellen de stijlen, het deurtje en het voerbakje.
    for (const far of [CAR.back - CAR.long, CAR.back - 0.1, CAR.back + 0.1, CAR.back + CAR.long]) for (const side of [-1, 1]) {
      const { right, front } = this.seen({ x: at.x + fx * far - fz * side * CAR.half, z: at.z + fz * far + fx * side * CAR.half });
      if (Math.abs(right) > CAGE.width / 2 + 0.02 || Math.abs(front) > CAGE.depth / 2 + 0.02) continue;
      if (Math.abs(right) > 0.275 || front < 0.02 - CAGE.depth / 2) return false;
      if (Math.hypot(right - DISH.right, front - DISH.front) < DISH.radius) return false;
    }
    return true;
  }

  private clear(track: Track, map: GameMap, blocks: readonly Block[]): boolean {
    // Waar ze al staat, daar staat ze: alleen de rest van de weg moet vrij zijn.
    for (let i = 4; i < track.marks.length; i += 3) if (!this.fits(track.marks[i]!, map, blocks)) return false;
    return this.fits(track.at(track.length), map, blocks);
  }

  /** De beste rit die past. Past er geen, dan null. */
  private best(from: Stance, options: Leg[][], map: GameMap, blocks: readonly Block[]): Track | null {
    const priced = options.map((legs) => ({ legs, cost: lengthOf(legs) + legs.filter(({ back }, i) => i > 0 && back !== legs[i - 1]!.back).length * 0.7 })).sort((a, b) => a.cost - b.cost);
    for (const { legs } of priced) {
      const track = new Track(from, legs);
      if (this.clear(track, map, blocks)) return track;
    }
    return null;
  }

  /** Een eerste stukje de andere kant op, voor als het niet in één keer lukt. */
  private starts(back: boolean): Leg[][] {
    return ([0, 1, -1] as const).flatMap((turn) => [0.25, 0.5, 0.8, 1.15].map((far): Leg[] => [{ turn, far, back }]));
  }

  /** Vooruit naar een plek. Staat ze nog in haar kooi, dan rijdt ze eerst recht naar buiten. */
  to(from: Stance, goal: Stance, map: GameMap, blocks: readonly Block[] = []): Track | null {
    const { front } = this.seen(from);
    const first: Leg[][] = this.inLane(from) ? [0.5, 0.6, 0.72, 0.9].filter((out) => out > front).map((out) => [{ turn: 0, far: out - front, back: false }]) : [[]];
    const go = (starts: Leg[][]) => this.best(from, starts.flatMap((start) => ways(endOf(from, start), goal, false).map((legs) => [...start, ...legs])), map, blocks);
    return go(first) ?? go(this.starts(true));
  }

  /** Terug naar haar kooi: het laatste stuk altijd achteruit, recht het plankje op. */
  back(from: Stance, map: GameMap, blocks: readonly Block[] = []): Track | null {
    const { home } = this;
    if (this.inLane(from)) return new Track(from, ways(from, home, true).sort((a, b) => lengthOf(a) - lengthOf(b))[0]!);
    const ends: { from: Stance; legs: Leg[] }[] = [];
    for (const out of [0.52, 0.68, 0.9]) {
      const gate = this.lane(out);
      const straight: Leg = { turn: 0, far: Math.hypot(gate.x - home.x, gate.z - home.z), back: true };
      ends.push({ from: gate, legs: [straight] });
      for (const turn of [1, -1] as const) for (const angle of [0.35, 0.7, 1.05, 1.4, 1.75]) {
        // Wie hier vooruit vandaan zou rijden, komt er achteruit weer langs.
        ends.push({ from: along(gate, turn / BEND, angle * BEND), legs: [{ turn, far: angle * BEND, back: true }, straight] });
      }
    }
    const turned = (start: Leg[]) => ends.flatMap((end) => ways(endOf(from, start), end.from, false).map((legs) => [...start, ...legs, ...end.legs]));
    const direct = (start: Leg[]) => ends.slice(0, 1).flatMap((end) => ways(endOf(from, start), end.from, true).map((legs) => [...start, ...legs, ...end.legs]));
    return this.best(from, [...turned([]), ...direct([]), ...this.starts(false).flatMap(direct)], map, blocks) ?? this.best(from, this.starts(true).flatMap(turned), map, blocks);
  }

  /** Langs een paar punten, zonder dat het uitmaakt met welke kant ze daar aankomt. */
  past(from: Stance, spots: readonly Spot[], map: GameMap): Track | null {
    let at = from;
    const legs: Leg[] = [];
    const { front } = this.seen(from);
    if (this.inLane(from)) legs.push({ turn: 0, far: 0.55 - Math.min(0.5, front), back: false });
    at = endOf(at, legs);
    spots.forEach((spot, i) => {
      const next = spots[i + 1];
      const options = Array.from({ length: 16 }, (_, k) => (k * Math.PI) / 8).flatMap((yaw) => ways(at, { ...spot, yaw }, false).map((way) => {
        const off = next ? Math.abs(wrapAngle(Math.atan2(spot.x - next.x, spot.z - next.z) - yaw)) : 0;
        return { way, cost: lengthOf(way) + off * 0.35 + (this.clear(new Track(at, way), map, []) ? 0 : 20) };
      }));
      const { way } = options.reduce((a, b) => (a.cost <= b.cost ? a : b));
      legs.push(...way);
      at = endOf(at, way);
    });
    return legs.length ? new Track(from, legs) : null;
  }

  /** Een rondje langs vaste plekken, dat eindigt waar het laatste punt ligt. */
  through(from: Stance, stops: readonly Stance[], map: GameMap, blocks: readonly Block[]): Track | null {
    let at = from;
    const legs: Leg[] = [];
    for (const stop of stops) {
      const way = ways(at, stop, false).sort((a, b) => lengthOf(a) - lengthOf(b))[0]!;
      legs.push(...way);
      at = endOf(at, way);
    }
    const track = new Track(from, legs);
    return this.clear(track, map, blocks) ? track : null;
  }

  /** Een stukje recht vooruit of achteruit, met een flauwe bocht als dat beter past. */
  nudge(from: Stance, far: number, map: GameMap): Track | null {
    return this.best(from, ([0, 1, -1] as const).map((turn): Leg[] => [{ turn, far: Math.abs(far), back: far < 0 }]), map, []);
  }
}

/** De achteras bij een auto die met zijn midden op deze plek staat. */
export const behind = ({ x, z, yaw }: Stance): Stance => ({ x: x + Math.sin(yaw) * CAR.back, z: z + Math.cos(yaw) * CAR.back, yaw });

/** Meters per seconde erbij en eraf, elke seconde. */
const GAIN = 2.1;
const BRAKE = 3.4;
/** Zo hard mag ze door een bocht getrokken worden. */
const GRIP = 2.6;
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
  /** Waar het stuur heen draait als ze nergens heen rijdt. */
  aim = 0;
  private pause = 0;

  put({ x, z, yaw }: Stance): void {
    Object.assign(this, { x, z, yaw, speed: 0, steer: 0, thrust: 0, slip: 0, track: null, done: 0, pause: 0 });
  }

  take(track: Track | null): void {
    this.track = track;
    this.done = 0;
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
    return this.track?.at(this.done).back ?? false;
  }

  /** Zoveel meter is het nog tot ze stil moet staan. */
  get left(): number {
    return this.track ? this.track.length - this.done : 0;
  }

  /** Eén stap. `pace` is hoe hard ze wil, `room` hoeveel meter er vrij is. Geeft true terug als ze er is en stilstaat. */
  step(dt: number, pace: number, room = Infinity): boolean {
    if (dt <= 0) return false;
    const { track } = this;
    let [wanted, bend] = [0, this.speed ? Math.tan(this.steer) / CAR.base : Math.tan(this.aim) / CAR.base];
    if (track) {
      let end = track.until(this.done);
      if (end - this.done < 0.012 && Math.abs(this.speed) < 0.12 && end < track.length) {
        this.done = end + 2e-3;
        this.pause = SHIFT;
        end = track.until(this.done);
      }
      const back = track.at(this.done + 1e-3).back;
      const way = back ? -1 : 1;
      this.pause = Math.max(0, this.pause - dt);
      const left = Math.min(end - this.done, room);
      const ahead = track.at(Math.min(end - 1e-3, this.done + Math.abs(this.speed) * 0.09 + 0.012));
      const most = Math.min(back ? pace * 0.62 : pace, Math.sqrt(GRIP / Math.max(0.01, Math.abs(ahead.bend))), Math.sqrt(2 * BRAKE * 0.62 * Math.max(0, left)));
      // Rijdt ze nog de verkeerde kant op, dan moet ze eerst stilstaan.
      const stops = this.speed * way < -0.02 || this.pause > 0 || left < 0.006;
      wanted = stops ? 0 : way * Math.max(left < 0.05 && room > left ? 0.05 : 0, most);
      const mark = track.at(this.done);
      const [dx, dz] = [this.x - mark.x, this.z - mark.z];
      const side = -Math.cos(mark.yaw) * dx + Math.sin(mark.yaw) * dz;
      const off = wrapAngle(this.yaw - mark.yaw);
      // Vooruit en achteruit sturen de voorwielen omgekeerd bij.
      bend = ahead.bend + (back ? off * 7 - side * 13 : -off * 7 - side * 13);
    }
    const aim = clamp(Math.atan(bend * CAR.base), -CAR.steer, CAR.steer);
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
      const mark = track.at(this.done);
      const way = mark.back ? -1 : 1;
      const gone = way * (-Math.sin(mark.yaw) * (this.x - mark.x) - Math.cos(mark.yaw) * (this.z - mark.z));
      // In een bocht telt de weg langs de bocht, niet de rechte lijn. Over één beeld is dat hetzelfde.
      this.done = clamp(this.done + gone, 0, Math.min(track.length, track.until(this.done)));
      if (track.slide && this.done > track.slide.from && this.done < track.slide.to) slide = track.slide.angle * clamp(Math.abs(this.speed) / 0.9);
    }
    this.slip += (slide - this.slip) * (1 - Math.exp(-dt * (slide ? 5.5 : 4)));
    if (!slide && Math.abs(this.slip) < 0.002) this.slip = 0;
    return !track || (this.left < 0.02 && Math.abs(this.speed) < 0.06);
  }

  /** Uitrijden zonder spoor. */
  coast(dt: number): void {
    this.track = null;
    this.step(dt, 0);
  }

  /** Hoe ver ze door kan rijden voor ze tegen een van deze aan komt. */
  room(blocks: readonly Block[]): number {
    const { track } = this;
    if (!track || blocks.length === 0) return Infinity;
    const end = Math.min(track.length, this.done + 1.5);
    const back = track.at(this.done + 1e-3).back;
    // De neus steekt verder voor de achteras uit dan de kont.
    const reach = back ? CAR.long - CAR.back : CAR.long + CAR.back;
    for (let far = this.done; far <= end; far += 0.05) {
      const { x, z, yaw } = track.at(far);
      const way = back ? -1 : 1;
      const [nx, nz] = [x - Math.sin(yaw) * way * reach, z - Math.cos(yaw) * way * reach];
      if (blocks.some((block) => Math.hypot(block.x - nx, block.z - nz) < block.r + CAR.half)) return Math.max(0, far - this.done - 0.06);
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
