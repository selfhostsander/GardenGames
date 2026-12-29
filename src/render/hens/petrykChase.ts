import type { Vector3 } from 'three';
import { CAGE, beforeCage, layout } from '../../maps/layout';
import { CHOICES } from '../../sim/modes';
import type { GameMap } from '../../maps/types';
import { wrapAngle } from '../../sim/pigeon';
import { clamp, lerp, smooth } from '../animals/flesh';
import { seededRandom } from '../textures';
import { TODDLER } from '../../sim/petrykWalk';
import { Walker, gapTo, headingTo, type Spot } from '../../sim/walker';
import { Baby } from '../baby';
import { OUTSIDE, isClear, isFree, route } from './route';
import type { HenWorld } from './world';

/** Zo ver staat hij van haar af als hij haar voert: dan hangt het blad precies onder haar snavel. */
export const FEEDS = 0.63;
/** Zittend is dat dichterbij: zijn billen zitten dan ver achter zijn laarsjes. */
export const FEEDS_LOW = 0.49;
/** Zo breed is hij, en zo ver achter zijn laarsjes komen zijn billen neer. */
const WIDE = 0.15;
const SEAT = 0.27;
/** Zo lang duurt een roep, en zo lang zit er tussen het begin van twee keer roepen: in het begin, en als hij het al een paar minuten doet. */
const SHOUTS = 4.7;
const EVERY = { fresh: [6.2, 9.8], tired: [11, 16] } as const;
const TIRES = [70, 240] as const;
/** Zo hard roept hij dan nog. */
const HOARSE = 0.5;

/** Zover zit hij naar rechts, gezien van voren: dan kijkt zijn gezicht langs haar heen, en hangt het drinkflesje niet in de weg. */
const BESIDE = 0.13;
/** Achter haar kooi, met zijn laarsjes tegen de tralies. */
const cage = layout.cages.petryk;
const behind = beforeCage(cage, -(CAGE.depth / 2 + 0.125));
export const NEST = { x: behind.x + Math.cos(cage.turn) * BESIDE, z: behind.z - Math.sin(cage.turn) * BESIDE, yaw: wrapAngle(cage.turn + Math.PI) } as const;
/** Een plek gezien vanuit de eerste kooi: naar rechts en naar voren, voor iemand die ervoor staat. */
const byFirst = (right: number, front: number): Spot => {
  const { x, z, turn } = layout.cages[CHOICES[0]!];
  return { x: x + Math.cos(turn) * right + Math.sin(turn) * front, z: z - Math.sin(turn) * right + Math.cos(turn) * front };
};
/** De weg om de rij heen: tussen de plant en de eerste kooi door, vrij van de hangmat, tot in het gras ervoor. */
const WAY: readonly Spot[] = [NEST, byFirst(0.42, -0.72), byFirst(0, -0.68), byFirst(-0.52, -0.52), byFirst(-0.56, 0.1), byFirst(-0.44, 0.62), byFirst(0.05, OUTSIDE)];

/** Van hier naar daar, ook als er de rij kooien tussen zit. */
export function wayTo(from: Spot, to: Spot, map: GameMap): Spot[] {
  if (isClear(from, to, map, WIDE)) return [{ ...to }];
  const nearest = (at: Spot): number => {
    const seen = WAY.map((spot, i) => ({ i, gap: gapTo(spot, at) })).filter(({ i }) => isClear(at, WAY[i]!, map, 0.12));
    return seen.length > 0 ? seen.reduce((a, b) => (a.gap < b.gap ? a : b)).i : WAY.length - 1;
  };
  // Achter de kooien is maar één weg. Ervoor kent `route` de weg.
  const isBehind = (at: Spot) => WAY.slice(0, -1).some((spot) => gapTo(spot, at) < 0.75 && isClear(at, spot, map, 0.12));
  const [start, end] = [isBehind(from), isBehind(to)];
  if (!start && !end) return route(from, to, map);
  const last = WAY.length - 1;
  const [a, b] = [start ? nearest(from) : last, end ? nearest(to) : last];
  const between = a <= b ? WAY.slice(a, b + 1) : WAY.slice(b, a + 1).reverse();
  // Wat hij al voorbij is, slaat hij over. Anders loopt hij bij elke nieuwe route eerst een stukje terug.
  if (start) while (between.length > 1 && isClear(from, between[1]!, map, WIDE)) between.shift();
  const head = start ? [] : route(from, WAY[last]!, map).slice(0, -1);
  const tail = end ? [{ ...to }] : route(WAY[last]!, to, map);
  return [...head, ...between.map((spot) => ({ ...spot })), ...tail];
}

/** Staan en lopen, langzaam gaan zitten, met een plof vallen, zitten, of weer overeind komen. */
type Doing = 'staat' | 'gaat' | 'valt' | 'zit' | 'op';
const LASTS: Record<Doing, number> = { staat: Infinity, gaat: 0.75, valt: 0.42, zit: Infinity, op: 1.75 };

/** Wat het kindje van haar moet weten. */
export interface Lead extends Spot {
  /** Is ze los, dan loopt hij achter haar aan. Zo niet, dan gaat hij naar zijn plekje achter haar kooi. */
  isLoose: boolean;
  /** Ze rent weg omdat het spel begint. */
  flees: boolean;
  /** Ze wil dat hij even gaat zitten. */
  rests: boolean;
  /** Haar snavel, voor het blad. */
  beak: Vector3;
  /** Ze knabbelt nu. */
  bites: boolean;
}

/** Het kindje dat de Petryk-kip achternaloopt, zijn blad onder haar snavel duwt en maar blijft roepen. */
export class Chase {
  readonly baby = new Baby();
  readonly walker = new Walker(TODDLER);
  doing: Doing = 'zit';
  /** Hoelang al. */
  private since = 0;
  private path: Spot[] = [];
  private goal: Spot | null = null;
  private replan = 0;
  private readonly random = seededRandom(1907);
  /** Zoveel seconden tot de volgende roep, en hoe ver hij in deze roep is. Null is stil. */
  private quiet = 2;
  private shout: number | null = null;
  private worn = 0;
  private untilFall = 14;
  private joy = 0;
  private hop = 0;
  private waves = 0;
  private stuns = 0;
  /** Zijn plek achter de kooi, en klaar om te voeren. */
  isHome = true;
  isOffering = false;

  get isDown(): boolean {
    return this.doing !== 'staat';
  }

  get isCalling(): boolean {
    return this.shout !== null;
  }

  private be(doing: Doing): void {
    [this.doing, this.since] = [doing, 0];
  }

  /** Meteen op zijn plek: achter haar kooi, of een eindje van haar af bij Start. */
  settle(w: HenWorld, spot: (Spot & { yaw: number }) | null): void {
    const { walker, baby } = this;
    walker.put(spot ?? NEST);
    this.be(spot ? 'staat' : 'zit');
    Object.assign(this, { path: [], goal: null, shout: null, quiet: 1.2 + this.random(), joy: 0, hop: 0, waves: 0, stuns: 0, untilFall: 14, isHome: !spot, isOffering: false, worn: 0 });
    baby.rest();
    baby.air = 0;
    this.stand(w, null);
    Object.assign(baby, { x: walker.x, z: walker.z, yaw: walker.yaw, floor: w.floor(walker.x, walker.z) });
    baby.snap();
    baby.show(0);
  }

  /** Iemand is klaar: hij springt en klapt. */
  cheer(seconds: number): void {
    this.joy = seconds;
  }

  /** Bij elke tel een zwaai met het blad. */
  wave(): void {
    this.waves = 0.8;
    this.baby.shake(this.random() < 0.5 ? 5 : -5);
  }

  /** Hij schrikt van haar geschrik, en valt op zijn billen. */
  scare(w: HenWorld): void {
    this.stuns = 1.6;
    if (this.doing === 'staat') this.fall(w);
    else if (this.doing === 'zit') this.baby.kick('high', 0.5);
  }

  private fall(w: HenWorld): void {
    const { walker } = this;
    const back = { x: walker.x + Math.sin(walker.yaw) * (SEAT + 0.1), z: walker.z + Math.cos(walker.yaw) * (SEAT + 0.1) };
    // Rustig kijken, of iets achter hem? Dan blijft hij gewoon staan.
    if (w.calm || !isFree(back, w.map, 0.12)) return;
    this.be('valt');
    walker.speed *= 0.3;
  }

  update(w: HenWorld, lead: Lead): void {
    const { baby, walker } = this;
    const { dt } = w;
    this.since += dt;
    this.joy = Math.max(0, this.joy - dt);
    this.waves = Math.max(0, this.waves - dt);
    this.stuns = Math.max(0, this.stuns - dt);
    this.isOffering = false;
    if (this.doing !== 'staat') {
      walker.stop(dt);
      this.sit(w, lead);
    } else if (lead.isLoose) this.follow(w, lead);
    else this.goHome(w);
    if (this.doing === 'staat') this.jump(w);
    this.call(w, lead);

    baby.rest();
    this.stand(w, lead);
    Object.assign(baby, { x: walker.x, z: walker.z, yaw: walker.yaw, floor: w.floor(walker.x, walker.z) });
    baby.show(dt);
  }

  // --- Waar hij heen gaat ---

  private go(w: HenWorld, to: Spot, pace: number): boolean {
    this.replan -= w.dt;
    if (!this.goal || (gapTo(this.goal, to) > 0.12 && this.replan <= 0)) {
      this.goal = { ...to };
      this.path = wayTo(this.walker, to, w.map);
      this.replan = 0.35;
    }
    const there = this.walker.go(this.path, w.dt, pace);
    if (there) this.goal = null;
    return there;
  }

  private follow(w: HenWorld, lead: Lead): void {
    const { walker } = this;
    this.isHome = false;
    const gap = gapTo(walker, lead);
    const reach = FEEDS;
    const turn = Math.abs(wrapAngle(headingTo(walker, lead) - walker.yaw));
    if (gap < reach + (walker.speed > 0.1 ? 0.03 : 0.12)) {
      [this.path, this.goal] = [[], null];
      const faces = walker.face(headingTo(walker, lead), w.dt);
      this.isOffering = gap > reach - 0.16 && (faces || turn < 0.25);
      if (lead.rests && this.isOffering && this.since > 1) this.be('gaat');
      return;
    }
    if (lead.rests && gap < 1.7 && turn < 0.4 && this.since > 0.6) return this.be('gaat');
    // Is ze ver weg, dan maakt hij haast. Dichtbij gaat hij op zijn tenen.
    const share = (gap - reach) / gap;
    const near = gap < 2.4 && isClear(walker, lead, w.map, WIDE);
    const to = near ? { x: lerp(walker.x, lead.x, share), z: lerp(walker.z, lead.z, share) } : { x: lead.x, z: lead.z };
    const pace = lead.flees ? 1.15 : w.calm ? 0.42 : clamp(0.36 + (gap - 0.8) * 0.26, 0.38, 1);
    this.go(w, to, pace);
    this.untilFall -= walker.speed > 0.3 && gap > 1 && !lead.flees ? w.dt : 0;
    if (this.untilFall < 0) {
      this.untilFall = 12 + this.random() * 12;
      this.fall(w);
    }
  }

  private goHome(w: HenWorld): void {
    if (gapTo(this.walker, NEST) > 0.1) {
      this.isHome = false;
      this.go(w, NEST, w.calm ? 0.55 : 0.85);
      return;
    }
    [this.path, this.goal] = [[], null];
    if (!this.walker.face(NEST.yaw, w.dt)) return;
    this.isHome = true;
    this.be('gaat');
  }

  /** Op de grond: gaan zitten, blijven zitten zolang dat mag, en overeind komen. */
  private sit(w: HenWorld, lead: Lead): void {
    const { baby } = this;
    if (this.doing === 'zit') {
      const wantsUp = lead.isLoose ? !lead.rests || gapTo(this.walker, lead) > 2 : !this.isHome;
      this.isOffering = !wantsUp && this.stuns <= 0;
      if (wantsUp && this.since > (lead.isLoose && this.stuns > 0 ? 1.8 : 0.8)) this.be('op');
      return;
    }
    if (this.since < LASTS[this.doing]) return;
    if (this.doing === 'op') return this.be('staat');
    if (this.doing === 'valt') {
      baby.kick('high', -0.6);
      baby.kick('nod', 5);
      baby.shake(6);
      this.stuns = Math.max(this.stuns, 0.9);
      w.play('plof', { x: this.walker.x, y: 0.1, z: this.walker.z }, 0.7);
    }
    this.be('zit');
  }

  private jump({ dt, calm }: HenWorld): void {
    const { baby } = this;
    if (this.joy > 0.35 && baby.air <= 0 && !calm) this.hop = 1.35;
    if (baby.air <= 0 && this.hop <= 0) return;
    this.hop -= 9.8 * dt;
    baby.air += this.hop * dt;
    if (baby.air > 0) return;
    [baby.air, this.hop] = [0, 0];
    baby.kick('high', -0.5);
  }

  // --- Petryk! ---

  private call(w: HenWorld, lead: Lead): void {
    const { walker, baby } = this;
    if (!lead.isLoose) {
      this.shout = null;
      this.quiet = Math.min(this.quiet, 2);
      this.worn = Math.max(0, this.worn - w.dt * 2);
      return;
    }
    this.worn += w.dt;
    const tired = smooth(...TIRES, this.worn);
    if (this.shout === null) {
      this.quiet -= w.dt;
      if (this.quiet > 0) return;
      const pick = this.random();
      this.shout = 0;
      this.quiet = lerp(lerp(...EVERY.fresh, pick), lerp(...EVERY.tired, pick), tired) - SHOUTS;
    } else this.shout += w.dt;
    if (this.shout > SHOUTS) this.shout = null;
    // Elk beeld opnieuw: zo beweegt het geluid met hem mee, en sterft het vanzelf weg als hij er niet meer is.
    else w.play('roep', { x: walker.x, y: baby.floor + (this.isDown ? 0.55 : 0.9), z: walker.z }, lerp(1, HOARSE, tired));
  }

  // --- Hoe hij erbij staat ---

  /** Vult zijn houding in. */
  private stand(w: HenWorld, lead: Lead | null): void {
    const { baby, walker, doing } = this;
    const { pose } = baby;
    const moves = clamp(walker.speed / 0.25);

    // Zijn linkerarm omhoog voor het evenwicht, en het blad vooruit.
    const wobble = Math.sin(w.time * 5.3) * 0.02 * moves;
    baby.hand(0, lerp(0.17, 0.275, moves), lerp(0.6, 0.8, moves) + wobble, lerp(-0.07, -0.05, moves));
    baby.hand(1, 0.115, 0.705 - wobble, -0.235);
    baby.rise = 0.42;
    pose.tip = 0.03;

    if (doing !== 'staat') this.low(lead);
    const offers = this.isOffering && this.joy <= 0 && this.waves <= 0;
    if (offers && lead) this.offer(w, lead, doing === 'zit');
    else if (lead) {
      const turn = wrapAngle(headingTo(walker, lead) - walker.yaw);
      pose.look = clamp(turn, -0.8, 0.8);
      pose.nod = 0.16;
    } else if (doing === 'zit') baby.edge = 1;

    if (this.shout !== null) {
      const loud = baby.shout(this.shout);
      if (!offers) baby.hand(1, 0.115, 0.745, -0.235, loud * 0.8);
    }
    if (this.stuns > 0.2 && doing !== 'op') Object.assign(pose, { mouth: 0.75, nod: -0.05, shut: 0 });
    if (this.joy > 0) this.clap();
    if (this.waves > 0) {
      const t = this.waves / 0.8;
      baby.hand(1, 0.16 + Math.sin(t * 13) * 0.07, 0.93, -0.12, smooth(0, 0.25, t));
      baby.rise = 0.9;
      pose.mouth = Math.max(pose.mouth, 0.5 * t);
    }
  }

  private clap(): void {
    const { baby } = this;
    const apart = (0.5 + 0.5 * Math.sin(this.joy * 24)) ** 1.5;
    const share = smooth(0, 0.2, this.joy);
    // Laag, want met het blad voor zijn gezicht zie je niet hoe blij hij is.
    baby.hand(0, lerp(0.012, 0.13, apart), 0.68, -0.2, share);
    baby.hand(1, lerp(0.012, 0.13, apart), 0.68, -0.2, share);
    baby.rise = 0.3;
    Object.assign(baby.pose, { mouth: 0.8, shut: 0.35, nod: -0.12 });
  }

  /** Houdt het blad precies onder haar snavel, en is er zelf het meest van onder de indruk. */
  private offer(w: HenWorld, lead: Lead, isLow: boolean): void {
    const { baby, walker } = this;
    const { pose } = baby;
    const turn = wrapAngle(headingTo(walker, lead) - walker.yaw);
    const beg = Math.sin(w.time * 2.2);
    pose.look = clamp(turn, -0.6, 0.6);
    pose.nod = 0.3;
    if (isLow) {
      baby.hand(1, 0.05, 0.665 + beg * 0.006, -0.25);
      pose.bend = 0.24;
      baby.rise = 0.5;
    } else {
      baby.hand(1, 0.05 - turn * 0.1, 0.63 + beg * 0.008, -0.255);
      pose.bend = 0.2;
      pose.tip = 0.12;
      pose.high = -0.03;
      pose.back = 0.02;
      baby.rise = -0.02;
    }
    if (!lead.isLoose) baby.edge = 1;
    if (lead.bites) {
      // Ze eet! Hij knijpt zijn ogen dicht van plezier.
      Object.assign(pose, { mouth: Math.max(pose.mouth, 0.45), shut: 0.4, cock: 0.12 });
    }
  }

  /** Alles tussen staan en zitten. */
  private low(lead: Lead | null): void {
    const { baby, doing, since } = this;
    const { pose } = baby;
    const down = { high: -0.355, back: SEAT, tip: -0.06, toes: 1 };
    if (doing !== 'op') {
      baby.walks = false;
      const t = doing === 'zit' ? 1 : smooth(0, LASTS[doing] * 0.85, since);
      Object.assign(pose, { high: down.high * t, back: down.back * Math.min(1, t * 1.2), tip: lerp(0.35 * Math.sin(t * Math.PI), down.tip, t), toes: down.toes * smooth(0.5, 1, t), bend: 0.1 });
      if (doing === 'valt') {
        // Wieken met die armen.
        baby.hand(0, 0.27, 0.86 + Math.sin(since * 38) * 0.06, -0.06);
        baby.hand(1, 0.24, 0.86 - Math.sin(since * 38) * 0.06, -0.12);
        pose.mouth = 0.8;
      } else baby.hand(0, 0.13, 0.56, -0.15, t);
      if (!lead) pose.nod = 0.25;
      return;
    }
    // Overeind: voorover op zijn handen, billen omhoog, en dan pas rechtop.
    baby.walks = false;
    const lean = smooth(0, 0.4, since);
    const push = smooth(0.35, 0.95, since);
    const rise = smooth(1.05, 1.55, since);
    Object.assign(pose, {
      high: lerp(lerp(down.high, -0.14, push), 0, rise), back: lerp(lerp(down.back, 0.05, push), 0, rise), toes: 1 - smooth(0.2, 0.6, since),
      tip: lerp(lerp(down.tip, 0.35, lean), 1.12, push) * (1 - rise) + 0.06 * rise, bend: (0.45 * lean + 0.1 * push) * (1 - rise), nod: -0.35 * push * (1 - rise),
    });
    const ground = smooth(0.1, 0.4, since) * (1 - smooth(1, 1.2, since));
    for (const side of [0, 1] as const) {
      baby.hand(side, 0.13, lerp(0.55, 0.1, smooth(0, 0.3, since)), lerp(-0.16, -0.27, lean), 1 - smooth(1, 1.25, since));
      baby.hands[side].ground = ground;
    }
    // Het blad omhoog, anders gaat het door zijn laarsjes heen.
    baby.rise = lerp(0.42, 1, smooth(0, 0.15, since) * (1 - smooth(1, 1.4, since)));
  }
}
