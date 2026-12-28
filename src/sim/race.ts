import type { RaceMap } from '../maps/types';
import { placeOn, type TrackSpot } from '../maps/track';
import { ANIMALS, type AnimalKind } from './animals';
import { CARS, CAR_COLORS, type CarKind } from './cars';
import { NO_EMOTE } from './emotes';
import { STEP, type PigeonInput, type PigeonState } from './pigeon';
import { CAR_RADIUS, LOOSE_ACCU_TIME, axles, bump, dropSpot, freshCar, hitCar, isSafe, stepCar, type Driving } from './raceCar';
import { alongRoute, distanceOf, lapOf, nextGate, passes, pickupsOf, routeFrom, type Progress, type Route } from './raceCourse';
import { RaceDriver } from './raceDriver';
import { THING_TIME, drawItem, placeGroup, type RaceItem, type ThingKind } from './raceItems';
import { FIRST_BODY, NO_BODY, shuffled, type Body, type RoundBasics, type RoundPhase } from './round';

export const LAPS = 5;
/** Zoveel auto's doen er altijd mee. AI-dieren vullen aan. */
export const RACE_CARS = 8;
/** Zoveel seconden sta je in het startvak en kies je je auto. Ruim, want de tuin moet er bij iedereen staan. */
export const RACE_COUNT = 10;
/** Zoveel seconden heeft de rest nog als de eerste over de finish is. */
export const LAST_CALL = 30;
/** Langer duurt een race nooit. */
export const RACE_TIME = 5 * 60;
/** Zijn alle spelers binnen, dan zie je dat nog even voordat de uitslag komt. */
export const RACE_PAUSE = 3;
export const MAX_THINGS = 16;
/** Zo lang heb je geen last van wat je zelf neerlegt. */
const OWNER_SAFE = 1;
/** Zo lang is een nestkastje leeg, en een losse accu weg. */
const BOX_TIME = 2;
const ACCU_BACK = 5;
const PICK_REACH = CAR_RADIUS + 0.24;
export const MOLE_SPEED = 14;
/** Zoveel meter naast de baan rijd je echt weg, en na zoveel seconden sta je weer op de baan. */
const FAR_OFF = 3.5;
export const BACK_TIME = 3;
/** Zo lang ben je na het terugzetten niet te raken. */
const BACK_SAFE = 1.5;
/** Een slakkenspoor is een strook, half zo breed en half zo lang als dit keer twee. */
export const TRAIL = { halfW: 0.42, halfL: 1.2 };
const SIZES = { kabouter: 0.17, mol: 0.32 };

/** Iets wat iemand op de baan gezet heeft. */
export interface RaceThing {
  id: number;
  kind: ThingKind;
  /** Het dier dat het neerlegde. */
  owner: number;
  x: number;
  z: number;
  yaw: number;
  /** Seconden dat het er al is. */
  age: number;
  /** Alleen voor een mol: waar hij begon. Zo rekent elke computer zelf uit waar hij nu is. */
  short: boolean;
  from: number;
  aside: number;
}

/** Waar een mol na zoveel seconden is. Hij schuift langzaam naar het midden van de baan. */
export function moleAt({ track }: RaceMap, { short, from, aside }: Pick<RaceThing, 'short' | 'from' | 'aside'>, age: number): TrackSpot {
  const route: Route = { short, from };
  return alongRoute(track, route, 0.9 + age * MOLE_SPEED, aside * Math.max(0, 1 - age / 1.2));
}

export interface Racer {
  body: number;
  /** Null is een AI-dier. */
  player: number | null;
  car: CarKind;
  /** Plek in de lijst met kleuren, en het startnummer min een. */
  color: number;
  /** De ronde waar je nu in zit. */
  lap: number;
  /** De eindtijd in tienden van een seconde, of null als je nog rijdt. */
  time: number | null;
  /** Hele meters tot de finish. */
  left: number;
}

export interface RaceInfo extends RoundBasics {
  mode: 'race';
  /** Hele seconden tot de start. */
  countdown: number;
  /** Hele seconden tot het afgelopen is. Null zolang er nog niemand binnen is. */
  timeLeft: number | null;
  /** Iedereen op volgorde van plaats. */
  racers: Racer[];
  things: RaceThing[];
  /** Nummers van nestkastjes en accu's die er nu even niet zijn. */
  taken: number[];
  /** Alleen voor jou: zoveel seconden tot je vanzelf terug op de baan staat, of null. */
  back: number | null;
  winner: number | null;
}

interface Actor {
  body: Body & { state: Driving };
  player: number | null;
  car: CarKind;
  color: number;
  driver: RaceDriver;
  slot: TrackSpot;
  progress: Progress;
  metres: number;
  /** Je bent een controlepunt voorbijgereden zonder erdoor te gaan. */
  missed: boolean;
  last: { x: number; z: number };
  /** Seconden dat je al vaststaat of verdwaald bent, en sinds je terug bent gezet. */
  away: number;
  sinceBack: number;
  wants: boolean;
  time: number | null;
}

const seconds = (time: number) => Math.max(0, Math.ceil(time - 1e-6));

/** De regels van de race met RC-auto's. Alleen de host gebruikt dit. */
export class RaceRound {
  phase: RoundPhase = 'counting';
  version = 0;

  private readonly actors: Actor[];
  private countLeft = RACE_COUNT;
  private clock = 0;
  private lastCall: number | null = null;
  private doneFor = 0;
  private readonly home: Actor[] = [];
  private things: RaceThing[] = [];
  private nextThing = 1;
  /** Per nestkastje of accu hoeveel seconden hij nog weg is. */
  private readonly taken: number[];
  private winner: number | null = null;
  private final: Racer[] | null = null;
  private told = '';

  constructor(readonly map: RaceMap, players: readonly { id: number; animal: AnimalKind }[], private readonly random: () => number = Math.random) {
    const { track } = map;
    this.taken = pickupsOf(track).map(() => 0);
    const fresh = shuffled(ANIMALS.map(({ kind }) => kind).filter((kind) => !players.some(({ animal }) => animal === kind)), random);
    const rest = Array.from({ length: Math.max(0, RACE_CARS - players.length) }, (_, i) => ({ kind: fresh[i % fresh.length]!, player: null }));
    const roles: { kind: AnimalKind; player: number | null }[] = [...players.map(({ id, animal }) => ({ kind: animal, player: id })), ...rest];
    // De spelers krijgen eerst allemaal een andere auto. De startplek wordt eerlijk geloot.
    const cars = shuffled(CARS.map(({ kind }) => kind), random);
    const order = shuffled(roles.map((_, i) => i), random);
    this.actors = roles.map(({ kind, player }, i) => {
      const slot = track.slots[order[i]! % track.slots.length]!;
      const { x, z, yaw } = slot;
      const state: Driving = {
        x, z, y: map.terrain(x, z), yaw, head: 0, vx: 0, vz: 0, vy: 0, peckLeft: 0, pecks: 0, slowLeft: 0, carries: false, life: 0, stamina: null, ...NO_EMOTE, car: freshCar(),
      };
      return {
        body: { id: FIRST_BODY + i, kind, state, attacks: 0, angry: false, dead: false }, player, car: cars[i % cars.length]!, color: i % CAR_COLORS.length,
        driver: new RaceDriver(random), slot, progress: { passed: 0 }, metres: placeOn(track, x, z).at - track.length, missed: false, last: { x, z }, away: 0, sinceBack: 9, wants: false, time: null,
      };
    });
  }

  get bodies(): Body[] {
    return this.actors.map(({ body }) => body);
  }

  bodyOf(player: number): Body | null {
    return this.actorOf(player)?.body ?? null;
  }

  info(player: number): RaceInfo {
    const actor = this.actorOf(player);
    return {
      mode: 'race',
      phase: this.phase,
      bodyId: actor?.body.id ?? NO_BODY,
      animals: this.actors.map(({ body: { id, kind } }) => ({ id, kind })),
      countdown: seconds(this.countLeft),
      timeLeft: this.timeLeft,
      racers: this.final ?? this.ranking().map((one) => this.racer(one)),
      things: this.things.map((thing) => ({ ...thing, age: Math.round(thing.age * 100) / 100 })),
      taken: this.taken.flatMap((left, i) => (left > 0 ? [i] : [])),
      back: actor ? this.backIn(actor) : null,
      winner: this.winner,
    };
  }

  /** In het startvak wissel je met de itemknop van auto. */
  control(player: number, input: PigeonInput): void {
    const actor = this.actorOf(player);
    if (!actor) return;
    if (this.phase === 'counting' && input.peck) {
      actor.car = CARS[(CARS.findIndex(({ kind }) => kind === actor.car) + 1) % CARS.length]!.kind;
      this.version++;
    }
    if (this.phase === 'playing' && actor.time === null) this.drive(actor, input);
  }

  /** Iemand vertrekt. Zijn auto verdwijnt, en de race gaat door. */
  leave(player: number): void {
    const actor = this.actorOf(player);
    if (!actor) return;
    this.actors.splice(this.actors.indexOf(actor), 1);
    if (this.phase !== 'over' && this.home.includes(actor)) this.home.splice(this.home.indexOf(actor), 1);
    this.version++;
  }

  tick(): void {
    if (this.phase === 'counting') {
      this.countLeft -= STEP;
      if (seconds(this.countLeft) === 0) this.enter('playing');
    } else {
      const isPlaying = this.phase === 'playing';
      const order = this.ranking();
      for (const actor of this.actors) {
        // Wie binnen is, rijdt vanzelf nog een stuk door, zodat de finish vrij blijft.
        if (actor.time !== null || (isPlaying && actor.player === null)) this.drive(actor, this.think(actor, order));
        else if (!isPlaying) this.drive(actor, { moveX: 0, moveZ: 0, yaw: 0, peck: false, jump: false, sprint: false });
      }
      this.bumpAll();
      if (isPlaying) this.play();
      this.moveThings();
    }
    const news = [this.countLeft, this.timeLeft ?? -1].map(seconds).join() + this.ranking().map((actor) => `${actor.body.id}:${lapOf(actor.progress, this.map.track)}:${this.backIn(actor) ?? ''}`).join();
    if (news !== this.told) this.version++;
    this.told = news;
  }

  private play(): void {
    this.clock += STEP;
    const finished: Actor[] = [];
    for (const actor of this.actors) this.follow(actor, finished);
    // Gaan er twee tegelijk over de streep, dan is de voorste eerst.
    const { yaw } = this.map.track.checkpoints[0]!;
    const ahead = ({ body: { state } }: Actor) => -Math.sin(yaw) * state.x - Math.cos(yaw) * state.z;
    for (const actor of finished.sort((a, b) => ahead(b) - ahead(a))) {
      actor.time = this.clock;
      this.home.push(actor);
      this.lastCall ??= LAST_CALL;
      this.version++;
    }
    this.pickUp();
    this.trip();
    if (this.lastCall !== null) this.lastCall -= STEP;
    const isBusy = this.actors.some(({ player, time }) => player !== null && time === null);
    this.doneFor = isBusy || !this.home.length ? 0 : this.doneFor + STEP;
    if (this.timeLeft === 0 || this.doneFor > RACE_PAUSE) this.finish();
  }

  /** De laatste seconden, of null zolang er nog geen haast is. */
  private get timeLeft(): number | null {
    const total = RACE_TIME - this.clock;
    if (this.lastCall !== null) return seconds(Math.min(this.lastCall, total));
    return total <= LAST_CALL ? seconds(total) : null;
  }

  private finish(): void {
    this.winner = this.home[0]?.body.id ?? null;
    this.final = this.ranking().map((actor) => this.racer(actor));
    this.enter('over');
  }

  private enter(phase: RoundPhase): void {
    this.phase = phase;
    this.version++;
  }

  // --- Rijden ---

  private drive(actor: Actor, input: PigeonInput): void {
    const { body } = actor;
    const before = body.state;
    if (input.jump && actor.sinceBack > 1.5 && this.mayReturn(actor)) return this.putBack(actor);
    body.state = stepCar(before, input, this.map);
    actor.wants = Math.abs(input.moveZ) > 0.2;
    const { item } = before.car;
    if (item && !body.state.car.item) this.used(actor, item);
  }

  /** Terug naar de baan mag als je er af bent of bijna stilstaat. */
  private mayReturn({ progress, missed, body: { state } }: Actor): boolean {
    return progress.passed > 0 && (missed || Math.hypot(state.vx, state.vz) < 2.5 || !placeOn(this.map.track, state.x, state.z).isOn);
  }

  private putBack(actor: Actor): void {
    const { track, terrain } = this.map;
    const { passed } = actor.progress;
    const gate: TrackSpot = passed === 0 ? actor.slot : track.checkpoints[(passed - 1) % track.checkpoints.length]!;
    const spots = [0, 0.85, -0.85].map((aside) => ({ x: gate.x + Math.cos(gate.yaw) * aside, z: gate.z - Math.sin(gate.yaw) * aside }));
    const roomAt = (spot: { x: number; z: number }) => Math.min(1.2, ...this.actors.filter((other) => other !== actor).map(({ body: { state } }) => Math.hypot(state.x - spot.x, state.z - spot.z)));
    const { x, z } = passed === 0 ? gate : spots.sort((a, b) => roomAt(b) - roomAt(a))[0]!;
    const { state } = actor.body;
    actor.body.state = { ...state, x, z, y: terrain(x, z), yaw: gate.yaw, vx: 0, vz: 0, life: state.life + 1, car: { ...freshCar(), item: state.car.item, pot: state.car.pot, safe: BACK_SAFE } };
    Object.assign(actor, { last: { x, z }, away: 0, sinceBack: 0, missed: false });
    this.version++;
  }

  private bumpAll(): void {
    const { actors, map } = this;
    actors.forEach((a, i) => {
      for (const b of actors.slice(i + 1)) {
        const pushed = bump(a.body.state, b.body.state, map);
        if (pushed) [a.body.state, b.body.state] = pushed;
      }
    });
  }

  /** Door welk controlepunt iemand net reed, hoever hij is, en of hij hulp nodig heeft. */
  private follow(actor: Actor, finished: Actor[]): void {
    const { track } = this.map;
    const { progress, body: { state } } = actor;
    const gate = nextGate(progress, track);
    if (passes(gate, actor.last, state)) {
      progress.passed++;
      if (actor.time === null && progress.passed > LAPS * track.checkpoints.length) finished.push(actor);
    }
    actor.last = { x: state.x, z: state.z };
    const place = placeOn(track, state.x, state.z);
    const { metres, isPast } = distanceOf(progress, track, place.at);
    actor.metres = metres;
    actor.missed = isPast;
    actor.sinceBack += STEP;
    const isStuck = actor.wants && !state.car.hit && Math.hypot(state.vx, state.vz) < 0.5;
    const isLost = isPast || place.room < -FAR_OFF;
    actor.away = isStuck || isLost ? actor.away + STEP : 0;
    if (actor.away >= BACK_TIME) this.putBack(actor);
  }

  private backIn({ away, time }: Actor): number | null {
    return time === null && away > 0.5 && this.phase === 'playing' ? Math.max(1, seconds(BACK_TIME - away)) : null;
  }

  private think(actor: Actor, order: readonly Actor[]): PigeonInput {
    const { body } = actor;
    const at = order.indexOf(actor);
    const gap = (other?: Actor) => (other ? Math.abs(other.metres - actor.metres) : Infinity);
    const traps = this.things.filter(({ owner, age }) => owner !== body.id || age > OWNER_SAFE);
    return actor.driver.think(body.state, this.map, { traps, ahead: gap(order[at - 1]), behind: gap(order[at + 1]), lap: lapOf(actor.progress, this.map.track) });
  }

  // --- Items ---

  private pickUp(): void {
    this.taken.forEach((left, i) => {
      if (left <= 0) return;
      this.taken[i] = left - STEP;
      if (left <= STEP) this.version++;
    });
    const order = this.ranking();
    const all = pickupsOf(this.map.track);
    order.forEach((actor, at) => {
      const { body } = actor;
      if (actor.time !== null) return;
      const ends = axles(body.state.x, body.state.z, body.state.yaw);
      all.forEach((pickup, i) => {
        const { car } = body.state;
        if (this.taken[i]! > 0 || (!pickup.isAccu && car.item) || !ends.some(({ x, z }) => Math.hypot(x - pickup.x, z - pickup.z) < PICK_REACH)) return;
        this.taken[i] = pickup.isAccu ? ACCU_BACK : BOX_TIME;
        const next = pickup.isAccu ? { accu: Math.max(car.accu, LOOSE_ACCU_TIME) } : { item: drawItem(placeGroup(at + 1, order.length, order[0]!.metres - actor.metres), this.random) };
        body.state = { ...body.state, car: { ...car, ...next } };
        this.version++;
      });
    });
  }

  /** Wat een item buiten je eigen auto doet. */
  private used(actor: Actor, item: RaceItem): void {
    if (item !== 'slak' && item !== 'kabouter' && item !== 'mol') return;
    const { body } = actor;
    const { state } = body;
    const { track } = this.map;
    const { aside, ...route } = routeFrom(track, state.x, state.z);
    const still = { short: false, from: 0, aside: 0 };
    const spot = item === 'mol' ? { ...route, aside, ...moleAt(this.map, { ...route, aside }, 0) } : { ...still, ...dropSpot(state, item), yaw: state.yaw };
    const { x, z, yaw, short, from } = spot;
    this.things.push({ id: this.nextThing++, kind: item, owner: body.id, x, z, yaw, age: 0, short, from, aside: spot.aside });
    if (this.things.length > MAX_THINGS) this.things.shift();
    this.version++;
  }

  private moveThings(): void {
    const { length } = this.things;
    for (const thing of this.things) {
      thing.age += STEP;
      if (thing.kind !== 'mol') continue;
      const { x, z, yaw } = moleAt(this.map, thing, thing.age);
      Object.assign(thing, { x, z, yaw });
    }
    this.things = this.things.filter(({ kind, age }) => age < THING_TIME[kind]);
    if (this.things.length !== length) this.version++;
  }

  /** Wie rijdt er ergens overheen? */
  private trip(): void {
    for (const actor of this.actors) {
      if (actor.time !== null) continue;
      const { body } = actor;
      for (const thing of [...this.things]) {
        if ((thing.owner === body.id && thing.age < OWNER_SAFE) || !touches(body.state, thing)) continue;
        // Een kabouter valt altijd om, en een mol is schrikachtig. Een spoor blijft liggen.
        if (thing.kind !== 'slak') this.things.splice(this.things.indexOf(thing), 1);
        else if (isSafe(body.state.car)) continue;
        body.state = { ...body.state, car: hitCar(body.state.car, thing.kind) };
        this.version++;
      }
    }
  }

  // --- De stand ---

  private ranking(): Actor[] {
    const { home } = this;
    return [...home, ...this.actors.filter((actor) => !home.includes(actor)).sort((a, b) => b.metres - a.metres || a.body.id - b.body.id)];
  }

  private racer({ body, player, car, color, progress, time, metres }: Actor): Racer {
    const { track } = this.map;
    return {
      body: body.id, player, car, color, lap: Math.min(LAPS, Math.max(1, lapOf(progress, track))), time: time === null ? null : Math.round(time * 10),
      left: time === null ? Math.max(0, Math.ceil(LAPS * track.length - metres)) : 0,
    };
  }

  private actorOf(player: number): Actor | undefined {
    return this.actors.find((actor) => actor.player === player);
  }
}

/** Of een auto iets op de baan raakt. */
export function touches(state: PigeonState, { kind, x, z, yaw }: Pick<RaceThing, 'kind' | 'x' | 'z' | 'yaw'>): boolean {
  return axles(state.x, state.z, state.yaw).some((end) => {
    const [dx, dz] = [end.x - x, end.z - z];
    if (kind !== 'slak') return Math.hypot(dx, dz) < CAR_RADIUS + SIZES[kind];
    const [across, along] = [Math.cos(yaw) * dx - Math.sin(yaw) * dz, Math.sin(yaw) * dx + Math.cos(yaw) * dz];
    return Math.abs(across) < TRAIL.halfW + CAR_RADIUS * 0.5 && Math.abs(along) < TRAIL.halfL;
  });
}
