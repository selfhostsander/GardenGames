import * as THREE from 'three';
import { CAGE, beforeCage, layout, type CageSpot } from '../../maps/layout';
import type { HenSound } from '../../audio/henSounds';
import type { GameChoice } from '../../sim/modes';
import { GRAVITY, resolveCollisions, wrapAngle } from '../../sim/pigeon';
import type { HenPlumage } from '../animals/chicken';
import { clamp } from '../animals/flesh';
import { seededRandom } from '../textures';
import { HEN_LEGS, Walker, gapTo, headingTo, type Legs, type Spot } from './mover';
import { HenRig } from './rig';
import { HEN_RADIUS, OUTSIDE, isFree, route } from './route';
import type { CageDoor, HenGuest, HenWorld } from './world';

/**
 * Waar een kip nu is. In haar kooi, op weg naar Start, bij Start, op weg terug, of vooruit gerend omdat het spel begint.
 * Van elke plek kan ze op elk moment naar een andere: de host mag zo vaak wisselen als hij wil.
 */
export type Where = 'kooi' | 'heen' | 'start' | 'terug' | 'weg';

/** Zover steekt een snavel uit, en zo ver kijkt ze vooruit of er een randje komt. */
const BEAK = 0.21;
const PROBE = 0.17;
/** Een hoogteverschil waar ze overheen springt in plaats van stapt. */
const LEDGE = 0.035;
/** Zo hoog springt ze boven een randje uit, en uit haar kooi. */
const HOP = 0.05;
const LEAP = 0.16;
/** Zo lang duurt juichen en schrikken. */
const CHEER = 1.5;
const FRIGHT = 0.9;

/** Het bakje met voer in de kooi, gezien vanuit het midden: naar rechts en naar voren. */
export const DISH = { right: 0.2, front: 0.22, radius: 0.085, height: 0.05 } as const;

/**
 * Een kip uit een van de kooien. Deze klasse regelt wat voor elke kip hetzelfde is: naar buiten springen, naar Start lopen,
 * teruggaan, schrikken, juichen en meetellen. Een eigen kip vult in wat ze aanheeft en wat ze doet, in `inCage` en `atStart`.
 *
 * Zo werkt een beeld: `rig.rest()` zet de houding op gewoon staan, dan vullen de functies hieronder in wat er anders is, en
 * daarna beweegt de rig daar soepel naartoe. Verplaatsen gaat altijd via `walker` (of een eigen `place`).
 */
export class GameHen {
  readonly rig: HenRig;
  /** Losse spullen die niet aan haar vastzitten: een snor op het gras, confetti. In gewone tuincoördinaten. */
  readonly props = new THREE.Group();
  readonly walker: Walker;
  where: Where = 'kooi';
  /** Zoveel seconden is ze hier al mee bezig. */
  clock = 0;
  protected readonly random: () => number;
  protected readonly cage: CageSpot;
  /** Hier staat ze in haar kooi, met haar snavel naar het deurtje, en hier staat ze er net buiten. */
  protected readonly inside: Spot & { yaw: number };
  protected readonly outside: Spot;
  /** Het voer in haar kooi. */
  protected readonly dish: Spot;
  /** Hier hoort ze bij Start. */
  protected readonly spot: Spot & { yaw: number } = layout.henSpot;
  protected path: Spot[] = [];
  /** Hoogte in de wereld en hoe snel ze stijgt. */
  protected y = 0;
  protected vy = 0;
  protected airborne = false;
  protected cheering = 0;
  protected fright = 0;
  private seenReady = 0;
  private seenCount: number | null = null;
  private readonly timers = new Map<string, number>();

  constructor(readonly id: GameChoice, plumage: HenPlumage, protected readonly door: CageDoor, size = 1, legs: Legs = HEN_LEGS) {
    this.rig = new HenRig(plumage, size);
    this.walker = new Walker(legs);
    this.random = seededRandom([...id].reduce((sum, letter) => sum * 31 + letter.charCodeAt(0), 7) % 99991);
    this.cage = layout.cages[id];
    const { turn } = this.cage;
    this.inside = { ...beforeCage(this.cage, -0.04), yaw: wrapAngle(turn + Math.PI) };
    this.outside = beforeCage(this.cage, OUTSIDE);
    this.dish = this.local(DISH.right, DISH.front);
  }

  /** Een plek in de kooi: zoveel naar rechts en naar voren, gezien door iemand die ervoor staat. */
  protected local(right: number, front: number): Spot {
    const { x, z, turn } = this.cage;
    return { x: x + Math.cos(turn) * right + Math.sin(turn) * front, z: z - Math.sin(turn) * right + Math.cos(turn) * front };
  }

  // --- Wat elke kip zelf invult ---

  /** Wat ze in haar kooi doet. Ze mag er rondlopen, maar blijft met haar hele lijf binnen de tralies. */
  protected inCage(w: HenWorld): void {
    // Net terug: eerst een hapje.
    const eats = this.clock < 2.4 || this.chance('eet', [4, 9], w.dt, 1.6);
    if (eats) return this.eat(w);
    if (!this.walker.face(this.inside.yaw + Math.sin(w.time * 0.31 + this.cage.x) * 0.7, w.dt)) return;
    const guest = this.nearest(w, 4);
    if (guest) this.gaze(guest.x, guest.y + 0.3, guest.z);
    else this.rig.pose.look = Math.sin(w.time * 0.9 + this.cage.x * 3) * 0.6;
  }

  /** Wat ze bij Start doet, elk beeld opnieuw. Zorg dat ze na een schrik vanzelf weer op haar plek komt. */
  protected atStart(w: HenWorld): void {
    if (!this.settled(w)) return;
    const guest = this.nearest(w, 3);
    if (guest) this.gaze(guest.x, guest.y + 0.3, guest.z);
  }

  /** Gaat langs `path`, op `pace` meter per seconde. Geeft true terug zodra ze er is. */
  protected travel(w: HenWorld, path: Spot[], pace: number): boolean {
    return this.walker.go(path, w.dt, pace);
  }

  /** Zoveel meter per seconde gaat ze naar Start, terug naar haar voer, en vooruit als het spel begint. */
  protected readonly pace = { out: 1.35, home: 1.75, ahead: 2.3 };

  /** Iemand heeft zich klaar gemeld: ze wappert en kakelt naar de rest. `left` loopt van 1 naar 0. */
  protected cheer(w: HenWorld, left: number): void {
    const { pose } = this.rig;
    pose.open = 0.9;
    pose.flapL = pose.flapR = 0.35 + Math.sin(left * CHEER * 30) * 0.65;
    pose.lift = 0.012;
    pose.nod = -0.25 + Math.sin(left * CHEER * 17) * 0.12;
    if (!w.calm && !this.airborne && left > 0.35) this.jump(0.9);
  }

  /** Nog zoveel hele seconden: één tok per seconde. */
  protected tellDown(w: HenWorld, _count: number): void {
    const { rig } = this;
    rig.kick('nod', 9);
    rig.kick('squash', 5);
    this.say(w, 'tel');
    if (!w.calm) this.jump(0.8);
  }

  /** Ze schrikt van een pik. Wat ze doet terwijl ze wegspringt. */
  protected scared(_w: HenWorld, left: number): void {
    const { pose } = this.rig;
    pose.puff = left;
    pose.nod = -0.35;
    pose.open = 0.8 * left;
    pose.flapL = pose.flapR = Math.sin(left * FRIGHT * 44) * 0.7;
  }

  /** Voor iets dat elk beeld moet, wat ze ook aan het doen is: een glas laten slingeren, een wiel laten draaien. */
  protected always(_w: HenWorld): void {}

  // --- Hulp voor de kippen ---

  /** Rustig teruglopen naar haar plek bij Start. True als ze er staat, met haar snavel de goede kant op. */
  protected settled(w: HenWorld): boolean {
    if (gapTo(this.walker, this.spot) > 0.1) {
      if (this.path.length === 0) this.path = route(this.walker, this.spot, w.map);
      this.travel(w, this.path, 0.7);
      return false;
    }
    this.path = [];
    return this.walker.face(this.spot.yaw, w.dt);
  }

  /** Pikt voer uit haar bakje. */
  protected eat(w: HenWorld): void {
    const { rig, walker } = this;
    const at = headingTo(walker, this.dish);
    if (!walker.face(at, w.dt)) return;
    // Een paar keer pikken en dan even opkijken.
    const beat = this.clock * 1.9;
    const down = beat % 4 < 3 ? Math.max(0, Math.sin((beat % 1) * Math.PI)) ** 0.7 : 0;
    const near = gapTo(walker, this.dish) - BEAK * rig.size;
    Object.assign(rig.pose, { nod: down * 1.05, bow: down * 0.75, lift: -down * 0.03, ahead: down * clamp(near, -0.03, 0.05) });
    if (down > 0.9 && this.once('pik', 0.3)) this.say(w, 'pik', 0.6);
  }

  /** Kijkt naar een plek, zo ver haar nek dat toelaat. Geeft terug hoeveel ze nog zou moeten draaien. */
  protected gaze(x: number, y: number, z: number): number {
    const { rig, walker } = this;
    const turn = wrapAngle(headingTo(walker, { x, z }) - walker.yaw);
    rig.pose.look = clamp(turn, -1.25, 1.25);
    rig.pose.nod = clamp(Math.atan2(this.y + 0.42 * rig.size - y, Math.max(0.15, gapTo(walker, { x, z }))), -0.6, 0.7);
    return wrapAngle(turn - rig.pose.look);
  }

  /** De speler die het dichtst bij haar staat, binnen `reach` meter. */
  protected nearest(w: HenWorld, reach = Infinity): HenGuest | null {
    let best: HenGuest | null = null;
    for (const guest of w.guests) if (gapTo(guest, this.walker) < Math.min(reach, best ? gapTo(best, this.walker) : Infinity)) best = guest;
    return best;
  }

  /** Springt op, met deze snelheid omhoog. 1 is een hupje van 5 centimeter, 2 van 21. */
  protected jump(speed: number): void {
    if (this.airborne) return;
    this.airborne = true;
    this.vy = speed;
    this.rig.kick('lift', 0.3);
  }

  protected say(w: HenWorld, sound: HenSound, strength = 1): void {
    w.play(sound, { x: this.walker.x, y: this.y + 0.35 * this.rig.size, z: this.walker.z }, strength);
  }

  /** True als dit de laatste `seconds` seconden nog niet gebeurde. */
  protected once(name: string, seconds: number): boolean {
    if ((this.timers.get(name) ?? 0) > 0) return false;
    this.timers.set(name, seconds);
    return true;
  }

  /** Af en toe iets doen: na een willekeurige pauze is dit `lasts` seconden lang true. */
  protected chance(name: string, [least, most]: readonly [number, number], _dt: number, lasts: number): boolean {
    const left = this.timers.get(name);
    if (left === undefined || left <= -lasts) this.timers.set(name, least + this.random() * (most - least));
    return (this.timers.get(name) ?? 1) <= 0;
  }

  // --- De loop der dingen ---

  /** Staat er meteen, zonder te lopen: voor wie net binnenkomt. */
  settle(w: HenWorld, chosen: boolean): void {
    this.where = chosen ? 'start' : 'kooi';
    this.clock = chosen ? 0 : 10 + this.random() * 5;
    this.walker.put(chosen ? this.spot : this.inside);
    Object.assign(this, { path: [], vy: 0, airborne: false, cheering: 0, fright: 0, seenReady: w.ready, seenCount: w.count });
    this.y = this.floorAt(w, this.walker);
    this.door.wants = chosen;
    this.rig.rest();
    this.place({ ...w, dt: 0 });
    this.rig.snap();
    this.rig.show(0);
  }

  /** Schrikt van wie daar staat. */
  startle(w: HenWorld, from: Spot): void {
    if (this.fright > 0.3 || this.where === 'kooi') return;
    this.fright = FRIGHT;
    this.say(w, 'schrik');
    this.jump(1.7);
    if (this.where !== 'start') return;
    // De kant op van haar vandaan, en anders een kwartslag verder.
    const away = headingTo(from, this.walker);
    const goal = [0, 0.8, -0.8, 1.6, -1.6].map((turn) => ({ x: this.walker.x - Math.sin(away + turn) * 0.55, z: this.walker.z - Math.cos(away + turn) * 0.55 })).find((spot) => isFree(spot, w.map));
    this.path = goal ? [goal] : [];
  }

  /** Rent langs deze punten weg, omdat het spel begint. */
  dash(path: readonly Spot[]): void {
    this.become('weg');
    this.path = path.map((spot) => ({ ...spot }));
  }

  protected become(where: Where): void {
    this.where = where;
    this.clock = 0;
  }

  /** Is ze tussen haar kooi en de plek ervoor? Daar botst ze niet tegen haar eigen tralies. */
  protected get inLane(): boolean {
    const { x, z, turn } = this.cage;
    const [dx, dz] = [this.walker.x - x, this.walker.z - z];
    const [right, front] = [dx * Math.cos(turn) - dz * Math.sin(turn), dx * Math.sin(turn) + dz * Math.cos(turn)];
    return Math.abs(right) < CAGE.width / 2 && front > -CAGE.depth / 2 && front < OUTSIDE - 0.04;
  }

  protected floorAt(w: HenWorld, { x, z }: Spot): number {
    const { cage } = this;
    const [dx, dz] = [x - cage.x, z - cage.z];
    const [right, front] = [dx * Math.cos(cage.turn) - dz * Math.sin(cage.turn), dx * Math.sin(cage.turn) + dz * Math.cos(cage.turn)];
    const isIn = Math.abs(right) < CAGE.width / 2 && Math.abs(front) < CAGE.depth / 2;
    return isIn ? w.map.terrain(cage.x, cage.z) + CAGE.tray : w.floor(x, z);
  }

  update(w: HenWorld, chosen: boolean): void {
    const { rig, walker, door } = this;
    this.clock += w.dt;
    for (const [name, left] of this.timers) this.timers.set(name, left - w.dt);
    this.react(w);
    rig.rest();
    if (this.where === 'weg') {
      if (this.path.length > 0) this.travel(w, this.path, this.pace.ahead);
      else walker.stop(w.dt);
    } else if (chosen && (this.where === 'kooi' || this.where === 'terug')) {
      door.wants = true;
      if (this.where === 'terug' && !this.inLane) this.path = route(walker, this.spot, w.map);
      else if (door.open > 0.7) this.path = [{ ...this.outside }, ...route(this.outside, this.spot, w.map)];
      else {
        // Ze ziet het deurtje opengaan en staat al te trappelen.
        walker.face(this.inside.yaw, w.dt);
        rig.pose.lift = 0.012;
      }
      if (this.path.length > 0 && (door.open > 0.7 || !this.inLane)) this.become('heen');
    } else if (!chosen && (this.where === 'start' || this.where === 'heen')) {
      this.path = this.inLane ? [{ ...this.inside }] : [...route(walker, this.outside, w.map), { ...this.outside }, { ...this.inside }];
      door.wants = true;
      this.become('terug');
    }
    if (this.where === 'heen' && this.travel(w, this.path, this.pace.out)) this.become('start');
    else if (this.where === 'terug' && this.travel(w, this.path, this.pace.home)) {
      this.become('kooi');
      this.say(w, 'tok', 0.7);
    } else if (this.where === 'start') {
      if (this.fright > 0 && this.path.length > 0) this.travel(w, this.path, 1.9);
      else this.atStart(w);
    } else if (this.where === 'kooi' && !chosen) {
      door.wants = false;
      this.inCage(w);
    }
    this.cheering = Math.max(0, this.cheering - w.dt);
    if (this.cheering > 0) this.cheer(w, this.cheering / CHEER);
    if (this.fright > 0) {
      this.fright = Math.max(0, this.fright - w.dt);
      this.scared(w, this.fright / FRIGHT);
      if (this.fright === 0) this.path = this.where === 'start' ? [] : this.path;
    }
    this.place(w);
    this.always(w);
    rig.show(w.dt);
    if (this.where !== 'kooi') rig.gait.landed.forEach((down) => down && this.say(w, 'stap', clamp(walker.speed / 2)));
  }

  /** Ziet dat er iemand klaar is, of dat er een seconde voorbij is. */
  private react(w: HenWorld): void {
    if (this.where === 'start' || this.where === 'heen') {
      if (w.ready > this.seenReady) {
        this.cheering = CHEER;
        this.say(w, 'kakel');
      }
      if (w.count !== null && w.count > 0 && w.count !== this.seenCount) this.tellDown(w, w.count);
    }
    this.seenReady = w.ready;
    this.seenCount = w.count;
  }

  /** Zet haar op de grond of in de lucht, en springt vanzelf over een randje. */
  protected place(w: HenWorld): void {
    const { rig, walker } = this;
    // Voor de zekerheid: buiten haar kooi loopt ze nergens doorheen.
    if (!this.inLane && this.where !== 'kooi') Object.assign(walker, resolveCollisions(walker.x, walker.z, HEN_RADIUS * rig.size * 0.9, w.map, this.y));
    const floor = this.floorAt(w, walker);
    if (!this.airborne) {
      const next = this.floorAt(w, { x: walker.x - Math.sin(walker.yaw) * PROBE, z: walker.z - Math.cos(walker.yaw) * PROBE });
      if (walker.speed > 0.15 && Math.abs(next - floor) > LEDGE) {
        const leaves = this.where === 'heen' && this.inLane;
        this.jump(Math.sqrt(2 * GRAVITY * (Math.max(0, next - floor) + (leaves && !w.calm ? LEAP : HOP))));
        this.say(w, 'fladder', leaves ? 1 : 0.4);
      }
    }
    if (this.airborne) {
      this.vy -= GRAVITY * w.dt;
      this.y += this.vy * w.dt;
      if (this.y > floor + 0.04) {
        rig.pose.open = Math.max(rig.pose.open, 0.85);
        rig.pose.flapL = rig.pose.flapR = Math.sin(w.time * 46) * 0.7 + 0.15;
        rig.pose.bow -= clamp(this.vy * 0.12, -0.25, 0.25);
      }
      if (this.y <= floor && this.vy <= 0) {
        this.land(w, -this.vy);
        [this.y, this.vy, this.airborne] = [floor, 0, false];
      }
    } else this.y = floor;
    Object.assign(rig, { x: walker.x, z: walker.z, yaw: walker.yaw, floor, air: Math.max(0, this.y - floor) });
  }

  /** Ze komt neer met deze snelheid, en zakt door haar poten. */
  protected land(w: HenWorld, speed: number): void {
    this.rig.kick('squash', speed * 5);
    this.rig.kick('lift', -speed * 0.45);
    this.rig.kick('nod', speed * 2.5);
    if (speed > 1) this.say(w, 'plof', clamp(speed / 3));
  }
}
