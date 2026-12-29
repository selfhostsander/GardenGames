import * as THREE from 'three';
import { CAGE, beforeCage, layout, type CageSpot } from '../../maps/layout';
import type { HenSound } from '../../audio/henSounds';
import { CHOICES, type GameChoice } from '../../sim/modes';
import { GRAVITY, resolveCollisions, wrapAngle } from '../../sim/pigeon';
import type { HenPlumage } from '../animals/chicken';
import { clamp } from '../animals/flesh';
import { seededRandom } from '../textures';
import { HEN_LEGS, Walker, gapTo, headingTo, type Legs, type Spot } from '../../sim/walker';
import { HenRig } from './rig';
import { HEN_RADIUS, OUTSIDE, isClear, route } from './route';
import type { Stretch } from './runAhead';
import type { Heed } from './uproar';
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
/** Zo hard loopt ze hooguit op haar deurtje af, anders neemt ze de bocht te ruim en komt ze scheef binnen. */
const CAREFUL = 1.4;
/** Zo lang duurt juichen en schrikken. */
const CHEER = 1.5;
const FRIGHT = 0.9;

/** Hoe ze naar huis gaat: gewoon, afdruipend omdat haar spel niet meer meedoet, of hollend. En hoeveel harder of zachter dat is. */
const HOMEWARD = { gewoon: 1, sluipt: 0.6, holt: 1.3 } as const;

/** In de drukte van een toernooi: na zoveel seconden vaststaan springt ze gewoon over iedereen heen, en zolang blijft ze dat doen. */
const VAULT = { stuck: 0.9, lasts: 1.3, near: 0.46, speed: 2.8 } as const;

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
  /** Hier hoort ze als ze los is: naast Start, en bij een toernooi ergens op het gras. Verander hem met `seat`. */
  spot: Spot & { yaw: number } = layout.henSpot;
  /** Ze rent rond bij een toernooi. Kakelen en aftellen laat ze dan over aan de kip naast Start. Zie `Party`. */
  isExtra = false;
  /** Zo hard gaat ze naar haar plek, als dat niet haar gewone tempo is, en hoe hard wie er vlak voor haar rent. */
  private stride: number | null = null;
  private tailing = Infinity;
  private homeward: keyof typeof HOMEWARD = 'gewoon';
  /** De opstopping voor de kooien: hier staat ze te dringen, tot `Party` haar met `letIn` doorlaat. */
  private crush: Spot | null = null;
  /** Waar ze voor het laatst echt opschoot en hoelang dat geleden is, en hoelang ze nog over iedereen heen springt. */
  private stall = { x: 0, z: 0, lasts: 0 };
  private leaps = 0;
  protected path: Spot[] = [];
  /** Hoogte in de wereld en hoe snel ze stijgt. */
  protected y = 0;
  protected vy = 0;
  protected airborne = false;
  /** Zo hard valt ze. Alleen anders zolang ze ergens overheen fladdert. */
  private pull: number = GRAVITY;
  private isCrossing = false;
  /** Rent ze in de tuin van een ronde? Op de plek van haar kooi ligt daar iets anders. */
  private isAbroad = false;
  protected cheering = 0;
  protected fright = 0;
  /** Er is iets bij de tralies. Dan laat ze liggen waar ze mee bezig was, en kijkt ze. Zie `Uproar`. */
  heeds: Heed | null = null;
  /** Zo hard rent ze weg als het spel begint, en de kant op waar ze toen heen keek. */
  private hurry = 0;
  protected outward = 0;
  /** Een punt opzij van een andere kip, om er met een boogje omheen te lopen. */
  private dodge: Spot | null = null;
  /** De kant waar ze langs gaat: 1 is rechts. Dat blijft zo tot ze elkaar zoveel seconden niet meer in de weg lopen. */
  private passing = 1;
  private meets = 0;
  /** Zoveel seconden houdt ze nog in voor een andere kip, en zo lang heeft ze daar nog geduld voor. */
  private holds = 0;
  private calmness = 0;
  /** Zoveel seconden wachtte ze al bij haar open deurtje. */
  private lingers = 0;
  /** Zoveel ruimte neemt ze in, van haar midden naar opzij. De auto is breder, en die zoekt zelf zijn weg. */
  readonly girth: number;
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
    this.girth = id === 'race' ? 0.25 : HEN_RADIUS * size;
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

  /**
   * Zoveel meter per seconde gaat ze naar Start, terug naar haar voer, en vooruit als het spel begint. Van de verste kooi is het
   * ruim zes meter: ze is er ruim binnen de vijf tellen van het aftellen.
   */
  protected readonly pace = { out: 1.75, home: 2.1, ahead: 2.3 };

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

  /** Het spel begint zo: ze staat vooraan bij de schuurdeur en kan niet wachten. */
  protected atDoor(w: HenWorld): void {
    const { rig, walker } = this;
    // Steeds even omkijken of de rest al komt, en dan weer met haar snavel naar de deur.
    const beat = this.clock % 1.9;
    walker.face(this.outward + (beat > 1.15 ? 1.1 : 0), w.dt);
    rig.pose.look = beat > 1.15 ? 1 : Math.sin(this.clock * 7) * 0.2;
    if (beat < 1.15 && !w.calm && this.once('trappel', 0.42)) this.jump(0.95);
    if (this.once('kom', 1.5)) this.say(w, 'tok', 0.8);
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

  // --- Kabaal bij de tralies ---

  /** Iemand ratelt langs haar kooi: ze veert op en zet haar veren uit, elk op haar eigen manier (`scared`). */
  rattled(w: HenWorld, strength: number): void {
    if (this.where !== 'kooi' || this.door.wants) return;
    if (w.calm) return this.rig.kick('nod', -3);
    this.fright = FRIGHT * (0.5 + 0.4 * strength);
    this.jump(0.7 + 0.35 * strength);
  }

  /** Ze kijkt naar wat er langs haar kooi gebeurt, en draait een stukje mee. */
  protected heed(w: HenWorld, { at, puff, still }: Heed): void {
    const { rig, walker, inside } = this;
    if (still) this.fright = 0;
    walker.face(inside.yaw + clamp(wrapAngle(headingTo(walker, at) - inside.yaw), -0.5, 0.5), w.dt);
    this.gaze(at.x, at.y, at.z);
    rig.pose.puff = puff;
  }

  // --- De loop der dingen ---

  /** Staat er meteen, zonder te lopen: voor wie net binnenkomt. */
  settle(w: HenWorld, chosen: boolean): void {
    this.where = chosen ? 'start' : 'kooi';
    this.clock = chosen ? 0 : 10 + this.random() * 5;
    this.walker.put(chosen ? this.spot : this.inside);
    Object.assign(this, { path: [], vy: 0, pull: GRAVITY, isCrossing: false, isAbroad: false, airborne: false, cheering: 0, fright: 0, dodge: null, leaps: 0, stride: null, crush: null, homeward: 'gewoon', holds: 0, meets: 0, calmness: 2.5, seenReady: w.ready, seenCount: w.count });
    this.y = this.floorAt(w, this.walker);
    this.door.wants = chosen;
    this.door.snap?.();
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
    const goal = [0, 0.8, -0.8, 1.6, -1.6].map((turn) => ({ x: this.walker.x - Math.sin(away + turn) * 0.55, z: this.walker.z - Math.cos(away + turn) * 0.55 })).find((spot) => isClear(this.walker, spot, w.map));
    this.path = goal ? [goal] : [];
  }

  /** Hier hoort ze vanaf nu. Ze loopt er pas heen als ze toch al onderweg gaat, of met `sendTo`. */
  seat(spot: Spot & { yaw: number }): void {
    this.spot = spot;
  }

  /** Stuurt haar over het gras naar een andere plek, en eventueel eerst langs deze punten. */
  sendTo(w: HenWorld, spot: Spot & { yaw: number }, by: readonly Spot[] = [], stride: number | null = null): void {
    this.seat(spot);
    if (this.where !== 'start' && this.where !== 'heen') return;
    const isIn = this.inLane;
    const stops = [isIn ? this.outside : this.walker, ...by, spot];
    this.become('heen');
    this.path = [...(isIn ? [{ ...this.outside }] : []), ...stops.slice(1).flatMap((to, i) => route(stops[i]!, to, w.map))];
    this.stride = stride;
  }

  /** Naar huis. Met `crush` wil iedereen tegelijk naar binnen: dan staat ze eerst op die plek te dringen, tot `letIn`. */
  leave(w: HenWorld, how: keyof typeof HOMEWARD = 'gewoon', crush: Spot | null = null): void {
    const { inLane } = this;
    this.path = inLane ? [{ ...this.inside }] : this.wayHome(w);
    this.door.wants = true;
    this.become('terug');
    this.homeward = how;
    if (!crush || inLane) return;
    this.crush = crush;
    this.path = [];
  }

  /** Staat ze te dringen? Dan kan ze er nu door. */
  letIn(w: HenWorld): void {
    if (!this.crush) return;
    this.crush = null;
    this.path = this.wayHome(w);
  }

  /** Is ze op tijd bij de opstopping, of doet ze er niet aan mee? */
  get isPushing(): boolean {
    return !this.crush || gapTo(this.walker, this.crush) < 0.2;
  }

  private wayHome(w: HenWorld): Spot[] {
    return [...route(this.walker, this.outside, w.map), { ...this.outside }, { ...this.inside }];
  }

  /** Rent langs deze punten weg, omdat het spel begint. */
  dash(path: readonly Stretch[], pace = this.pace.ahead): void {
    this.become('weg');
    this.path = path.map((spot) => ({ ...spot }));
    this.hurry = pace;
  }

  /** Het spel begint toch niet: terug naar haar plek bij Start. */
  comeBack(w: HenWorld): void {
    this.become('heen');
    this.path = route(this.walker, this.spot, w.map);
  }

  /**
   * Staat ineens in de tuin van een ronde, met haar snavel naar het eerste punt van `path`, en rent weg. Wie haar plek ergens
   * anders bijhoudt dan in `walker`, neemt die over in `putAt`.
   */
  appear(w: HenWorld, at: Spot, path: readonly Stretch[], pace?: number): void {
    this.settle(w, false);
    this.isAbroad = true;
    this.outward = headingTo(at, path[0]!);
    this.dash(path, pace);
    this.putAt(w, { x: at.x, z: at.z, yaw: this.outward });
    this.y = this.floorAt(w, at);
    this.rig.rest();
    this.place({ ...w, dt: 0 });
    this.rig.snap();
    this.rig.show(0);
  }

  protected putAt(_w: HenWorld, at: Spot & { yaw: number }): void {
    this.walker.put(at);
  }

  /** Loopt ze los rond, buiten haar kooi en het stukje ervoor? */
  get isLoose(): boolean {
    return this.where !== 'kooi' && !this.inLane;
  }

  /** Is ze aan het eind van de weg waar ze langs moest rennen? */
  get isAway(): boolean {
    return this.where === 'weg' && this.path.length === 0 && !this.airborne;
  }

  /** Zoveel meter per seconde gaat ze opzij en naar voren door de tuin. */
  get motion(): Spot {
    const { yaw, speed } = this.walker;
    return { x: -Math.sin(yaw) * speed, z: -Math.cos(yaw) * speed };
  }

  /**
   * Er loopt nog een kip los. Wie naar huis gaat heeft voorrang, en om wie stilstaat loop je altijd heen. Komen ze elkaar te na,
   * dan gaat ze er met een boogje omheen: rechts, tenzij de ander daar al loopt. Kan dat niet zonder scherpe draai, dan wacht ze.
   */
  meet(w: HenWorld, other: GameHen): void {
    const { walker: me, path } = this;
    if (this.dodge && path[0] !== this.dodge) this.dodge = null;
    const goal = path[this.dodge ? 1 : 0];
    if (this.leaps > 0) return this.leapOver(w, other);
    // In de opstopping staan ze juist tegen elkaar aan.
    if (this.crush && gapTo(me, this.crush) < 0.7) return;
    if (this.id === 'race' || !goal || (this.where !== 'heen' && this.where !== 'terug' && !(this.isExtra && this.where === 'start'))) return;
    // Alles telt vanaf de kant waar ze heen wil en niet vanaf haar neus, anders draait ze achter haar eigen omweg aan.
    const far = gapTo(me, goal);
    if (far < 0.05) return;
    // Zit er bij een toernooi iemand op een punt van haar rondje, dan slaat ze dat punt over.
    const next = path[this.dodge ? 2 : 1];
    if (this.isExtra && next && !this.inLane && other.walker.speed < 0.3 && gapTo(goal, other.walker) < this.girth + other.girth + 0.15 && isClear(me, next, w.map)) return void path.splice(this.dodge ? 1 : 0, 1);
    const [fx, fz] = [(goal.x - me.x) / far, (goal.z - me.z) / far];
    if (this.dodge && (this.dodge.x - me.x) * fx + (this.dodge.z - me.z) * fz < 0.05) {
      path.shift();
      this.dodge = null;
    }
    this.meets -= w.dt;
    const { walker: you } = other;
    // De auto kan niet zomaar opzij: die gaat altijd voor.
    // En bij een toernooi heeft de gouden kip altijd voorrang.
    if (this.id === 'tournament' && other.isExtra && other.id !== 'race' && you.speed > 0.1) return;
    const goesFirst = other.id === 'race' || (this.isExtra && other.id === 'tournament') ? false : this.where === other.where ? CHOICES.indexOf(this.id) < CHOICES.indexOf(other.id) : this.where === 'terug';
    const { x: ux, z: uz } = other.motion;
    // Zit ze een ander op de hielen, dan blijft ze daar: vlak achter haar staart, en er nooit doorheen.
    if (this.isExtra && you.speed > 0.4 && gapTo(me, you) < 0.75 && ux * fx + uz * fz > 0.5 * you.speed) {
      if ((you.x - me.x) * fx + (you.z - me.z) * fz > 0.12) this.tailing = Math.min(this.tailing, you.speed * (gapTo(me, you) < 0.5 ? 0.8 : 1));
      return;
    }
    if (goesFirst && you.speed > 0.1) return;
    const pace = Math.max(0.7, me.speed);
    const [dx, dz] = [you.x - me.x, you.z - me.z];
    const [vx, vz] = [ux - fx * pace, uz - fz * pace];
    // Een auto draait en steekt achteruit in: daar blijft ze wat verder vandaan.
    const room = this.girth + other.girth + (other.id === 'race' ? 0.24 : 0.08);
    // De ander even voor laten gaan. Staat die stil, dan helpt wachten niet.
    const wait = () => {
      if (you.speed > 0.1 && this.calmness > 0) this.holds = 0.25;
    };
    const closing = -(dx * vx + dz * vz);
    if (closing <= 0) return;
    const soon = Math.min(1.3, closing / (vx * vx + vz * vz));
    const [nearX, nearZ] = [dx + vx * soon, dz + vz * soon];
    // Voorbij haar volgende punt loopt ze een andere kant op. Op de drempel kijkt ze wel verder: daarna kan ze niet meer terug.
    if (Math.hypot(nearX, nearZ) > room || (!this.inLane && pace * soon > far + room)) return;
    const [rx, rz] = [-fz, fx];
    // Op de drempel van haar kooi kan ze nergens heen, en vlak bij elkaar is een boogje te laat.
    if (this.inLane || (Math.hypot(dx, dz) < room * 1.15 && you.speed > 0.1)) return wait();
    // Eén keer kiezen welke kant, en daar dan bij blijven.
    if (this.meets <= 0) this.passing = nearX * rx + nearZ * rz > 0.05 ? -1 : 1;
    this.meets = 0.6;
    const at = { x: you.x + ux * soon, z: you.z + uz * soon };
    for (const side of this.dodge ? [this.passing] : [this.passing, -this.passing]) {
      const spot = { x: at.x + rx * side * room * 1.15, z: at.z + rz * side * room * 1.15 };
      const [sx, sz] = [spot.x - me.x, spot.z - me.z];
      // Bijna opzij of terug: dan is wachten rustiger.
      if (sx * fx + sz * fz < 0.35 * Math.hypot(sx, sz)) continue;
      if (!isClear(me, spot, w.map) || (!isClear(spot, goal, w.map) && isClear(me, goal, w.map))) continue;
      if (this.dodge) path.shift();
      path.unshift((this.dodge = spot));
      this.passing = side;
      return;
    }
    wait();
  }

  /** Zit ze in de drukte klem, dan wacht ze niet langer: fladderend over de anderen heen. Zo loopt er nooit iets vast. */
  private unstick(w: HenWorld): void {
    const { walker, stall } = this;
    this.leaps = Math.max(0, this.leaps - w.dt);
    const isMoving = (this.where === 'heen' || this.where === 'terug') && !this.inLane && !this.crush && w.others.length > 1;
    if (!isMoving || gapTo(walker, stall) > 0.3) Object.assign(stall, { x: walker.x, z: walker.z, lasts: 0 });
    stall.lasts += w.dt;
    if (stall.lasts < VAULT.stuck || this.airborne) return;
    [this.leaps, this.holds, stall.lasts] = [VAULT.lasts, 0, 0];
    if (this.dodge && this.path[0] === this.dodge) this.path.shift();
    this.dodge = null;
  }

  private leapOver(w: HenWorld, { walker: you }: GameHen): void {
    const { walker: me } = this;
    const isAhead = Math.abs(wrapAngle(headingTo(me, you) - me.yaw)) < 1.2;
    if (isAhead && !this.airborne && gapTo(me, you) < VAULT.near && me.speed > 0.4) {
      this.jump(VAULT.speed);
      this.say(w, 'kakel', 0.8);
    }
  }

  protected become(where: Where): void {
    this.lingers = 0;
    this.where = where;
    this.clock = 0;
    this.stride = this.crush = null;
    this.homeward = 'gewoon';
  }

  /** Is ze tussen haar kooi en de plek ervoor? Daar botst ze niet tegen haar eigen tralies. */
  protected get inLane(): boolean {
    if (this.isAbroad) return false;
    const { x, z, turn } = this.cage;
    const [dx, dz] = [this.walker.x - x, this.walker.z - z];
    const [right, front] = [dx * Math.cos(turn) - dz * Math.sin(turn), dx * Math.sin(turn) + dz * Math.cos(turn)];
    return Math.abs(right) < CAGE.width / 2 && front > -CAGE.depth / 2 && front < OUTSIDE - 0.04;
  }

  protected floorAt(w: HenWorld, { x, z }: Spot): number {
    const { cage } = this;
    const [dx, dz] = [x - cage.x, z - cage.z];
    const [right, front] = [dx * Math.cos(cage.turn) - dz * Math.sin(cage.turn), dx * Math.sin(cage.turn) + dz * Math.cos(cage.turn)];
    const isIn = !this.isAbroad && Math.abs(right) < CAGE.width / 2 && Math.abs(front) < CAGE.depth / 2;
    return isIn ? w.map.terrain(cage.x, cage.z) + CAGE.tray : w.floor(x, z);
  }

  update(w: HenWorld, chosen: boolean): void {
    const { rig, walker, door } = this;
    this.clock += w.dt;
    for (const [name, left] of this.timers) this.timers.set(name, left - w.dt);
    this.react(w);
    rig.rest();
    if (this.where === 'weg') {
      if (this.path.length === 0) this.atDoor(w);
      else {
        this.travel(w, this.path, this.hurry);
        const next: Stretch | undefined = this.path[0];
        if (next?.over && !this.isCrossing) this.flyOver(w, next, next.over);
      }
    } else if (chosen && (this.where === 'kooi' || this.where === 'terug')) {
      // Viel het deurtje net dicht, dan zegt `open` pas bij het volgende beeld of ze eronderdoor kan.
      // En loopt er net iemand langs haar drempel, dan laat ze die even voor: midden in haar sprong kan ze niet meer stoppen.
      // Bij een toernooi gaan er veel deurtjes tegelijk open, en dan wacht ze alleen op wie echt voor haar neus staat.
      const isBusy = this.lingers < 1.5 && w.others.some((other) => gapTo(other, this.outside) < (this.isExtra ? 0.5 : 1));
      this.lingers = door.wants && door.open > 0.7 && isBusy ? this.lingers + w.dt : this.lingers;
      const isOpen = door.wants && door.open > 0.7 && !isBusy;
      door.wants = true;
      if (this.where === 'terug' && !this.inLane) this.path = route(walker, this.spot, w.map);
      else if (isOpen) this.path = [{ ...this.outside }, ...route(this.outside, this.spot, w.map)];
      else {
        // Ze ziet het deurtje opengaan en staat al te trappelen.
        walker.face(this.inside.yaw, w.dt);
        rig.pose.lift = 0.012;
      }
      if (this.path.length > 0 && (isOpen || !this.inLane)) this.become('heen');
    } else if (!chosen && (this.where === 'start' || this.where === 'heen')) this.leave(w);
    this.holds = Math.max(0, this.holds - w.dt);
    this.unstick(w);
    const { tailing } = this;
    this.tailing = Infinity;
    this.calmness = this.holds > 0 ? this.calmness - w.dt : Math.min(2.5, this.calmness + w.dt * 0.5);
    const home = this.pace.home * HOMEWARD[this.homeward];
    if (this.isExtra && this.heeds?.still && this.fright <= 0 && (this.where === 'heen' || this.where === 'start')) this.hush(w, this.heeds.at);
    else if (this.holds > 0 && !this.airborne && (this.where === 'heen' || this.where === 'terug')) walker.stop(w.dt);
    else if (this.where === 'heen' && this.travel(w, this.path, Math.min(tailing, this.stride ?? this.pace.out))) this.become('start');
    else if (this.crush) this.squeeze(w, this.crush, home);
    else if (this.where === 'terug' && this.travel(w, this.path, gapTo(walker, this.outside) < 0.45 ? Math.min(CAREFUL, home) : home)) {
      this.become('kooi');
      this.say(w, 'tok', 0.7);
    } else if (this.where === 'start') {
      if (this.fright > 0 && this.path.length > 0) this.travel(w, this.path, 1.9);
      else this.atStart(w);
    } else if (this.where === 'kooi' && !chosen) {
      door.wants = false;
      if (this.heeds) this.heed(w, this.heeds);
      else this.inCage(w);
    }
    if (this.where === 'terug' && !this.inLane) this.sulkOrPanic(w);
    if (this.leaps > 0 && this.airborne) Object.assign(rig.pose, { open: 1, flapL: Math.sin(w.time * 40) * 0.8, flapR: Math.sin(w.time * 40) * 0.8 });
    this.cheering = Math.max(0, this.cheering - w.dt);
    if (this.cheering > 0) this.cheer(w, this.cheering / CHEER);
    if (this.fright > 0) {
      this.fright = Math.max(0, this.fright - w.dt);
      this.scared(w, this.fright / FRIGHT);
      // Tussen de tralies kan ze haar vleugels niet uitslaan.
      if (this.where === 'kooi') rig.pose.open = Math.min(rig.pose.open, 0.4);
      if (this.fright === 0) this.path = this.where === 'start' ? [] : this.path;
    }
    this.place(w);
    this.always(w);
    rig.show(w.dt);
    if (this.where !== 'kooi') rig.gait.landed.forEach((down) => down && this.say(w, 'stap', clamp(walker.speed / 2)));
  }

  /** In die ene stilte na het kabaal staat ook wie rondrent ineens stil. Zie `Uproar`. */
  protected hush(w: HenWorld, at: { x: number; y: number; z: number }): void {
    this.walker.stop(w.dt);
    this.gaze(at.x, at.y, at.z);
  }

  /** Iedereen wil tegelijk naar binnen. Ze springt, duwt en fladdert. */
  private squeeze(w: HenWorld, crush: Spot, pace: number): void {
    const { rig, walker } = this;
    if (gapTo(walker, crush) > 0.12) {
      if (this.path.length === 0) this.path = route(walker, crush, w.map);
      this.travel(w, this.path, pace);
    } else {
      this.path = [];
      const push = Math.sin(w.time * 17 + this.cage.x * 5);
      walker.face(this.cage.turn + push * 0.5, w.dt);
      Object.assign(rig.pose, { lean: push * 0.2, aside: push * 0.03, ahead: 0.03 });
      if (this.once('dring', 0.35 + this.random() * 0.3)) this.jump(1.2 + this.random() * 0.6);
      if (this.once('gedrang', 0.8)) this.say(w, 'kakel', 0.7);
    }
  }

  /** Haar houding op weg naar huis: met hangende kop, of flapperend van de haast. */
  private sulkOrPanic(w: HenWorld): void {
    const { pose } = this.rig;
    if (this.homeward === 'sluipt') {
      pose.nod += 0.45;
      pose.tail -= 0.35;
      pose.lift -= 0.012;
    } else if (this.homeward === 'holt') Object.assign(pose, { open: 0.85, flapL: 0.2 + Math.sin(w.time * 31) * 0.55, flapR: 0.2 + Math.sin(w.time * 31) * 0.55, nod: pose.nod - 0.15 });
  }

  /** Juicht even, zoals wanneer er iemand klaar is. Wie net schrikt of loopt, heeft daar geen tijd voor. */
  rejoice(): void {
    if (this.where === 'start' && this.fright === 0) this.cheering = CHEER;
  }

  /** Ziet dat er iemand klaar is, of dat er een seconde voorbij is. */
  private react(w: HenWorld): void {
    const isTick = w.count !== null && w.count > 0 && w.count !== this.seenCount;
    if (this.isExtra) {
      // Zij veert alleen even mee.
      if (isTick && this.where === 'start') {
        this.rig.kick('nod', 8);
        if (!w.calm) this.rig.kick('lift', 0.5);
      }
    } else if (this.where === 'start' || this.where === 'heen') {
      if (w.ready > this.seenReady) {
        this.cheering = CHEER;
        this.say(w, 'kakel');
      }
      if (isTick) this.tellDown(w, w.count!);
    }
    this.seenReady = w.ready;
    this.seenCount = w.count;
  }

  /** Fladdert over een hek of een schutting van zo hoog, en komt neer op `to`. */
  private flyOver(w: HenWorld, to: Spot, height: number): void {
    const { walker } = this;
    // Een boog die halverwege het hoogst is, op de snelheid die ze nu heeft.
    const time = gapTo(walker, to) / Math.max(1.4, walker.speed);
    this.isCrossing = this.airborne = true;
    this.vy = (4 * (height + 0.15)) / time;
    this.pull = (2 * this.vy) / time;
    this.rig.kick('lift', 0.6);
    this.say(w, 'fladder');
  }

  /** Zet haar op de grond of in de lucht, en springt vanzelf over een randje. */
  protected place(w: HenWorld): void {
    const { rig, walker } = this;
    // Voor de zekerheid: buiten haar kooi loopt ze nergens doorheen.
    if (!this.isCrossing && !this.inLane && this.where !== 'kooi') Object.assign(walker, resolveCollisions(walker.x, walker.z, HEN_RADIUS * rig.size * 0.9, w.map, this.y));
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
      this.vy -= this.pull * w.dt;
      this.y += this.vy * w.dt;
      if (this.y > floor + 0.04) {
        rig.pose.open = Math.max(rig.pose.open, 0.85);
        rig.pose.flapL = rig.pose.flapR = Math.sin(w.time * 46) * 0.7 + 0.15;
        rig.pose.bow -= clamp(this.vy * 0.12, -0.25, 0.25);
      }
      if (this.y <= floor && this.vy <= 0) {
        this.land(w, -this.vy);
        [this.y, this.vy, this.pull] = [floor, 0, GRAVITY];
        this.airborne = this.isCrossing = false;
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
