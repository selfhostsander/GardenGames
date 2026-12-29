import * as THREE from 'three';
import { layout } from '../../maps/layout';
import { GRAVITY, wrapAngle } from '../../sim/pigeon';
import { clamp, smooth } from '../animals/flesh';
import { headband } from './ffaGear';
import { GameHen } from './hen';
import { gapTo, headingTo, type Legs, type Spot } from '../../sim/walker';
import { isClear, isFree, route } from './route';
import { foamHand, tongue } from './tagGear';
import type { CageDoor, HenGuest, HenWorld } from './world';

const { sin, cos, PI, abs, max, min, exp, floor } = Math;

/** Zij is vlugger dan de rest. */
const LEGS: Legs = { top: 2.05, gain: 5.2, brake: 6, turn: 8 };

/**
 * Haar rondje om Start, met de klok mee gezien van boven: achter het bord langs, over de hoge rand de zandbak in, er aan de
 * open kant weer uit, en over het gras terug. Tussen de zandbak en Start zit geen ruimte, dus erdoorheen is de enige weg.
 */
const ROUND: readonly Spot[] = (() => {
  const dots = [[0.66, 0.42], [0.86, 0], [1.4, -0.2], [2.05, -0.12], [2.62, 0.2], [2.98, 0.66], [3.0, 1.12], [2.76, 1.52], [2.36, 1.88], [1.88, 2.12], [1.36, 1.92], [0.96, 1.5], [0.72, 0.96]] as const;
  return new THREE.CatmullRomCurve3(dots.map(([x, z]) => new THREE.Vector3(x, 0, z)), true).getSpacedPoints(44).slice(0, -1).map(({ x, z }) => ({ x, z }));
})();
/** Het rondje op nummer, ook voorbij het einde en achterstevoren. */
const onRound = (i: number): Spot => ROUND[((i % ROUND.length) + ROUND.length) % ROUND.length]!;
const nearestOnRound = (to: Spot): number => ROUND.reduce((best, spot, i) => (gapTo(spot, to) < gapTo(ROUND[best]!, to) ? i : best), 0);

/** De zandbak: zo kom je er aan de open kant uit. */
const { sandbox } = layout;
const inBox = ({ x, z }: Spot): boolean => {
  const [dx, dz] = [x - sandbox.x, z - sandbox.z];
  const [across, deep] = [dx * cos(sandbox.turn) - dz * sin(sandbox.turn), dx * sin(sandbox.turn) + dz * cos(sandbox.turn)];
  return abs(across) < sandbox.width / 2 + 0.05 && abs(deep) < sandbox.depth / 2 + 0.05;
};
const mouth = (away: number): Spot => ({ x: sandbox.x + sin(sandbox.turn) * (sandbox.depth / 2 + away), z: sandbox.z + cos(sandbox.turn) * (sandbox.depth / 2 + away) });

/** Wat ze kan tikken: waar het is, hoe hoog, en waar ze dan staat. */
interface Mark extends Spot { y: number; stand: Spot; who: number | null }
const { start } = layout.bowls;
const rim = (angle: number): Mark => {
  const [x, z] = [sin(angle), cos(angle)];
  return { x: start.x + x * 0.36, z: start.z + z * 0.36, y: 0.13, stand: { x: start.x + x * 0.76, z: start.z + z * 0.76 }, who: null };
};
/** De bak van twee kanten, en de linkerkant van het bord. */
const MARKS: readonly Mark[] = [rim(-1.35), rim(-0.62), { x: 1.44, z: 0.27, y: 0.42, stand: { x: 1.07, z: 0.11 }, who: null }];

/** Zo ver staat ze van een speler af als ze hem tikt, en zo ver van haar rondje mag hij staan. */
const ARM = 0.46;
const TEMPTING = 1.1;

/** Bij een toernooi zit ze achter de andere kippen aan: zo ver weg mag een prooi zijn, op zoveel meter staat ze stil, en zo hard gaat ze. */
const PREY = { far: 5, near: 0.42, pace: 2.3 } as const;

type Mode = 'ren' | 'tik' | 'plaag' | 'moe' | 'hijg';
/** De hand: hoe ver haar vleugel open is, omhoog, naar voren, en waar de vinger heen wijst. */
interface Hold { open: number; flap: number; reach: number; pitch: number; inward: number }
const hold = (open: number, flap: number, reach: number, pitch: number, inward = 0): Hold => ({ open, flap, reach, pitch, inward });
/** Over haar schouder (door het deurtje), rechtop ernaast, hoog in de lucht, slap omlaag. */
const SHOULDER = hold(0.12, 0, 0.1, 2.6);
const UPRIGHT = hold(0.3, 0.05, 0.5, 1.45);
const PROUD = hold(0.85, 0.66, 0.12, 1.56, -0.12);
const TIRED = hold(0.25, -0.12, 0.7, -0.42);

/**
 * Tikkertje: een oranje kip met een reusachtige wijshand. Ze rent rondjes om Start, remt, tikt en schiet er weer vandoor.
 */
export class TagHen extends GameHen {
  private readonly hand = foamHand();
  private readonly tongue = tongue();
  private wanted: Hold = SHOULDER;
  /** De hand veert na: voor en achter, en opzij. De vinger buigt daar nog overheen. */
  private readonly bend = { pitch: 1.4, vp: 0, inward: 0, side: 0, vs: 0, tip: 0, vt: 0 };
  private mode: Mode = 'ren';
  private t = 0;
  private mark: Mark = MARKS[0]!;
  private planned = false;
  private way = 1;
  private tags = 0;
  private stamina = 3;
  private chases = 0;
  private tapped = false;
  private taps = 1;
  private panting = 0;
  private lastSpeed = 0;
  private gaining = 0;
  private leaning = 0;
  private busy = 0;
  private poking = 0;

  constructor(door: CageDoor) {
    super('tag', 'orange', door, 1, LEGS);
    const { rig } = this;
    rig.wear('head', headband('#e6dcc8', 0.015));
    rig.wear('head', this.tongue);
    rig.hold('R', this.hand.root);
  }

  protected override readonly pace = { out: 1.85, home: 2.1, ahead: 2.4 };

  override settle(w: HenWorld, chosen: boolean): void {
    Object.assign(this, { mode: 'ren', planned: false, t: 0, tags: 0, stamina: 3, panting: 0, lastSpeed: 0, gaining: 0, leaning: 0, busy: 0, poking: 0 });
    super.settle(w, chosen);
  }

  // --- Rennen ---

  private enter(mode: Mode): void {
    Object.assign(this, { mode, t: 0, tapped: false });
  }

  /** Bedenkt een nieuwe ronde: hoe vaak rond, welke kant op, en wie of wat ze dan tikt. */
  private plan(w: HenWorld): void {
    this.enter('ren');
    if (this.isExtra) return this.hunt(w);
    const { walker, random } = this;
    const guests = w.guests.filter((guest) => guest.y < 0.15 && gapTo(guest, onRound(nearestOnRound(guest))) < TEMPTING);
    const guest = guests[floor(random() * guests.length)];
    this.mark = guest && random() < 0.7 ? this.markOf(guest, w) : MARKS[floor(random() * MARKS.length)]!;
    this.chases = 1;
    this.taps = random() < 0.3 ? 2 : 1;
    const from = nearestOnRound(walker);
    // Liever door zoals ze al staat dan op de plek omkeren.
    this.way = abs(wrapAngle(headingTo(onRound(from), onRound(from + 1)) - walker.yaw)) < PI / 2 ? 1 : -1;
    if (random() < 0.25) this.way *= -1;
    const to = nearestOnRound(this.mark.stand);
    const all = ROUND.length;
    let steps = ((((to - from) * this.way) % all) + all) % all;
    // Een klein stukje is geen aanloop. Vaak neemt ze er nog een heel rondje bij.
    if (steps < all * 0.3 || (!w.calm && random() < 0.28)) steps += all;
    this.path = [];
    for (let i = 1; i < steps - 1; i++) this.path.push({ ...onRound(from + i * this.way) });
    this.path.push({ ...this.mark.stand });
    this.planned = true;
  }

  /** Bij een toernooi: recht op een andere kip af. Is er niemand, of wil iemand rust, dan blijft ze op haar plek. */
  private hunt(w: HenWorld): void {
    const { walker, random } = this;
    const all = w.calm ? [] : w.guests.filter((guest) => guest.poke && guest.id !== this.mark.who && gapTo(guest, walker) < PREY.far);
    const prey = all[floor(random() * all.length)];
    this.path = [];
    if (!prey) {
      this.mark = MARKS[0]!;
      return this.enter('moe');
    }
    this.mark = this.markOf(prey, w);
    [this.chases, this.taps, this.planned] = [30, 1, true];
    this.path = this.wayTo(this.mark.stand, w);
  }

  /** Waar ze moet staan om deze speler te tikken: op armlengte, aan de kant van haar rondje of waar ze vandaan komt. */
  private markOf(guest: HenGuest, w: HenWorld): Mark {
    const near = this.isExtra ? { x: this.walker.x, z: this.walker.z } : onRound(nearestOnRound(guest));
    const far = max(0.01, gapTo(near, guest));
    const stand = { x: guest.x + ((near.x - guest.x) / far) * ARM, z: guest.z + ((near.z - guest.z) / far) * ARM };
    return { x: guest.x, z: guest.z, y: guest.y + 0.26, stand: isFree(stand, w.map) ? stand : near, who: guest.id };
  }

  /** Een weg vanaf waar ze nu is. De zandbak verlaat ze altijd aan de open kant, want van binnen lijkt de rand een muur. */
  private wayTo(to: Spot, w: HenWorld): Spot[] {
    if (!inBox(this.walker)) return route(this.walker, to, w.map);
    return [mouth(-0.1), mouth(0.34), ...route(mouth(0.34), to, w.map)];
  }

  /** Terug naar haar plek naast Start. */
  private goHome(w: HenWorld, pace: number): boolean {
    if (gapTo(this.walker, this.spot) > 0.1) {
      if (this.path.length === 0) this.path = this.wayTo(this.spot, w);
      this.travel(w, this.path, pace);
      return false;
    }
    this.path = [];
    this.strut(w);
    return this.walker.face(this.spot.yaw, w.dt);
  }

  protected override travel(w: HenWorld, path: Spot[], pace: number): boolean {
    // Bij Start kijkt ze verder vooruit, dan loopt ze een vloeiende bocht in plaats van van punt naar punt.
    if (this.where === 'start') while (path.length > 1 && gapTo(this.walker, path[0]!) < 0.36) path.shift();
    const there = super.travel(w, path, pace);
    this.strut(w);
    return there;
  }

  /** Haar houding tijdens het rennen volgt uit hoe hard ze gaat, optrekt, remt en draait. */
  private strut(w: HenWorld): void {
    const { rig: { pose }, walker, gaining } = this;
    const fast = clamp(walker.speed / 1.9);
    const brakes = clamp((-gaining - 1.2) / 3.4) * smooth(0.15, 0.7, walker.speed);
    const starts = clamp(gaining / 5);
    // In de bocht hangt ze naar binnen, met haar lijf en niet met haar kop.
    const lean = clamp(-walker.turning * walker.speed * 0.15, -0.5, 0.5) * (w.calm ? 0.5 : 1);
    this.leaning += (lean - this.leaning) * (1 - exp(-w.dt * 9));
    const { leaning } = this;
    pose.bow = fast * 0.3 + starts * 0.16 - brakes * 0.62;
    pose.nod = -fast * 0.24 - starts * 0.1 + brakes * 0.42;
    pose.lean = leaning;
    pose.aside = leaning * 0.13;
    pose.cock = -leaning * 0.8;
    pose.lift = -brakes * 0.026;
    pose.ahead = fast * 0.012 - brakes * 0.03;
    pose.push = fast * 0.012;
    pose.tail = -fast * 0.22 + brakes * 0.5;
    // Remmen gaat met uitgestoken poten en haar vleugels wijd.
    pose.kickL = pose.kickR = brakes * 0.05;
    pose.open = max(fast * 0.75, brakes);
    pose.flapL = -0.12 + leaning * 1.1 + brakes * 0.5 + sin(this.clock * 21) * 0.08 * fast;
    pose.reachL = -0.3 * fast + brakes * 0.5;
    this.wanted = this.inLane ? SHOULDER : fast > 0.25 ? PROUD : UPRIGHT;
  }

  // --- Bij Start ---

  protected override become(where: GameHen['where']): void {
    super.become(where);
    // Het pad naar huis of naar het spel begint bij de open kant van de zandbak als ze daar net in staat.
    if (where !== 'start' && inBox(this.walker)) this.fromBox = true;
    this.enter('ren');
    this.tags = 0;
    this.planned = false;
    if (where === 'start') this.path = [];
  }

  private fromBox = false;

  protected override atStart(w: HenWorld): void {
    const { rig: { pose }, walker } = this;
    this.t += w.dt;
    if (w.count !== null) return this.ready(w);
    switch (this.mode) {
      case 'ren': {
        if (!this.planned) this.plan(w);
        this.chase(w);
        // Na een schrik staat ze ergens anders dan ze wilde. Dan bedenkt ze iets nieuws.
        const prey = this.isExtra && w.guests.find(({ id }) => id === this.mark.who);
        if (prey && gapTo(prey, walker) < PREY.near + walker.speed ** 2 / (2 * LEGS.brake)) {
          this.planned = false;
          this.path = [];
          this.enter('tik');
        } else if (this.travel(w, this.path, this.isExtra ? PREY.pace : w.calm ? 1.1 : 1.95)) {
          this.planned = false;
          if (gapTo(walker, this.mark.stand) < 0.3) this.enter('tik');
        }
        // Af en toe kijkt ze over haar schouder of er niemand achter haar aan zit.
        else if (this.chance('omkijken', [2, 4], w.dt, 0.5)) pose.look = this.way * 0.9;
        return;
      }
      case 'tik': return this.tap(w);
      case 'plaag': return this.tease(w);
      case 'moe': {
        // Op haar laatste benen terug naar haar plek, de hand sleept.
        if (this.goHome(w, 0.62)) this.enter('hijg');
        this.wanted = TIRED;
        this.panting = min(1, this.panting + w.dt * 1.5);
        pose.bow += 0.16;
        pose.nod += 0.12;
        return;
      }
      case 'hijg': return this.pant(w);
    }
    walker.stop(w.dt);
  }

  /** Is de speler intussen verder gelopen, dan gaat ze er nog één keer achteraan. */
  private chase(w: HenWorld): void {
    const { mark, path, walker } = this;
    if (mark.who === null || path.length > 4 || this.chases === 0) return;
    const guest = w.guests.find(({ id }) => id === mark.who);
    if (!guest || gapTo(guest, mark) < 0.25) return;
    const next = this.markOf(guest, w);
    if (!isClear(walker, next.stand, w.map)) return;
    this.chases--;
    this.mark = next;
    this.path = [{ ...next.stand }];
  }

  /** Uithalen en tikken: met de hand omhoog naar achteren, en dan pats. */
  private tap(w: HenWorld): void {
    const { rig, walker, mark } = this;
    const { pose } = rig;
    this.strut(w);
    const guest = w.guests.find(({ id }) => id === mark.who);
    const at = guest && gapTo(guest, walker) < 0.9 ? guest : mark;
    // De hand zit rechts, dus ze draait haar borst een beetje voorbij het doel.
    const facing = walker.face(headingTo(walker, at) + 0.12, w.dt);
    if (!facing && this.t < 0.6 && this.beatOf() === 0) {
      this.t = min(this.t, 0.02);
      this.wanted = PROUD;
      return;
    }
    const [wind, slap, back] = [0.17, 0.2, 0.2];
    const t = this.t % (wind + slap + back);
    const height = mark.y - 0.3;
    if (t < wind) {
      this.wanted = hold(0.85, 0.95, -0.1, 2.15);
      Object.assign(pose, { twist: -0.4, look: 0.4, bow: -0.12, lift: 0.012, lean: 0.08, nod: 0.05 });
    } else if (t < wind + slap) {
      this.wanted = hold(1, 0.12 + height * 1.1, 1.52, clamp(height * 2.6, -0.55, 0.5), 0.1);
      Object.assign(pose, { twist: 0.42, look: -0.42, bow: 0.24, ahead: 0.045, lift: -0.012, nod: -0.12, liftR: 0.014, kickR: -0.03 });
      if (t > wind + 0.11 && !this.tapped) {
        this.tapped = true;
        this.say(w, 'tik');
        if (guest && gapTo(guest, walker) < 0.8) guest.poke?.({ x: walker.x, z: walker.z });
        this.bend.vp += 8;
        this.bend.vt -= 16;
        rig.kick('ahead', -0.35);
      }
    } else {
      this.tapped = false;
      this.wanted = hold(0.9, 0.5, 1, 1.0);
      Object.assign(pose, { bow: 0.05, lift: 0.006 });
    }
    if (this.t < this.taps * (wind + slap + back)) return;
    this.tags++;
    this.enter('plaag');
  }

  private beatOf(): number {
    return floor(this.t / 0.57);
  }

  /** "Jij bent hem!" Een paar hupjes met de hand in de lucht, en weg is ze. */
  private tease(w: HenWorld): void {
    const { rig: { pose }, walker, t } = this;
    this.strut(w);
    walker.stop(w.dt);
    const guest = w.guests.find(({ id }) => id === this.mark.who);
    this.wanted = { ...PROUD, flap: 0.8 + sin(t * 19) * 0.22, inward: sin(t * 19) * 0.2 };
    Object.assign(pose, { open: 0.8, flapL: 0.35 + sin(t * 24) * 0.3, bow: -0.12, nod: -0.12, lift: 0.01, wag: sin(t * 26) * 0.25, lean: sin(t * 11) * 0.1 });
    if (guest) this.gaze(guest.x, guest.y + 0.3, guest.z);
    if (!w.calm && !this.airborne && t < 0.62 && this.once('hupje', 0.27)) this.jump(0.95);
    if (this.once('lach', 3)) this.say(w, 'tok', 0.8);
    if (t < (w.calm ? 1.8 : 0.85)) return;
    if (this.tags >= this.stamina) {
      this.tags = 0;
      this.stamina = 2 + floor(this.random() * 2);
      this.path = [];
      this.enter('moe');
    } else this.plan(w);
  }

  /** Uithijgen met haar tong uit haar snavel, tot ze zich weer uitschudt. */
  private pant(w: HenWorld): void {
    const { rig: { pose }, walker, t } = this;
    const lasts = w.calm ? 6 : 4.2;
    walker.face(this.spot.yaw, w.dt);
    this.strut(w);
    const left = 1 - smooth(lasts - 1.1, lasts - 0.5, t);
    const breath = sin(t * (w.calm ? 11 : 17));
    this.wanted = left > 0.4 ? TIRED : PROUD;
    this.panting = left;
    Object.assign(pose, {
      puff: 0.3 + breath * 0.75 * left, lift: (-0.018 + breath * 0.013) * left, bow: (0.22 + breath * 0.07) * left, nod: (0.05 - breath * 0.13) * left, push: (0.014 + breath * 0.012) * left,
      open: 0.28, flapL: 0.08 + breath * 0.14 * left, reachL: 0,
    });
    if (this.once('hijg', w.calm ? 1.6 : 0.8) && left > 0.6) this.say(w, 'hijg', 0.4 + left * 0.4);
    const shake = smooth(lasts - 0.7, lasts - 0.6, t) * (1 - smooth(lasts - 0.2, lasts - 0.05, t)) * (w.calm ? 0.3 : 1);
    pose.puff += shake;
    pose.lean += sin(t * 44) * 0.13 * shake;
    pose.look += sin(t * 38) * 0.35 * shake;
    const guest = this.nearest(w, 3);
    if (guest && left > 0.9) this.gaze(guest.x, guest.y + 0.3, guest.z);
    if (t > lasts) this.plan(w);
  }

  /** Er wordt afgeteld: naar haar plek, en klaar om te sprinten. */
  private ready(w: HenWorld): void {
    if (this.mode !== 'moe') {
      this.enter('moe');
      this.path = [];
    }
    if (!this.goHome(w, 1.5)) return;
    const { pose } = this.rig;
    this.wanted = UPRIGHT;
    Object.assign(pose, { bow: 0.26, nod: -0.2, lift: -0.016, kickL: 0.05, kickR: -0.045, open: 0.3, reachL: -0.2, wag: sin(w.time * 9) * 0.12 });
  }

  protected override tellDown(w: HenWorld, _count: number): void {
    this.busy = 0.5;
    this.bend.vp -= 5;
    this.say(w, 'tel');
  }

  protected override cheer(w: HenWorld, left: number): void {
    const { pose } = this.rig;
    this.wanted = { ...PROUD, flap: 0.85 + sin(left * 40) * 0.25 };
    pose.open = 0.9;
    pose.flapL = 0.4 + sin(left * 44) * 0.5;
    pose.nod -= 0.12;
    if (!w.calm && !this.airborne && left > 0.35 && this.walker.speed < 0.3) this.jump(1.1);
  }

  protected override scared(_w: HenWorld, left: number): void {
    // Ze verstopt zich achter haar eigen hand.
    this.wanted = hold(0.6, 0.42, 1.62, 1.42, 0.5);
    Object.assign(this.rig.pose, { puff: left, nod: 0.12, bow: -0.06, lift: -0.02, open: 0.6, flapL: 0.5 + sin(left * 40) * 0.4, reachL: 0.6 });
  }

  // --- In de kooi ---

  protected override inCage(w: HenWorld): void {
    const { rig: { pose }, walker } = this;
    this.t += w.dt;
    this.wanted = SHOULDER;
    if (this.clock < 2.4 || this.chance('eet', [11, 20], w.dt, 2.4)) {
      this.poking = 0;
      return this.eat(w);
    }
    const guest = this.nearest(w, 3.5);
    if (this.poking <= 0) {
      if (this.t > 2.6 + this.waits) {
        this.t = 0;
        this.waits = this.random() * 2.5;
        this.poking = 3.1;
        // Naar buiten, of naar een buurvrouw.
        this.side = guest ? 0 : [0, 1, -1, 0][floor(this.random() * 4)]!;
      }
      // Tussendoor: rondkijken en met de hand zwaaien naar wie er staat.
      this.shift(w, this.local(0, -0.05), 0.16);
      walker.face(guest ? headingTo(walker, guest) : this.inside.yaw + sin(w.time * 0.4 + 1) * 0.7, w.dt * 0.6);
      this.wanted = UPRIGHT;
      if (guest) {
        this.gaze(guest.x, guest.y + 0.3, guest.z);
        this.wanted = { ...UPRIGHT, inward: sin(w.time * 9) * 0.3 * smooth(-0.2, 0.3, sin(w.time * 1.1)) };
      } else pose.look = sin(w.time * 0.9) * 0.6;
      return;
    }
    this.poking -= w.dt;
    const { side } = this;
    const { at, yaw } = this.poke(side);
    const near = this.shift(w, at, 0.2);
    if ((!walker.face(yaw, w.dt) || !near) && this.t < 1.6) {
      this.wanted = SHOULDER;
      this.poking = 3.1;
      return;
    }
    // Drie keer met de vinger tussen de tralies door.
    const t = (3.1 - this.poking) % 0.95;
    const out = smooth(0.1, 0.28, t) * (1 - smooth(0.5, 0.75, t));
    const last = this.poking < 0.35;
    this.wanted = last ? SHOULDER : hold(0.42, 0.02, 1.36, 0, -0.12);
    pose.ahead = last ? 0 : -0.045 + out * (side === 0 ? 0.085 : 0.06);
    pose.twist = out * 0.12;
    pose.look = -0.5;
    pose.nod = 0.12;
    pose.cock = 0.2;
    if (t > 0.24 && t < 0.5 && !last && this.once('tralie', 0.6)) {
      this.say(w, 'tik', 0.4);
      this.bend.vt += 9;
    }
  }

  private side = 0;
  private waits = 0;

  /** Waar ze staat om haar vinger precies tussen twee tralies door te steken: naar voren, of naar een buurvrouw. */
  private poke(side: number): { at: Spot; yaw: number } {
    if (side === 0) return { at: this.local(0.124, -0.02), yaw: this.inside.yaw };
    return { at: this.local(-0.05 * side, 0.021 * side), yaw: this.inside.yaw + side * (PI / 2) };
  }

  /** Schuift met kleine pasjes naar een plek in de kooi. */
  private shift(w: HenWorld, to: Spot, pace: number): boolean {
    const { walker } = this;
    const far = gapTo(walker, to);
    if (far > 0.004) {
      const step = min(far, w.dt * min(pace, far * 4 + 0.02)) / far;
      walker.x += (to.x - walker.x) * step;
      walker.z += (to.z - walker.z) * step;
    }
    return far < 0.02;
  }

  // --- Elk beeld ---

  /** Uit de kooi met een lage sprong, anders stoot ze haar vinger aan de bovenkant van het deurtje. En erin nog lager. */
  protected override jump(speed: number): void {
    super.jump(this.where === 'kooi' ? min(speed, 0.7) : this.where === 'heen' && this.inLane ? min(speed, 1.35) : speed);
  }

  protected override place(w: HenWorld): void {
    const { walker } = this;
    if (this.fromBox) {
      this.fromBox = false;
      if (this.path.length > 0) this.path = this.wayTo(this.where === 'terug' ? this.outside : this.path[0]!, w).concat(this.where === 'terug' ? [{ ...this.inside }] : this.path.slice(1));
    }
    // Hoe harder ze gaat, hoe eerder ze afzet voor de rand van de zandbak.
    if (!this.airborne && walker.speed > 0.9 && this.where !== 'kooi' && !this.inLane) {
      const far = max(0.17, walker.speed * 0.19 - 0.1);
      const next = { x: walker.x - sin(walker.yaw) * far, z: walker.z - cos(walker.yaw) * far };
      const rise = this.floorAt(w, next) - this.floorAt(w, walker);
      if (rise > 0.04 && (inBox(next) || inBox(walker))) {
        this.jump(Math.sqrt(2 * GRAVITY * (rise + 0.09)));
        this.say(w, 'fladder', 0.4);
      }
    }
    super.place(w);
  }

  protected override always(w: HenWorld): void {
    const { rig, walker, bend } = this;
    const { pose, now } = rig;
    if (w.dt > 0) {
      const gain = (walker.speed - this.lastSpeed) / w.dt;
      this.gaining += (gain - this.gaining) * (1 - exp(-w.dt * 18));
      this.lastSpeed = walker.speed;
    }
    if (this.where === 'kooi' && this.door.wants) {
      this.wanted = SHOULDER;
      pose.bow = 0.1;
    }
    if (this.busy > 0) {
      // Bij elke seconde een zwaai omlaag, als een starter.
      this.busy = max(0, this.busy - w.dt);
      this.wanted = this.busy > 0.3 ? hold(0.95, 0.1, 1.2, -0.2) : PROUD;
      pose.nod += this.busy > 0.3 ? 0.25 : 0;
    }
    if (this.mode !== 'moe' && this.mode !== 'hijg') this.panting = max(0, this.panting - w.dt * 2);
    this.tongue.visible = this.panting > 0.08;
    const lick = this.panting * (0.9 + sin(w.time * 17) * 0.14);
    this.tongue.scale.set(0.7 + this.panting * 0.3, max(0.05, lick), max(0.05, lick));
    this.tongue.rotation.z = sin(w.time * 3) * 0.2 + now.lean * 0.5;

    // Door het deurtje past ze alleen met de hand over haar schouder en haar vleugels half dicht.
    const tight = this.where !== 'kooi' && this.inLane;
    if (tight) {
      this.wanted = SHOULDER;
      pose.open = min(pose.open, 0.35);
      pose.nod += 0.1;
    }
    const { wanted } = this;
    pose.open = max(pose.open, wanted.open);
    pose.flapR = wanted.flap + (this.airborne && !tight ? 0.15 : 0);
    pose.reachR = wanted.reach;
    // Schuimrubber: licht, dus het zwaait lang na. De vinger buigt mee met wat de hand doet.
    if (!tight && (rig.gait.landed[0] || rig.gait.landed[1])) bend.vp += walker.speed * 1.9;
    bend.vp += this.gaining * w.dt * 2.2;
    bend.vs += walker.turning * walker.speed * w.dt * 1.6;
    for (let left = min(w.dt, 0.1); left > 0; left -= 0.008) {
      const step = min(left, 0.008);
      const before = bend.vp;
      bend.vp += ((wanted.pitch - bend.pitch) * 230 - bend.vp * 7.5) * step;
      bend.pitch += bend.vp * step;
      bend.vs += (-bend.side * 200 - bend.vs * 7) * step;
      bend.side += bend.vs * step;
      bend.vt += (-bend.tip * 420 - bend.vt * 6.5) * step - (bend.vp - before) * 0.32;
      bend.tip = clamp(bend.tip + bend.vt * step, -0.55, 0.55);
    }
    bend.inward += (wanted.inward - bend.inward) * (1 - exp(-w.dt * 16));
    if (w.dt === 0) Object.assign(bend, { pitch: wanted.pitch, vp: 0, side: 0, vs: 0, tip: 0, vt: 0, inward: wanted.inward });
    WING.setFromEuler(TURN.set(0, now.reachR, now.flapR, 'YXZ')).invert();
    this.hand.root.quaternion.setFromEuler(TURN.set(bend.pitch, bend.inward, bend.side, 'YXZ')).premultiply(WING);
    this.hand.finger.rotation.set(bend.tip, 0, 0);
    this.hand.finger.rotation.y = -bend.side * 0.6;
  }
}

const WING = new THREE.Quaternion();
const TURN = new THREE.Euler();
