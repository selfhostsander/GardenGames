import * as THREE from 'three';
import { beforeCage, layout } from '../../maps/layout';
import type { GameChoice } from '../../sim/modes';
import { wrapAngle } from '../../sim/pigeon';
import { clamp, lerp, smooth, type V3 } from '../animals/flesh';
import { GameHen } from './hen';
import { gapTo, headingTo, type Spot } from '../../sim/walker';
import { route } from './route';
import { Cape, Crate, Crown, Cup, Flakes } from './tournamentGear';
import type { CageDoor, HenGuest, HenWorld } from './world';

/** Dezelfde feestkleuren als op het podium. */
const PARTY = ['#d8402f', '#eeb02c', '#3f8f4c', '#3a78b8', '#8a55a0', '#e07a2e', '#d9628a'];
/** De zoom van de beker ligt buiten haar veren als haar vleugel dicht is, en in haar hand als hij open is. */
const CUP: { shut: V3; open: V3 } = { shut: [-0.014, -0.004, -0.03], open: [-0.012, 0.02, -0.006] };
/** Zo houdt ze de beker voor zich. */
const GRIP = { open: 0.75, flap: -0.12, reach: 1.45 } as const;

type Act = 'zwaai' | 'buig' | 'beker' | 'poets' | 'confetti' | 'kroon';
/** Zo lang duurt elk ding. */
const LASTS: Record<Act, number> = { zwaai: 3.2, buig: 2.7, beker: 3, poets: 5.6, confetti: 2.3, kroon: 1.5 };
/** Haar programma op het kistje bij Start. Tussendoor staat ze met de beker in de lucht, zodat je van ver ziet wat er gekozen is. */
const SHOW: readonly Act[] = ['confetti', 'beker', 'zwaai', 'confetti', 'buig', 'beker'];

/** Zo hard rent ze langs de rij, zo ver voor een kooi staat ze stil, en zo lang duurt een tik tegen het slotje. */
const ROUNDS = { pace: 3.3, away: 0.74, taps: 0.3, hit: 0.15 } as const;

/** Gaat vlot op, blijft, en gaat rustig weer weg. */
const swell = (t: number, whole: number, rise = 0.35, fall = 0.45) => smooth(0, rise, t) * smooth(whole, whole - fall, t);

export class TournamentHen extends GameHen {
  protected override readonly pace = { out: 1.4, home: 1.7, ahead: 2.2 };
  private readonly crown: Crown;
  private readonly cape: Cape;
  private readonly cup: Cup;
  private readonly confetti: Flakes;
  private act: Act | null = null;
  private beat = 0;
  private turns = 0;
  private rest = 1;
  /** Bij deze speler hoort het zwaaien of buigen. */
  private host: HenGuest | null = null;
  /** Hoe hoog de beker nog is van de laatste tel. */
  private toast = 0;
  private readonly from = new THREE.Vector3();
  private readonly crate = new Crate();
  /** Kooien die ze nog open moet tikken, van links naar rechts, en wat er dan gebeurt. */
  private todo: readonly GameChoice[] = [];
  private opens: (id: GameChoice) => void = () => {};
  /** Met welk slotje ze bezig is en hoelang nog, en of ze een nieuwe weg moet zoeken. */
  private taps: { id: GameChoice; left: number } | null = null;
  private strays = false;

  constructor(door: CageDoor) {
    super('tournament', 'gold', door);
    this.crown = new Crown(this.rig);
    this.cape = new Cape(this.rig);
    this.cup = new Cup(this.rig, 'L');
    this.confetti = new Flakes({ count: 170, colors: PARTY, size: [0.026, 0.038], falls: 0.44, sways: 0.42, lasts: 6.5 }, this.random);
    this.props.add(this.cape.mesh, this.confetti.mesh, this.crate.mesh);
  }

  // --- Langs de kooien ---

  /** Laat haar eerst deze kooien opentikken, in deze volgorde. Mag elk beeld opnieuw: ze gaat gewoon door als er niets verandert. */
  makeRounds(todo: readonly GameChoice[], opens: (id: GameChoice) => void): void {
    this.opens = opens;
    if (todo[0] !== this.todo[0]) this.strays = true;
    this.todo = todo;
    if (todo.length > 0 && this.where === 'start') this.become('heen');
  }

  /** Rent naar de volgende kooi en tikt met haar beker het slotje open. */
  private openNext(w: HenWorld): void {
    const { walker, rig: { pose } } = this;
    if (!this.taps) {
      const id = this.todo[0]!;
      const at = beforeCage(layout.cages[id], ROUNDS.away);
      if (this.strays || this.path.length === 0) this.path = route(walker, at, w.map);
      this.strays = false;
      if (gapTo(walker, at) > 0.16) return void super.travel(w, this.path, ROUNDS.pace);
      this.taps = { id, left: ROUNDS.taps };
    }
    const { taps } = this;
    const before = taps.left;
    taps.left -= w.dt;
    if (taps.left <= 0) this.taps = null;
    walker.face(layout.cages[taps.id].turn, w.dt);
    const down = taps.left < ROUNDS.hit ? 1 : 0;
    Object.assign(pose, { open: 0.95, flapL: 1.1 - 0.75 * down, reachL: 0.2 + 1.2 * down, bow: -0.1 + 0.3 * down, ahead: 0.05 * down, nod: 0.1 * down, look: 0 });
    if (before < ROUNDS.hit || taps.left >= ROUNDS.hit) return;
    this.cup.gleam();
    this.say(w, 'beker', 1);
    this.opens(taps.id);
  }

  private begin(act: Act): void {
    [this.act, this.beat] = [act, 0];
  }

  private end(): void {
    this.act = null;
    this.host = null;
    // In de kooi heeft ze alle tijd: daar zit meer rust tussen.
    this.rest = this.where === 'kooi' ? 5 + this.random() * 6 : 1.4 + this.random() * 1.6;
  }

  // --- Bij Start ---

  protected override atStart(w: HenWorld): void {
    if (this.airborne) return void this.walker.stop(w.dt);
    if (this.act) return this.perform(w);
    const stands = this.settled(w);
    this.proud(w);
    if (!stands) return;
    this.raise(w);
    const guest = this.nearest(w, 3);
    if (guest) this.gaze(guest.x, guest.y + 0.3, guest.z);
    else this.rig.pose.look = Math.sin(w.time * 0.6) * 0.45;
    this.rest -= w.dt;
    if (this.rest > 0 || this.cheering > 0 || w.count !== null) return;
    if (this.crown.isCrooked) return this.begin('kroon');
    const act = SHOW[this.turns++ % SHOW.length]!;
    if (act === 'confetti' && w.calm) return;
    this.host = this.nearest(w, 5);
    this.begin(act);
  }

  /** De beker in de lucht, en af en toe pompt ze ermee. */
  private raise(w: HenWorld): void {
    const pump = w.calm ? 0 : Math.max(0, Math.sin(w.time * 1.4)) ** 3 * Math.sin(w.time * 15) * 0.13;
    Object.assign(this.rig.pose, { open: 0.95, flapL: 1.08 + pump, reachL: 0.25, flapR: -0.05, reachR: 0.3, lean: -0.06, lift: 0.008 + pump * 0.05 });
  }

  /** Borst vooruit, kin omhoog. */
  private proud(w: HenWorld): void {
    const { rig, walker } = this;
    const walks = clamp(walker.speed / 0.3);
    Object.assign(rig.pose, { nod: -0.14, bow: -0.09, puff: 0.22, lift: 0.004 });
    // Statig lopen: bij elke pas knikt ze naar de ene en dan naar de andere kant.
    rig.pose.look = Math.sin(w.time * 1.7) * 0.5 * walks;
    rig.pose.lean = Math.sin(w.time * 5.2) * 0.035 * walks;
  }

  private perform(w: HenWorld): void {
    const { rig, walker, cup } = this;
    const act = this.act!;
    const before = this.beat;
    const t = (this.beat += w.dt);
    const whole = LASTS[act];
    const at = (moment: number) => before < moment && t >= moment;
    const { pose } = rig;
    this.proud(w);
    // Naar wie ze het doet, maar nooit zo ver dat ze met haar rug naar de rest staat.
    const base = this.where === 'kooi' ? this.inside.yaw : this.spot.yaw;
    const off = this.host ? clamp(wrapAngle(headingTo(walker, this.host) - base), -0.9, 0.9) : 0;
    walker.face(base + off * (this.where === 'kooi' ? 0.4 : 1), w.dt);
    if (this.host) this.gaze(this.host.x, this.host.y + 0.3, this.host.z);
    else pose.look = 0;
    switch (act) {
      case 'zwaai': {
        // De koninklijke zwaai: de vleugel hoog, en dan alleen een beetje uit de pols.
        const on = swell(t, whole);
        const wave = Math.sin(t * (w.calm ? 3.2 : 5.4));
        Object.assign(pose, { open: 0.95 * on, flapR: (0.95 + wave * 0.1) * on, reachR: (0.35 + wave * 0.42) * on, flapL: -0.1 * on, reachL: 1.1 * on, cock: -0.16 * on, lean: -0.05 * on });
        break;
      }
      case 'buig': {
        // Eerst rechtop, dan diep, en onderin blijft ze even hangen.
        const on = swell(t, whole, 0.4, 0.5);
        const deep = smooth(0.35, 0.95, t) * smooth(whole - 0.35, whole - 1.05, t);
        Object.assign(pose, {
          open: 0.92 * on, flapR: 0.28 * on, reachR: -0.25 * on, flapL: -0.2 * on, reachL: 1.35 * on, bow: lerp(-0.12, 0.62, deep), nod: lerp(-0.2, 0.78, deep),
          lift: -0.03 * deep, kickR: 0.055 * deep, ahead: -0.012 * deep, look: 0,
        });
        // De kroon glijdt naar voren als ze te diep gaat.
        if (at(1.15)) this.crown.knock(0, 0.08, 0.42);
        if (at(whole - 0.75)) this.crown.knock(0.55, 0.2, 0.12);
        break;
      }
      case 'beker': {
        const on = swell(t, whole, 0.45, 0.5);
        const pump = w.calm ? 0 : Math.sin(clamp((t - 0.7) / 1.5) * Math.PI * 3) * 0.12;
        Object.assign(pose, { open: 0.95 * on, flapL: (1.05 + pump) * on, reachL: 0.25 * on, flapR: 0.2 * on, reachR: -0.1 * on, lift: (0.012 + pump * 0.06) * on, nod: -0.42 * on, look: 0.35 * on, lean: -0.08 * on });
        if (at(0.35)) this.say(w, 'beker');
        if (at(0.65)) { cup.gleam(); this.say(w, 'tada', 0.8); }
        break;
      }
      case 'poets': {
        // Beker voor de borst, adem erop, wrijven, en dan kijken of hij glimt.
        const on = swell(t, whole, 0.5, 0.5);
        const breath = swell(t - 0.7, 0.8, 0.25, 0.25);
        const rubs = smooth(1.5, 1.8, t) * smooth(4.2, 3.9, t);
        const looks = smooth(4.1, 4.5, t) * on;
        const rub = Math.sin(t * 13) * rubs;
        Object.assign(pose, {
          open: GRIP.open * on, flapL: (GRIP.flap + looks * 0.3) * on, reachL: GRIP.reach * on, flapR: (GRIP.flap + 0.36 * rubs + rub * 0.12) * on, reachR: lerp(0.6, 2.3 + rub * 0.17, rubs) * on,
          nod: 0.34 * on + breath * 0.22 - looks * 0.1, look: 0.24 * on, push: breath * 0.012, cock: 0.2 * looks + rub * 0.03, bow: 0.02, lean: rub * 0.02,
        });
        cup.tilt.side = 0.35 * rubs + rub * 0.08;
        if (rubs > 0.6 && this.once('wrijf', 0.48)) this.say(w, 'beker', 0.35);
        if (at(4.5)) { cup.gleam(); this.say(w, 'beker', 0.8); }
        break;
      }
      case 'confetti': {
        // Uithalen naar beneden, en dan met een zwaai omhoog.
        const back = swell(t, 0.62, 0.3, 0.16);
        const up = smooth(0.5, 0.66, t) * smooth(whole, whole - 0.7, t);
        Object.assign(pose, { open: Math.max(back, up) * 0.95, flapR: -0.45 * back + 1.15 * up, reachR: -0.2 * back + 0.35 * up, flapL: 0.1 * up, reachL: 1.1 * Math.max(back, up), lift: -0.022 * back + 0.014 * up, bow: 0.16 * back - 0.14 * up, nod: 0.1 * back - 0.45 * up });
        if (at(0.58)) this.party(w, 60);
        break;
      }
      case 'kroon': {
        // Met een vleugel duwt ze de kroon weer recht.
        const on = swell(t, whole, 0.4, 0.4);
        Object.assign(pose, { open: 0.95 * on, flapR: 1.3 * on, reachR: 0.62 * on, flapL: -0.1 * on, reachL: 1.1 * on, cock: 0.42 * on * smooth(1, 0.7, t), nod: 0.06 * on, look: 0 });
        if (at(0.75)) { this.crown.straighten(); this.say(w, 'tok', 0.5); }
        break;
      }
    }
    if (t >= whole) this.end();
  }

  /** Gooit confetti op vanaf haar rechtervleugel. */
  private party(w: HenWorld, count: number): void {
    if (w.calm) return;
    const { rig, walker } = this;
    const right = { x: Math.cos(walker.yaw), z: -Math.sin(walker.yaw) };
    this.from.set(walker.x + right.x * 0.16, rig.floor + rig.air + 0.44, walker.z + right.z * 0.16);
    this.confetti.toss(count, this.from, [-right.x * 0.5 - Math.sin(walker.yaw) * 0.5, 3.1, -right.z * 0.5 - Math.cos(walker.yaw) * 0.5], 1.25);
    this.say(w, 'confetti');
  }

  // --- In de kooi en onderweg ---

  protected override inCage(w: HenWorld): void {
    if (this.airborne) return void this.walker.stop(w.dt);
    if (this.act) return this.perform(w);
    this.rest -= w.dt;
    if (this.clock > 3 && this.rest <= 0) {
      if (gapTo(this.walker, this.inside) > 0.05) return void this.walker.go([{ ...this.inside }], w.dt, 0.4);
      const guest = this.nearest(w, 4.5);
      this.host = guest;
      const act: Act = this.crown.isCrooked ? 'kroon' : guest && this.turns % 2 ? 'zwaai' : 'poets';
      this.turns++;
      this.begin(act);
      return;
    }
    super.inCage(w);
  }

  protected override travel(w: HenWorld, path: Spot[], pace: number): boolean {
    this.proud(w);
    // Door het deurtje bukt ze, anders stoot ze haar kroon.
    if (this.inLane && this.where !== 'start') Object.assign(this.rig.pose, { nod: 0.42, bow: 0.12, lift: -0.012, look: 0 });
    if (this.where !== 'heen' || this.inLane) return super.travel(w, path, pace);
    if (this.todo.length > 0 || this.taps) {
      this.openNext(w);
      return false;
    }
    if (this.strays) this.path = route(this.walker, this.spot, w.map);
    this.strays = false;
    return super.travel(w, this.path, pace);
  }

  protected override become(where: typeof this.where): void {
    super.become(where);
    this.act = null;
    this.host = null;
    this.taps = null;
    this.strays = this.todo.length > 0;
    this.rest = where === 'kooi' ? 3.5 : 0.3;
    // Eenmaal op het kistje begint ze met confetti.
    if (where === 'start') this.turns = 0;
  }

  // --- Kleine dingen ---

  protected override cheer(w: HenWorld, left: number): void {
    const { pose } = this.rig;
    this.act = null;
    if (this.once('feest', 1.6)) this.party(w, 34);
    const pump = w.calm ? 0 : Math.sin(left * 26) * 0.16;
    const on = smooth(0, 0.25, left);
    Object.assign(pose, { open: 0.95 * on, flapL: (1.05 + pump) * on, reachL: 0.2 * on, flapR: (0.75 - pump) * on, reachR: 0.2 * on, nod: -0.38 * on, lift: 0.012 * on });
    if (!w.calm && !this.airborne && left > 0.4) this.jump(0.85);
  }

  protected override tellDown(w: HenWorld): void {
    // Bij elke tel een proost.
    this.say(w, 'tel');
    this.toast = 1;
    this.rig.kick('nod', 6);
    this.rig.kick('squash', 3);
  }

  override startle(w: HenWorld, from: Spot): void {
    if (this.fright > 0.3 || this.where === 'kooi') return;
    this.act = null;
    super.startle(w, from);
    this.crown.knock(1.25, this.random() < 0.5 ? 0.42 : -0.42, 0.1);
    this.rest = 0.7;
  }

  override rattled(w: HenWorld, strength: number): void {
    super.rattled(w, strength);
    if (!w.calm && this.where === 'kooi') this.crown.knock(0.3 * strength, 0.1);
  }

  protected override land(w: HenWorld, speed: number): void {
    super.land(w, speed);
    if (speed > 0.6) this.crown.knock(speed * 0.35, this.crown.isCrooked ? 0.4 : 0.07);
  }

  // --- Elk beeld ---

  override settle(w: HenWorld, chosen: boolean): void {
    Object.assign(this, { act: null, host: null, toast: 0, rest: 1 + this.random(), todo: [], taps: null, strays: false });
    this.crate.settle(chosen);
    this.confetti.clear();
    this.crown.settle();
    this.cup.settle();
    this.cape.settle();
    super.settle(w, chosen);
    this.drape(w);
  }

  /** Het kistje telt mee als grond, dus ze wipt er vanzelf op en af. */
  protected override floorAt(w: HenWorld, at: Spot): number {
    return super.floorAt(w, at) + this.crate.topAt(at);
  }

  protected override place(w: HenWorld): void {
    super.place(w);
    const { pose } = this.rig;
    // Onder de mantel ligt haar staart plat.
    pose.tail = -0.85;
    if (this.toast > 0) {
      this.toast = Math.max(0, this.toast - w.dt / 0.62);
      const up = Math.sin(clamp(this.toast) ** 1.7 * Math.PI);
      Object.assign(pose, { open: Math.max(pose.open, 0.95 * smooth(0, 0.25, this.toast)), flapL: 1.05 * up, reachL: 0.45 * up, nod: -0.25 * up });
    }
  }

  protected override always(w: HenWorld): void {
    if (this.act !== 'poets') this.cup.tilt.side *= Math.exp(-w.dt * 8);
    // Het kistje staat er pas als ze eraan komt, en verdwijnt als ze er weer af is.
    const near = gapTo(this.walker, layout.henSpot);
    const isHere = this.where === 'start' || (this.where === 'heen' && this.todo.length === 0);
    this.crate.update(w, isHere ? near < 1.6 : this.where !== 'kooi' && near < 0.5);
    this.crown.update(w.dt);
    this.confetti.update(w);
  }

  override update(w: HenWorld, chosen: boolean): void {
    super.update(w, chosen);
    this.drape(w);
  }

  /** Beker en mantel hangen aan waar ze nu echt staat, dus die komen als laatste. */
  private drape(w: HenWorld): void {
    const open = clamp(this.rig.now.open);
    const [a, b] = [CUP.shut, CUP.open];
    this.cup.update(w, this.walker.yaw, [lerp(a[0], b[0], open), lerp(a[1], b[1], open), lerp(a[2], b[2], open)]);
    this.cape.update(w, this.where === 'kooi' ? this.cage : null);
  }
}
