import { GRAVITY, wrapAngle } from '../../sim/pigeon';
import { clamp, lerp, smooth } from '../animals/flesh';
import { GameHen } from './hen';
import { gapTo, type Spot } from '../../sim/walker';
import { Headband, Touch } from './parkourGear';
import { isClear } from './route';
import type { Heed } from './uproar';
import type { CageDoor, HenWorld } from './world';

/** Kunstjes op de grond. Haar laagste punt raakt daarbij altijd de grond, zie `Touch`. */
type Act = 'kopstand' | 'koprol' | 'radslag' | 'omhoog' | 'terugrol';
/** Kunstjes in de lucht. */
interface Flip {
  /** Zoveel draait ze voorover in deze sprong, in radialen, en om haar as. */
  over: number;
  whirl: number;
  time: number;
  total: number;
  /** Staat ze na de landing op haar kop? */
  onHead: boolean;
}

/** Zo ver voorover staat ze op haar kop: dan zit haar lijf recht boven haar kruin. */
const UPSIDE = 2.72;
const FULL = Math.PI * 2;
/** Zo hoog springt ze voor een salto. */
const LEAP = 2.55;
/** Wat ze bij Start doet, op volgorde. Tussendoor staat ze even gewoon. */
const SHOW = ['kopstand', 'salto', 'radslag', 'kopstand', 'koprol', 'salto-kop'] as const;
/** Zo ver naar opzij neemt ze een aanloop. */
const RUNUP = 1.75;
/** Zoveel meter trekt ze in haar kooi haar poten bij als ze van haar kop komt. */
const KEEP = 0.045;

/** Van 0 naar 1: rustig op gang, dan doorzetten. */
const ease = (t: number) => { const u = clamp(t); return u * u * (3 - 2 * u); };

export class ParkourHen extends GameHen {
  protected override readonly pace = { out: 1.9, home: 2.1, ahead: 2.3 };
  private readonly band: Headband;
  private readonly touch: Touch;
  private act: Act | null = null;
  /** Zo lang is ze met dit kunstje bezig, en vanaf welke hoek ze eraan begon. */
  private beat = 0;
  private from = 0;
  /** Zoveel seconden blijft ze op haar kop staan. */
  private stays = 4;
  private flip: Flip | null = null;
  private driven = false;
  private turns = 0;
  private rest = 1.2;
  /** De aanloop: eerst ernaartoe, dan rennen. */
  private run: { stage: 'heen' | 'keer' | 'ren' | 'uit'; from: Spot; onHead: boolean } | null = null;
  /** Zo diep zit ze nog in haar landing. */
  private sunk = 0;
  private flipped = false;
  /** Hoe ver ze is met haar draai op haar kop, en hoe ver haar poten nog open staan van de laatste tel. */
  private cheers = 0;
  private snip = 0;
  private side = 1;

  constructor(door: CageDoor) {
    super('parkour', 'speckled', door);
    this.band = new Headband(this.rig);
    this.touch = new Touch(this.rig);
  }

  /** Ligt, rolt of staat ze op haar kop? */
  private get isDown(): boolean {
    return this.act !== null;
  }

  // --- Kunstjes op de grond ---

  private keep = KEEP;

  private begin(act: Act, from = 0): void {
    [this.act, this.beat, this.from, this.driven] = [act, 0, from, true];
    this.rig.whirl = wrapAngle(this.rig.whirl);
    this.cheers = 0;
    this.touch.release();
  }

  private end(): void {
    this.act = null;
    this.rig.tip = this.rig.roll = this.rig.whirl = 0;
    this.cheers = this.snip = 0;
    this.touch.release();
    this.rest = 0.9 + this.random() * 1.8;
  }

  /** Eén beeld van het kunstje waar ze mee bezig is. Geeft true terug zolang het duurt. */
  private perform(w: HenWorld): boolean {
    if (!this.act) return false;
    this.driven = true;
    const { rig, walker } = this;
    walker.speed = walker.turning = 0;
    this.beat += w.dt;
    const t = this.beat;
    switch (this.act) {
      case 'kopstand': {
        const ready = this.from > 0 ? 0 : 0.42;
        const up = 0.62;
        rig.tip = this.from > 0 ? lerp(this.from, UPSIDE, ease(t / 0.3)) : UPSIDE * ease((t - ready) / up);
        const stands = t - (this.from > 0 ? 0.1 : ready + up * 0.7);
        if (stands < 0) this.crouch(clamp(t / ready) * (1 - ease((t - ready) / (up * 0.6))));
        if (t > ready && stands < 0) {
          // Eén poot zwaait omhoog, de andere zet af.
          const push = Math.sin(clamp((t - ready) / up) * Math.PI);
          Object.assign(rig.pose, { kickL: -0.06 * push, liftL: 0.05 * push, open: 0.85, flapL: 0.35, flapR: 0.35 });
        }
        if (stands >= 0) this.balance(w, stands);
        if (stands >= 0 && stands < w.dt && this.from === 0) this.say(w, 'hup', 0.5);
        if (stands > this.stays) {
          this.begin(this.random() < 0.35 && this.where === 'start' && !w.calm && this.hasRoom(w, 0, 0.8) ? 'terugrol' : 'omhoog', rig.tip);
        }
        return true;
      }
      case 'omhoog': {
        // Ze laat zich terugvallen op haar poten, en de landing veert door.
        const share = clamp(t / (0.2 + this.from * 0.13));
        rig.tip = this.from * (1 - share * share * (1.6 - 0.6 * share));
        rig.whirl *= 1 - share;
        Object.assign(rig.pose, { open: 0.8 * (1 - share), flapL: 0.4, flapR: 0.4, bow: 0.35 * share, tuck: 0.6 * Math.sin(share * Math.PI) });
        if (this.where === 'kooi') {
          // Ze valt iets verder terug dan waar ze begon. In haar kooi trekt ze haar poten daarom een stukje bij.
          const far = (share - clamp((t - w.dt) / (0.2 + this.from * 0.13))) * this.keep;
          this.touch.slide(-Math.sin(walker.yaw) * far, -Math.cos(walker.yaw) * far);
        }
        if (share < 1) return true;
        this.recoverFrom(w, 1.5);
        return false;
      }
      case 'terugrol': {
        // Voorover verder: over haar nek en haar rug, en dan op haar poten.
        const share = clamp(t / 0.62);
        rig.tip = lerp(this.from, FULL, share * share * (1.5 - 0.5 * share));
        rig.whirl *= 1 - share;
        this.ball(Math.sin(share * Math.PI) ** 0.5);
        if (share < 1) return true;
        this.recoverFrom(w, 1.2);
        return false;
      }
      case 'koprol': {
        const ready = 0.34;
        const share = clamp((t - ready) / 0.86);
        this.crouch(ease(t / ready) * (1 - share));
        rig.tip = FULL * (share * 0.45 + ease(share) * 0.55);
        this.ball(smooth(0, 0.18, share) * smooth(1, 0.86, share));
        if (share < 1) return true;
        this.recoverFrom(w, 1);
        return false;
      }
      case 'radslag': {
        const ready = 0.36;
        const share = clamp((t - ready) / 0.92);
        const wide = ease(t / ready) * smooth(1, 0.9, share);
        rig.roll = this.from * FULL * (share * 0.5 + ease(share) * 0.5);
        // Vleugels en poten zijn de spaken van het wiel.
        const spread = Math.sin(share * Math.PI);
        Object.assign(rig.pose, { open: wide, flapL: 0.75 * wide, flapR: 0.75 * wide, lift: -0.028 * wide * (1 - spread), lean: this.from * -0.24 * wide * (1 - spread), liftL: 0.012 * spread, liftR: 0.012 * spread, look: this.from * -0.7 * wide * (1 - spread), tail: 0.3 * wide });
        if (share > 0 && this.once('rad', 1)) this.say(w, 'zoef', 0.6);
        if (share < 1) return true;
        this.recoverFrom(w, 0.8);
        return false;
      }
    }
  }

  /** Weer op haar poten, met een landing van deze snelheid. */
  private recoverFrom(w: HenWorld, speed: number): void {
    this.end();
    this.land(w, speed);
    this.sunk = 0.35;
  }

  /** Door haar poten, met haar kop naar de grond. */
  private crouch(deep: number): void {
    Object.assign(this.rig.pose, { lift: -0.045 * deep, bow: 0.85 * deep, nod: 0.75 * deep, open: 0.7 * deep, flapL: 0.1 * deep, flapR: 0.1 * deep, tail: 0.2 * deep });
  }

  /** Helemaal opgerold. */
  private ball(tight: number): void {
    const { pose } = this.rig;
    Object.assign(pose, { tuck: tight, nod: Math.max(pose.nod, 1.25 * tight), bow: Math.max(pose.bow, 0.3 * tight), open: 0.12 * tight, flapL: -0.1 * tight, flapR: -0.1 * tight, tail: 0.5 * tight, liftL: 0.03 * tight, liftR: 0.03 * tight });
  }

  /** In evenwicht op haar kop: vleugels als steun, en poten die telkens net op tijd bijsturen. */
  private balance(w: HenWorld, stands: number): void {
    const { rig } = this;
    // Eerst flink wiebelen, dan heeft ze het te pakken, en af en toe gaat het bijna mis. In haar kooi is daar geen ruimte voor.
    const almost = w.calm || this.where === 'kooi' ? 0 : Math.max(0, Math.sin(stands * 1.15 - 0.6)) ** 6;
    const wild = (w.calm || this.where === 'kooi' ? 0.25 : 0.45) + Math.exp(-stands * 1.6) * 0.7 + almost * 1.7;
    const [sway, lean] = [Math.sin(w.time * 4.3) * 0.6 + Math.sin(w.time * 7.1 + 1) * 0.4, Math.sin(w.time * 3.7 + 2) * 0.6 + Math.sin(w.time * 6.3) * 0.4];
    rig.tip += sway * 0.1 * wild;
    rig.roll = lean * 0.17 * wild;
    // De poten zwaaien de andere kant op dan ze valt.
    const paddle = Math.sin(w.time * 9.5) * almost;
    Object.assign(rig.pose, {
      open: 0.95, flapL: 0.5 + lean * 0.13 * wild, flapR: 0.5 - lean * 0.13 * wild, reachL: 0.22, reachR: 0.22,
      kickL: 0.02 + sway * 0.06 * wild + paddle * 0.06, kickR: -0.02 + sway * 0.06 * wild - paddle * 0.06, liftL: 0.012 + Math.max(0, lean) * 0.03 * wild, liftR: 0.012 + Math.max(0, -lean) * 0.03 * wild,
      bow: -0.12, nod: -0.1, look: Math.sin(w.time * 0.8) * 0.35, twist: Math.sin(w.time * 1.3) * 0.05, tail: -0.25 - sway * 0.1,
    });
    if (this.cheers > 0) {
      const spread = Math.sin(clamp(this.cheers) * Math.PI) ** 0.5;
      rig.whirl = FULL * ease(this.cheers / 0.92);
      rig.roll *= 1 - spread;
      Object.assign(rig.pose, { kickL: 0.1 * spread, kickR: -0.1 * spread, liftL: 0.03 * (1 - spread), liftR: 0.03 * (1 - spread) });
      if (this.cheering <= 0) this.cheers = rig.whirl = 0;
    }
    this.snip = Math.max(0, this.snip - w.dt / 0.55);
    if (this.snip > 0) {
      const wide = Math.sin(this.snip ** 1.6 * Math.PI);
      rig.pose.kickL += this.side * 0.11 * wide;
      rig.pose.kickR -= this.side * 0.11 * wide;
      rig.roll += this.side * 0.16 * wide;
    }
  }

  // --- Kunstjes in de lucht ---

  /** Zet af voor een sprong waarin ze omdraait. */
  private somersault(w: HenWorld, speed: number, over: number, onHead = false, whirl = 0): void {
    this.jump(speed);
    // Op haar kop komt ze iets eerder neer dan op haar poten.
    this.flip = { over, whirl, onHead, time: 0, total: (speed + Math.sqrt(Math.max(0, speed ** 2 - 2 * GRAVITY * (onHead ? 0.035 : 0)))) / GRAVITY };
    this.say(w, 'hup');
    this.say(w, 'zoef', 0.8);
  }

  private airbornePose(w: HenWorld): void {
    const { rig, flip } = this;
    if (!flip) return;
    flip.time += w.dt;
    const share = clamp(flip.time / flip.total);
    // Uitgestrekt draait ze langzaam, opgerold snel.
    const spin = share - Math.sin(share * FULL) * 0.095;
    rig.tip = flip.over * spin;
    rig.whirl = flip.whirl * spin;
    const tight = smooth(0.04, 0.24, share) * smooth(flip.onHead ? 0.7 : 0.98, flip.onHead ? 0.5 : 0.72, share);
    const reach = smooth(0.66, 0.95, share);
    const arms = Math.max(1 - smooth(0, 0.2, share), reach);
    const turned = flip.over ? tight : 0;
    Object.assign(rig.pose, {
      tuck: Math.max(turned, 0.4 * tight), nod: 0.95 * turned - 0.15 * arms, bow: 0.42 * turned, open: 0.9 * arms + 0.1, flapL: 0.65 * arms - 0.25 * turned, flapR: 0.65 * arms - 0.25 * turned,
      tail: 0.35 * turned, liftL: 0.03 * turned, liftR: 0.03 * turned, kickL: reach * 0.02, kickR: reach * 0.02, lift: 0,
    });
  }

  protected override land(w: HenWorld, speed: number): void {
    const { flip, rig } = this;
    super.land(w, speed);
    this.flip = null;
    rig.whirl = 0;
    this.sunk = clamp(speed / 2.6) * 0.55;
    if (flip?.onHead) {
      rig.kick('squash', speed * 3);
      this.say(w, 'kop-bonk');
      this.stays = 1.6 + this.random() * 1.2;
      this.begin('kopstand', rig.tip);
    } else rig.tip = 0;
  }

  // --- Bij Start ---

  protected override atStart(w: HenWorld): void {
    if (this.perform(w)) return;
    if (this.run) return this.runup(w);
    if (this.airborne) return void this.walker.stop(w.dt * 0.3);
    if (this.sunk > 0) return void this.walker.stop(w.dt);
    if (!this.settled(w)) return;
    this.limber(w);
    this.rest -= w.dt;
    if (this.rest > 0 || this.cheering > 0 || w.count !== null) return;
    const next = w.calm ? 'kopstand' : SHOW[this.turns % SHOW.length]!;
    this.turns++;
    switch (next) {
      case 'kopstand':
        if (!this.hasRoom(w, 0, 0.6)) return void (this.rest = 0.5);
        this.stays = 4.5 + this.random() * 3.5;
        return this.begin('kopstand');
      case 'koprol':
        return this.hasRoom(w, 0, 1.3) ? this.begin('koprol') : void (this.rest = 0.5);
      case 'radslag':
        // Naar haar rechterkant, het open gras op.
        return this.hasRoom(w, 1.7, 0) ? this.begin('radslag', 1) : void (this.rest = 0.5);
      default: {
        const from = { x: this.spot.x - RUNUP, z: this.spot.z + 0.28 };
        if (!isClear(this.walker, from, w.map) || !this.isEmpty(w, from)) return void (this.rest = 0.5);
        this.run = { stage: 'heen', from, onHead: next === 'salto-kop' };
        this.path = [{ ...from }];
      }
    }
  }

  /** Is er niemand in de buurt van de lijn van haar naar deze plek? */
  private isEmpty(w: HenWorld, to: Spot): boolean {
    const [dx, dz] = [to.x - this.walker.x, to.z - this.walker.z];
    const far = Math.hypot(dx, dz);
    return [...w.guests, ...w.others].every(({ x, z }) => {
      const along = clamp(((x - this.walker.x) * dx + (z - this.walker.z) * dz) / far ** 2);
      return Math.hypot(this.walker.x + dx * along - x, this.walker.z + dz * along - z) > 0.42;
    });
  }

  /** Kan ze zo ver naar rechts en naar voren omrollen zonder iets of iemand te raken? */
  private hasRoom(w: HenWorld, right: number, front: number): boolean {
    const { x, z, yaw } = this.walker;
    const to = { x: x + Math.cos(yaw) * right - Math.sin(yaw) * front, z: z - Math.sin(yaw) * right - Math.cos(yaw) * front };
    return isClear(this.walker, to, w.map, 0.24) && this.isEmpty(w, to);
  }

  /** Aanloop, afzet, salto en uitlopen. */
  private runup(w: HenWorld): void {
    const { walker, spot, rig } = this;
    const run = this.run!;
    switch (run.stage) {
      case 'heen':
        if (this.travel(w, this.path, 1.15)) run.stage = 'keer';
        return;
      case 'keer': {
        // Ze kijkt de baan af, schraapt met een poot en gaat.
        const ready = walker.face(Math.atan2(walker.x - spot.x, walker.z - spot.z), w.dt);
        this.crouch(0.18);
        if (!ready) return;
        if (this.once('schraap', 5)) this.beat = 0;
        this.beat += w.dt;
        rig.pose.kickR = Math.sin(this.beat * 13) * 0.035;
        rig.pose.liftR = Math.max(0, Math.cos(this.beat * 13)) * 0.02;
        if (this.beat < 0.75) return;
        run.stage = 'ren';
        this.path = [{ x: spot.x + 0.05, z: spot.z - 0.01 }];
        return;
      }
      case 'ren': {
        if (!this.isEmpty(w, spot)) {
          // Er stapt iemand in de baan. Dan maar niet.
          this.run = null;
          return void walker.stop(w.dt);
        }
        this.travel(w, this.path, 1.9);
        const left = gapTo(walker, spot);
        // Vlak voor de afzet zakt ze in.
        if (left < 1.2 && walker.speed > 1.2) this.crouch(0.32);
        if (left > 1.02 || walker.speed < 1.2) return;
        this.somersault(w, LEAP, run.onHead ? UPSIDE - 0.1 : FULL, run.onHead);
        run.stage = 'uit';
        return;
      }
      case 'uit':
        // In de lucht houdt ze haar vaart; daarna loopt ze uit.
        if (this.airborne) return this.glide(w.dt);
        if (!walker.stop(w.dt * (this.sunk > 0 ? 0.6 : 1))) return;
        this.path = [];
        this.run = null;
        this.rest = 1.4;
    }
  }

  /** Vliegt door op dezelfde snelheid. */
  private glide(dt: number): void {
    const { walker } = this;
    walker.x -= Math.sin(walker.yaw) * walker.speed * dt;
    walker.z -= Math.cos(walker.yaw) * walker.speed * dt;
  }

  /** Losmaken tussen de kunstjes door: schudden, rekken, een poot strekken. */
  private limber(w: HenWorld): void {
    const { pose } = this.rig;
    const guest = this.nearest(w, 3);
    if (guest) this.gaze(guest.x, guest.y + 0.3, guest.z);
    else pose.look = Math.sin(w.time * 0.9) * 0.5;
    const beat = this.rest * 7;
    if (Math.floor(this.turns / 2) % 2) Object.assign(pose, { open: 0.55, flapL: Math.sin(beat) * 0.35, flapR: -Math.sin(beat) * 0.35, lean: Math.sin(beat) * 0.12, aside: Math.sin(beat) * 0.012 });
    else Object.assign(pose, { lift: 0.008 + Math.abs(Math.sin(beat)) * 0.01, cock: Math.sin(beat * 0.5) * 0.25 });
  }

  // --- In de kooi en onderweg ---

  protected override inCage(w: HenWorld): void {
    if (this.perform(w)) return;
    if (this.airborne) return void this.walker.stop(w.dt);
    if (this.sunk > 0) return;
    this.rest -= w.dt;
    if (this.rest > 0 || this.clock < 3) return super.inCage(w);
    // Voor een kopstand heeft ze ruimte voor zich nodig. Ze begint dus vooraan met haar rug naar het deurtje: zo blijft ze daar vrij
    // van, en op haar kop kijkt ze de tuin in.
    const front = this.local(0, 0.165);
    if (!this.walker.go([front], w.dt, 0.4)) return;
    if (!this.walker.face(wrapAngle(this.inside.yaw + Math.PI), w.dt)) return;
    if (!w.calm && this.turns++ % 3 === 2) this.somersault(w, 1.35, 0, false, FULL);
    else {
      this.stays = 5 + this.random() * 5;
      // Stond ze al iets te dicht bij het deurtje, dan haalt ze dat meteen in.
      const { x, z, yaw } = this.walker;
      this.keep = KEEP - Math.sin(yaw) * (front.x - x) - Math.cos(yaw) * (front.z - z);
      this.begin('kopstand');
    }
    this.rest = 4 + this.random() * 5;
  }

  protected override travel(w: HenWorld, path: Spot[], pace: number): boolean {
    // Eerst overeind, dan pas lopen.
    if (this.isDown || (this.sunk > 0.2 && this.walker.speed < 0.1)) return false;
    if (this.flip && this.airborne) {
      this.glide(w.dt);
      return false;
    }
    const done = super.travel(w, path, pace);
    // Onderweg een salto, als de weg recht en vrij is.
    if (this.where === 'heen' && !this.flipped && !w.calm && !this.inLane && !this.airborne && path.length === 1 && this.walker.speed > 1.45 && this.y === 0) {
      const left = gapTo(this.walker, path[0]!);
      if (left > 0.8 && left < 1.4 && Math.abs(wrapAngle(Math.atan2(this.walker.x - path[0]!.x, this.walker.z - path[0]!.z) - this.walker.yaw)) < 0.12) {
        this.flipped = true;
        this.somersault(w, 2.25, FULL);
      }
    }
    return done;
  }

  protected override become(where: typeof this.where): void {
    super.become(where);
    this.run = null;
    if (where !== 'start') this.flipped = false;
    if (where === 'kooi') this.rest = 3;
    if (where === 'start') this.rest = 0.7;
  }

  // --- Kleine dingen ---

  protected override cheer(w: HenWorld, left: number): void {
    if (this.isDown) {
      if (this.act !== 'kopstand' || this.rig.tip < 2.4 || w.calm) return;
      // Een hele draai op haar kruin, met haar poten wijd.
      this.cheers = clamp(1 - left);
      this.stays = Math.max(this.stays, this.beat + 0.6);
      return;
    }
    if (this.run || this.flip) return;
    if (this.where === 'start' && !w.calm && !this.airborne && this.sunk <= 0 && this.once('achterover', 1.6)) return this.somersault(w, 2.35, -FULL);
    if (!this.flip) super.cheer(w, Math.min(left, 0.3));
  }

  protected override tellDown(w: HenWorld, count: number): void {
    if (this.isDown) {
      this.say(w, 'tel');
      // Haar poten knippen bij elke seconde open en weer dicht.
      this.snip = 1;
      this.side = -this.side;
      return;
    }
    if (this.airborne) return this.say(w, 'tel');
    super.tellDown(w, count);
  }

  override startle(w: HenWorld, from: Spot): void {
    if (this.fright > 0.3 || this.where === 'kooi') return;
    if (this.isDown) {
      // Om! Ze klapt van haar kop terug op haar poten.
      this.fright = 0.6;
      this.say(w, 'schrik');
      if (this.act !== 'omhoog') this.begin('omhoog', wrapAngle(this.rig.tip) < 0 ? UPSIDE : Math.min(this.rig.tip, Math.PI));
      this.rig.roll = 0;
      return;
    }
    if (this.flip) return void this.say(w, 'schrik');
    this.run = null;
    super.startle(w, from);
  }

  /** Op haar kop schrikt ze met haar poten. */
  override rattled(w: HenWorld, strength: number): void {
    if (!this.isDown) return super.rattled(w, strength);
    [this.snip, this.side] = [1, -this.side];
    this.rig.kick('squash', 3 * strength);
  }

  /** Op haar kop, of halverwege een salto, maakt ze eerst af waar ze mee bezig is. */
  protected override heed(w: HenWorld, heeds: Heed): void {
    if (this.isDown || this.airborne || this.sunk > 0) return this.inCage(w);
    super.heed(w, heeds);
  }

  protected override scared(w: HenWorld, left: number): void {
    if (!this.isDown && !this.flip) super.scared(w, left);
  }

  // --- Elk beeld ---

  override settle(w: HenWorld, chosen: boolean): void {
    Object.assign(this, { act: null, flip: null, run: null, sunk: 0, rest: 1 + this.random() * 2, flipped: true });
    Object.assign(this.rig, { tip: 0, roll: 0, whirl: 0 });
    super.settle(w, chosen);
  }

  protected override place(w: HenWorld): void {
    const { rig } = this;
    // Moest ze ineens weg terwijl ze op haar kop stond? Dan komt ze eerst overeind.
    if (this.act && !this.driven) {
      if (rig.tip < 0.3 && this.act !== 'radslag') this.end();
      else if (this.act === 'kopstand') this.begin('omhoog', rig.tip);
      this.perform(w);
    }
    this.driven = false;
    rig.walks = !this.isDown;
    super.place(w);
    this.airbornePose(w);
    if (this.sunk > 0) {
      // Een landing gaat door haar knieën, en komt dan pas omhoog.
      this.sunk -= w.dt;
      const deep = clamp(this.sunk / 0.4) ** 0.7;
      Object.assign(rig.pose, { lift: -0.05 * deep, bow: Math.max(rig.pose.bow, 0.3 * deep), open: Math.max(rig.pose.open, 0.75 * deep), flapL: 0.4 * deep, flapR: 0.4 * deep });
    }
  }

  override update(w: HenWorld, chosen: boolean): void {
    super.update(w, chosen);
    if (this.isDown && w.dt > 0) {
      const { rig, walker } = this;
      const { x, y, z } = this.touch.hold(rig.floor, this.act === 'radslag');
      rig.stand.position.x += x;
      rig.stand.position.y += y;
      rig.stand.position.z += z;
      [walker.x, walker.z, rig.x, rig.z] = [walker.x + x, walker.z + z, rig.x + x, rig.z + z];
      rig.air = Math.max(0, rig.air + y);
      rig.stand.updateMatrixWorld(true);
    }
    this.band.update(w.dt, w.time);
  }
}
