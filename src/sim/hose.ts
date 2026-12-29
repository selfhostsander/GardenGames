import { layout } from '../maps/layout';
import type { Collider, GameMap } from '../maps/types';
import { BALL_RADIUS, type Football } from './football';
import { nearestInteractable } from './interact';
import { GRAVITY, PIGEON_HEIGHT, PIGEON_RADIUS, STEP } from './pigeon';
import { isOver } from './shape';
import type { Visitor } from './visitors';
import { WET_TIME, soak, type Push } from './wet';

/** Zoveel seconden spuit de slang, en zo lang doet de kraan daarna niets. */
export const SPRAY_TIME = 7;
export const TAP_PAUSE = 5;
/** Zo snel komt er druk op, en zo snel loopt hij er weer af. */
const [OPENS, CLOSES] = [0.7, 0.45];
/** Zo lang na het opendraaien helpt pikken nog niet: anders draait de tweede die pikt hem meteen weer dicht. */
const LEAST_OPEN = 1;
/** Wie geraakt is, blijft zoveel seconden met rust. Zo zit niemand vast in de straal. */
export const HIT_PAUSE = 2.5;

/** Zo hard spoelt de bal weg, in meters per seconde, en zoveel daarvan komt er per stap bij. */
const [BALL_SPEED, BALL_PUSH] = [3.8, 0.45];

/** Zo dik is de straal, waar hij dieren raakt. */
const JET_RADIUS = 0.12;
/** Langer dan dit is water nooit onderweg. */
export const LONGEST_FLIGHT = 1.8;
/** Om de zoveel meter kijken we of het water ergens tegenaan komt. Het dunste ding in de tuin is dikker. */
const STRIDE = 0.04;

interface Spot { x: number; y: number; z: number }

/** Wat er over het netwerk gaat. Hieruit rekent elke computer dezelfde straal uit. */
export interface HoseInfo {
  seed: number;
  /** Zoveel seconden spuit hij al. */
  time: number;
  /** Op dit moment is het water op. */
  until: number;
}

/** Een beetje water: waar en hoe hard het uit de slang komt, en na hoeveel seconden het ergens tegenaan komt. */
export interface Parcel extends Spot {
  vx: number;
  vy: number;
  vz: number;
  life: number;
  /** Komt het op het gras terecht, of tegen een ding? */
  onGrass: boolean;
}

/** De slang en zijn straal, op elke computer hetzelfde. Kent geen spelers en beslist niets. */
export class Spray {
  readonly seed: number;
  time: number;
  until: number;
  private readonly waves: readonly { rate: number; phase: number }[];
  private readonly parcels: (Parcel | null)[] = [];

  constructor(private readonly map: GameMap, { seed, time, until }: HoseInfo) {
    [this.seed, this.time, this.until] = [seed, time, until];
    let state = seed + 1;
    const random = () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    this.waves = Array.from({ length: 18 }, () => ({ rate: 0.85 + 0.3 * random(), phase: random() * Math.PI * 2 }));
  }

  get info(): HoseInfo {
    return { seed: this.seed, time: this.time, until: this.until };
  }

  /** Is al het water geland? */
  get isOver(): boolean {
    return this.time > this.until + LONGEST_FLIGHT;
  }

  step(): void {
    this.time += STEP;
  }

  /** Draait hem dicht: er loopt nog even wat water uit. */
  close(): void {
    this.until = Math.min(this.until, this.time + CLOSES);
  }

  /** De druk op de slang, van 0 tot 1. */
  pressure(time: number): number {
    const share = Math.max(0, Math.min(1, time / OPENS, (this.until - time) / CLOSES));
    return share * share * (3 - 2 * share);
  }

  /** Een grillige beweging tussen -1 en 1, langzaam en snel door elkaar. Elke `channel` beweegt anders. */
  private sway(channel: number, time: number, pace: number): number {
    const wave = (i: number, rate: number) => {
      const { rate: own, phase } = this.waves[channel * 3 + i]!;
      return Math.sin(time * pace * rate * own * Math.PI * 2 + phase);
    };
    return wave(0, 1) * 0.58 + wave(1, 2.3) * 0.28 + wave(2, 4.7) * 0.14;
  }

  /** Waar het uiteinde van de slang is. Zonder druk ligt het in het gras. */
  nozzle(time: number): Spot {
    const { end } = layout.hose;
    const power = this.pressure(time);
    return {
      x: end.x + this.sway(0, time, 0.9) * 0.4 * power,
      y: this.map.terrain(end.x, end.z) + 0.03 + (0.72 + this.sway(1, time, 1.1) * 0.3) * power,
      z: end.z + this.sway(2, time, 0.9) * 0.4 * power,
    };
  }

  /** Waar het water neerkomt: ergens op het gazon. Met weinig druk komt het minder ver. */
  private target(from: Spot, time: number, power: number): { x: number; z: number } {
    const { lawn } = layout.hose;
    return {
      x: from.x + (lawn.x + this.sway(3, time, 0.42) * lawn.halfW - from.x) * power,
      z: from.z + (lawn.z + this.sway(4, time, 0.42) * lawn.halfD - from.z) * power,
    };
  }

  /** Het water dat op stap `index` uit de slang kwam, of null als er toen niets uit kwam. */
  parcel(index: number): Parcel | null {
    return (this.parcels[index] ??= index < 0 || index * STEP > this.until ? null : this.shoot(index * STEP));
  }

  private shoot(time: number): Parcel | null {
    const power = this.pressure(time);
    if (power <= 0.02) return null;
    const { terrain } = this.map;
    const from = this.nozzle(time);
    const target = this.target(from, time, power);
    const [dx, dz] = [target.x - from.x, target.z - from.z];
    const far = Math.max(0.1, Math.hypot(dx, dz));
    const rise = 0.82 + this.sway(5, time, 0.55) * 0.2;
    const drop = from.y - terrain(target.x, target.z);
    const flat = Math.sqrt((GRAVITY * far * far) / (2 * (far * Math.tan(rise) + drop)));
    const [vx, vy, vz] = [(dx / far) * flat, flat * Math.tan(rise), (dz / far) * flat];
    return { ...from, vx, vy, vz, ...this.fly(from, { x: vx, y: vy, z: vz }) };
  }

  /** Volgt het water tot het ergens tegenaan komt. */
  private fly(from: Spot, v: Spot): Pick<Parcel, 'life' | 'onGrass'> {
    const { colliders, terrain, bounds } = this.map;
    const flat = Math.hypot(v.x, v.z);
    const near = colliders.filter((c) => {
      const [dx, dz] = [c.x - from.x, c.z - from.z];
      const aside = Math.abs(dx * v.z - dz * v.x) / Math.max(1e-6, flat);
      return aside < (c.kind === 'circle' ? c.r : Math.hypot(c.halfW, c.halfD)) + STRIDE;
    });
    const isIn = (c: Collider, { x, y, z }: Spot) => y < c.height && y > (c.base ?? 0) && isOver(c, x, z, 0);
    let time = 0;
    while (time < LONGEST_FLIGHT) {
      time += STRIDE / Math.hypot(flat, v.y - GRAVITY * time);
      const at = drift(from, v, time);
      if (at.y <= terrain(at.x, at.z)) return { life: time, onGrass: true };
      if (at.x < bounds.minX || at.x > bounds.maxX || at.z < bounds.minZ || at.z > bounds.maxZ || near.some((c) => isIn(c, at))) return { life: time, onGrass: false };
    }
    return { life: LONGEST_FLIGHT, onGrass: false };
  }

  /** Al het water dat nu in de lucht is, van de slang af: steeds een plek en hoe lang het al onderweg is. Een gat is `null`. */
  *jet(time = this.time): Generator<{ at: Spot; parcel: Parcel; age: number } | null> {
    const newest = Math.floor(time / STEP + 1e-6);
    const oldest = Math.max(0, newest - Math.ceil(LONGEST_FLIGHT / STEP));
    for (let index = newest; index >= oldest; index--) {
      const parcel = this.parcel(index);
      const age = Math.max(0, time - index * STEP);
      yield parcel && age < parcel.life ? { at: drift(parcel, { x: parcel.vx, y: parcel.vy, z: parcel.vz }, age), parcel, age } : null;
    }
  }

  /**
   * Duwt de straal nu tegen iets rechtops van `height` hoog en `radius` dik, met zijn onderkant op deze plek? Dan staat hier
   * welke kant op en hoe hard. Ook te gebruiken voor een bal: neem dan twee keer de straal als hoogte.
   */
  pushAt({ x, y, z }: Spot, radius: number, height: number, time = this.time): Push | null {
    const reach = radius + JET_RADIUS;
    let last: Spot | null = null;
    for (const drop of this.jet(time)) {
      const from = last ?? drop?.at;
      last = drop?.at ?? null;
      if (!drop || !from) continue;
      const { at, parcel, age } = drop;
      // De slang zwiept, dus tussen twee beetjes water kan een flink stuk zitten.
      const pieces = Math.max(1, Math.ceil(Math.hypot(at.x - from.x, at.y - from.y, at.z - from.z) / reach));
      for (let i = 0; i < pieces; i++) {
        const t = i / pieces;
        const [px, py, pz] = [at.x + (from.x - at.x) * t, at.y + (from.y - at.y) * t, at.z + (from.z - at.z) * t];
        if (py < y - JET_RADIUS || py > y + height + JET_RADIUS || Math.hypot(px - x, pz - z) > reach) continue;
        const flat = Math.max(1e-6, Math.hypot(parcel.vx, parcel.vz));
        // Verder weg is het water uit elkaar gevallen en duwt het minder.
        return { x: parcel.vx / flat, z: parcel.vz / flat, strength: 1 - 0.6 * Math.min(1, age / LONGEST_FLIGHT) };
      }
    }
    return null;
  }
}

/** Waar iets is dat zoveel seconden geleden wegvloog. */
export const drift = (from: Spot, v: Spot, time: number): Spot =>
  ({ x: from.x + v.x * time, y: from.y + v.y * time - (GRAVITY * time * time) / 2, z: from.z + v.z * time });

/** De kraan in de lobbytuin. Alleen de host heeft er een: die beslist wanneer hij spuit en wie er nat wordt. */
export class Tap {
  spray: Spray | null = null;
  /** Seconden dat pikken nog niets doet. */
  private rest = 0;
  /** Hoe vaak elke speler gepikt en geraakt had bij de vorige stap. */
  private pecks = new Map<number, { pecks: number; attacks: number }>();

  constructor(private readonly map: GameMap, private readonly random: () => number = Math.random) {}

  /** Eén stap. Geeft terug of de gasten iets nieuws moeten horen. */
  step(visitors: readonly Visitor[], football?: Football): boolean {
    const turned = this.isTurned(visitors);
    this.rest = Math.max(0, this.rest - STEP);
    const { spray } = this;
    if (spray) {
      spray.step();
      this.hit(spray, visitors);
      if (football) this.wash(spray, football);
      if (spray.isOver) this.spray = null;
      if (!turned || spray.time <= LEAST_OPEN || spray.time >= spray.until - CLOSES) return false;
      spray.close();
      this.rest = CLOSES + TAP_PAUSE;
      return true;
    }
    if (!turned || this.rest > 0) return false;
    this.spray = new Spray(this.map, { seed: Math.floor(this.random() * 2 ** 31), time: 0, until: SPRAY_TIME });
    this.rest = SPRAY_TIME + TAP_PAUSE;
    return true;
  }

  /** Voor een ronde: alles dicht. */
  reset(): void {
    this.spray = null;
    this.rest = 0;
    this.pecks.clear();
  }

  /** Of er net iemand op de kraan pikte. Wie daar een ander dier raakt, draait er niet aan. */
  private isTurned(visitors: readonly Visitor[]): boolean {
    let turned = false;
    const now: typeof this.pecks = new Map();
    for (const { id, state: { pecks, x, z }, attacks } of visitors) {
      const before = this.pecks.get(id);
      now.set(id, { pecks, attacks });
      if (before && pecks > before.pecks && attacks === before.attacks && nearestInteractable(this.map, x, z)?.id === 'tap') turned = true;
    }
    this.pecks = now;
    return turned;
  }

  /** De straal spoelt de bal weg. Hoe harder die al met het water mee rolt, hoe minder er nog bij komt. */
  private wash(spray: Spray, football: Football): void {
    const { ball } = football;
    const push = spray.pushAt(ball, BALL_RADIUS, 2 * BALL_RADIUS);
    if (!push) return;
    const more = Math.max(0, BALL_SPEED * push.strength - ball.vx * push.x - ball.vz * push.z) * BALL_PUSH;
    football.push(push.x * more, push.z * more);
  }

  private hit(spray: Spray, visitors: readonly Visitor[]): void {
    for (const visitor of visitors) {
      const { state } = visitor;
      if ((state.wet ?? 0) > WET_TIME - HIT_PAUSE) continue;
      const push = spray.pushAt(state, PIGEON_RADIUS, PIGEON_HEIGHT);
      if (push) visitor.state = soak(state, push);
    }
  }
}
