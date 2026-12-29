import * as THREE from 'three';
import { CAGE } from '../../maps/layout';
import { wrapAngle } from '../../sim/pigeon';
import { clamp, lerp, smooth } from '../animals/flesh';
import { brow, glove, headband, plaster, punchBag, shorts, stars } from './ffaGear';
import { GameHen } from './hen';
import { gapTo, headingTo, type Spot } from '../../sim/walker';
import { MIDDLE } from './rig';
import { isFree } from './route';
import type { CageDoor, HenWorld } from './world';

/** Links en rechts, zoals overal bij de kippen. */
type Hand = 0 | 1;
type Blow = 'jab' | 'cross' | 'hoek' | 'opstoot' | 'zwaai';

/** De stand van één arm: vleugel open, omhoog en naar voren, hoeveel langer hij uitrekt, en waar de vuist heen wijst. */
interface Arm { open: number; flap: number; reach: number; stretch: number; pitch: number; inward: number }
const arm = (open: number, flap: number, reach: number, stretch: number, pitch: number, inward = 0): Arm => ({ open, flap, reach, stretch, pitch, inward });

/** Hoog voor haar kop, los hangend langs haar lijf, en juichend in de lucht. */
const GUARD = arm(0.45, 0.86, 1.08, 0, 0.8, 0.15);
const LOOSE = arm(0.2, -0.05, 0.35, 0, -0.75);
const NARROW = arm(0.3, 0.5, 1.25, 0, 0.6, 0.2);
const HIGH = arm(0.7, 1.35, 0.35, 0.1, 1.45);
const HIDING = arm(0.5, 1.12, 1.45, 0, 1.2, 0.3);

/** Een stoot: uithalen, raken en terug, en wat haar lijf daarbij doet. `twist` draait naar de kant van de stoot. */
interface Punch { wind: Arm; hit: Arm; times: readonly [number, number, number]; twist: readonly [number, number]; ahead: number; bow: number; low: number; strength: number }
const PUNCHES: Record<Blow, Punch> = {
  jab: { wind: arm(0.4, 0.8, 0.8, 0, 0.5), hit: arm(1, 0.36, 1.46, 0.42, 0), times: [0.07, 0.13, 0.14], twist: [-0.14, 0.42], ahead: 0.036, bow: 0.08, low: 0.008, strength: 0.5 },
  cross: { wind: arm(0.4, 0.7, 0.5, 0, 0.3), hit: arm(1, 0.36, 1.62, 0.42, 0), times: [0.12, 0.16, 0.2], twist: [-0.32, 0.72], ahead: 0.05, bow: 0.16, low: 0.016, strength: 0.8 },
  hoek: { wind: arm(0.9, 0.25, 0.15, 0, 0, 0.3), hit: arm(0.95, 0.42, 1.95, 0.1, 0, 1.1), times: [0.14, 0.16, 0.22], twist: [-0.45, 0.85], ahead: 0.02, bow: 0.08, low: 0.018, strength: 0.8 },
  opstoot: { wind: arm(0.5, -0.5, 1.0, 0, -0.3), hit: arm(0.85, 1.25, 1.35, 0.15, 1.4), times: [0.18, 0.15, 0.24], twist: [-0.35, 0.5], ahead: 0.03, bow: -0.16, low: 0.04, strength: 0.9 },
  zwaai: { wind: arm(1, 0.15, -0.55, 0.1, 0.1, -0.4), hit: arm(1, 0.35, 1.9, 0.25, 0, 0.9), times: [0.42, 0.18, 0.42], twist: [-0.85, 1.05], ahead: 0.05, bow: 0.14, low: 0.035, strength: 1 },
};
const lengthOf = (blow: Blow) => PUNCHES[blow].times.reduce((sum, time) => sum + time, 0);

/** Wat ze achter elkaar slaat. */
const SERIES: readonly (readonly (readonly [Blow, Hand])[])[] = [
  [['jab', 0], ['jab', 0]],
  [['jab', 0], ['cross', 1]],
  [['jab', 0], ['jab', 0], ['cross', 1]],
  [['jab', 0], ['cross', 1], ['hoek', 0]],
  [['hoek', 0], ['cross', 1], ['opstoot', 0], ['cross', 1]],
  [['cross', 1], ['hoek', 0], ['opstoot', 1]],
];

type Act = 'dansen' | 'links' | 'serie' | 'zwaaien' | 'duiken' | 'pasjes' | 'uitblazen' | 'neus' | 'omver' | 'zelf';
/** Hoe vaak ze wat kiest. Omvallen heeft een eigen klok. */
const CHOOSE: readonly (readonly [Act, number])[] = [['links', 3], ['serie', 4], ['zwaaien', 1.4], ['duiken', 2.4], ['pasjes', 1.4], ['neus', 1]];

/** Zo ligt ze: zo ver gedraaid, en met haar midden zo hoog boven het gras. */
const LYING = { back: -1.36, front: 1.3, height: 0.118 } as const;
const { sin, cos, PI, abs, max, min, exp } = Math;
/** Van 0 tot 1 in deze tijd, vloeiend. */
const over = (t: number, from: number, lasts: number) => smooth(from, from + lasts, t);

/**
 * Free for All: een zwarte bokskip. Ze schaduwbokst naast Start, danst op haar poten en slaat soms zo hard dat ze zelf omvalt.
 */
export class BoxerHen extends GameHen {
  private readonly gloves = [glove(-1), glove(1)] as const;
  private readonly arms: [Arm, Arm] = [{ ...LOOSE }, { ...LOOSE }];
  private readonly wanted: [Arm, Arm] = [LOOSE, LOOSE];
  private readonly brows = [brow(-1), brow(1)] as const;
  private readonly stars: THREE.Group;
  private readonly bag = punchBag();
  /** De uitslag van de bokszak langs x en z, en hoe snel hij zwaait. */
  private readonly swing = { x: 0, z: 0, vx: 0, vz: 0 };
  private act: Act = 'dansen';
  private t = 0;
  private lasts = 1;
  private series: readonly (readonly [Blow, Hand])[] = SERIES[0]!;
  private beat = 0;
  private bounce = 0;
  /** Hoeveel ze nog slaat voor ze even uitblaast, en over hoeveel seconden ze weer eens omvalt. */
  private breath = 6;
  private topples = 16;
  /** Hoe ver ze omgevallen is, en hoe ver ze om haar as gedraaid is. */
  private fall = 0;
  private spin = 0;
  private dizzy = 0;
  /** Snelheid opzij en naar voren tijdens het voetenwerk, en waar ze heen wil. */
  private vx = 0;
  private vz = 0;
  private goal: Spot = { x: 0, z: 0 };
  private struck = -1;
  private counting = 0;
  private counted: Hand = 0;
  private flick = 0;

  constructor(door: CageDoor) {
    super('ffa', 'black', door);
    const { rig } = this;
    rig.hold('L', this.gloves[0]);
    rig.hold('R', this.gloves[1]);
    rig.wear('head', headband('#b85468'));
    for (const one of this.brows) rig.wear('head', one);
    const patch = plaster();
    patch.position.set(0.0008, 0.4365, -0.1335);
    patch.rotation.set(0, 0.12, 0.12);
    rig.wear('head', patch);
    rig.wear('body', shorts('#b85468'));
    this.stars = stars(5);
    this.stars.visible = false;
    const { x, z } = this.local(-0.2, -0.03);
    this.bag.position.set(x, CAGE.height - 0.03, z);
    this.bag.rotation.order = 'ZXY';
    this.props.add(this.stars, this.bag);
  }

  override settle(w: HenWorld, chosen: boolean): void {
    Object.assign(this, { fall: 0, spin: 0, dizzy: 0, counting: 0, vx: 0, vz: 0, goal: { x: this.spot.x, z: this.spot.z } });
    Object.assign(this.rig, { tip: 0, whirl: 0, walks: true });
    this.begin('dansen', 0.4);
    super.settle(w, chosen);
  }

  // --- Slaan ---

  /** Dekking hoog, half opzij gedraaid, met één poot voor. `ease` is 0 als ze ontspannen staat. */
  private stance(ease = 1): void {
    const { pose } = this.rig;
    this.wanted[0] = this.wanted[1] = ease > 0.5 ? GUARD : LOOSE;
    Object.assign(pose, { twist: -0.22 * ease, look: 0.22 * ease, bow: 0.05 * ease, lift: -0.008 * ease, kickL: 0.022 * ease, kickR: -0.02 * ease });
  }

  /** Veert op haar poten. Met `hop` komt ze ook echt los van het gras. */
  private spring(w: HenWorld, pace: number, high: number): number {
    this.bounce += w.dt * pace;
    const up = sin(this.bounce * PI * 2);
    this.rig.pose.lift += up * high;
    this.rig.pose.nod += -up * high * 3;
    return up;
  }

  /** Eén stoot, `t` seconden na het begin. True als hij klaar is. */
  private punch(w: HenWorld, blow: Blow, hand: Hand, t: number, power = 1): boolean {
    const { wind, hit, times: [back, out, home], twist, ahead, bow, low, strength } = PUNCHES[blow];
    const { pose } = this.rig;
    const side = hand ? 1 : -1;
    const look = pose.look + pose.twist;
    if (t < back) {
      this.wanted[hand] = wind;
      pose.twist += side * twist[0] * power;
      pose.lift -= low * power;
      pose.ahead -= ahead * 0.5;
      pose.lean += side * 0.09 * power;
      if (blow === 'zwaai') Object.assign(pose, { aside: side * 0.03, bow: -0.05, kickL: hand ? 0.05 : -0.03, kickR: hand ? -0.03 : 0.05 });
    } else if (t < back + out) {
      this.wanted[hand] = hit;
      pose.twist += side * twist[1] * power;
      pose.ahead += ahead * power;
      pose.bow += bow * power;
      pose.lean -= side * 0.08 * power;
      pose.push += 0.012;
      // De achterste poot zet af.
      pose[hand ? 'liftR' : 'liftL'] += blow === 'jab' ? 0 : 0.012;
      pose[hand ? 'kickR' : 'kickL'] += blow === 'jab' ? 0.02 : -0.01;
    } else {
      pose.twist += side * twist[1] * power * 0.25;
      pose.ahead += ahead * 0.3;
    }
    // Haar ogen blijven op de tegenstander.
    pose.look = clamp(look - pose.twist, -1.1, 1.1);
    pose.cock = -pose.lean * 0.6;
    const code = this.beat * 10 + hand;
    if (t >= back + 0.02 && t < back + out && this.struck !== code) {
      this.struck = code;
      this.say(w, 'stoot', strength * (w.calm ? 0.6 : 1));
    }
    return t >= back + out + home;
  }

  /** De ene stoot na de andere. True als de serie op is. */
  private flurry(w: HenWorld, power = 1): boolean {
    let t = this.t;
    for (const [i, [blow, hand]] of this.series.entries()) {
      // De volgende begint al voor de vorige helemaal terug is.
      const lasts = lengthOf(blow) * (i < this.series.length - 1 ? 0.78 : 1);
      if (t < lasts) {
        this.beat = i;
        this.punch(w, blow, hand, t, power);
        return false;
      }
      t -= lasts;
    }
    return true;
  }

  // --- Bij Start ---

  private begin(act: Act, lasts: number): void {
    Object.assign(this, { act, t: 0, lasts, beat: 0, struck: -1 });
  }

  /** Kiest wat ze nu gaat doen. Tussen twee stoten danst ze altijd even. */
  private choose(w: HenWorld): void {
    if (this.act !== 'dansen') return this.begin('dansen', 0.5 + this.random() * (w.calm ? 2.4 : 1.1));
    if (!w.calm && this.topples <= 0 && gapTo(this.walker, this.spot) < 0.3) {
      this.topples = 24 + this.random() * 22;
      return this.random() < 0.55 ? this.begin('omver', 7.1) : this.begin('zelf', 6.6);
    }
    if (this.breath-- <= 0) {
      this.breath = 4 + Math.floor(this.random() * 4);
      return this.begin('uitblazen', 3.4);
    }
    const all = CHOOSE.filter(([act]) => !w.calm || !['zwaaien', 'pasjes'].includes(act));
    let at = this.random() * all.reduce((sum, [, weight]) => sum + weight, 0);
    const [act] = all.find(([, weight]) => (at -= weight) < 0) ?? all[0]!;
    this.series = act === 'serie' ? SERIES[1 + Math.floor(this.random() * (SERIES.length - 1))]! : act === 'zwaaien' ? [['zwaai', this.random() < 0.7 ? 1 : 0]] : SERIES[this.random() < 0.6 ? 0 : 1]!;
    this.begin(act, { dansen: 1, links: 9, serie: 9, zwaaien: 9, duiken: 1.7, pasjes: 1.5, uitblazen: 3.4, neus: 1.5, omver: 7, zelf: 7 }[act]);
  }

  /** Voetenwerk: ze blijft met haar snavel naar haar tegenstander en stapt opzij, naar voren en naar achteren. */
  private footwork(w: HenWorld, free: boolean): void {
    const { walker, spot } = this;
    if (free && this.once('stap', w.calm ? 3 : 0.7 + this.random() * 0.9)) {
      const [side, fore] = [(this.random() - 0.5) * (w.calm ? 0.16 : 0.5), (this.random() - 0.5) * 0.18];
      const { yaw } = spot;
      const goal = { x: spot.x + cos(yaw) * side - sin(yaw) * fore, z: spot.z - sin(yaw) * side - cos(yaw) * fore };
      this.goal = isFree(goal, w.map) ? goal : { x: spot.x, z: spot.z };
    }
    const [dx, dz] = [this.goal.x - walker.x, this.goal.z - walker.z];
    const far = Math.hypot(dx, dz) || 1;
    // Een korte aanzet en een korte rem, zoals een stap opzij gaat.
    const speed = min(w.calm ? 0.2 : 0.52, far * 5);
    const follow = 1 - exp(-w.dt * 11);
    this.vx += ((dx / far) * speed - this.vx) * follow;
    this.vz += ((dz / far) * speed - this.vz) * follow;
    walker.x += this.vx * w.dt;
    walker.z += this.vz * w.dt;
    // Haar lijf blijft een tikje achter bij de poten.
    this.rig.pose.lean += clamp((this.vx * cos(walker.yaw) - this.vz * sin(walker.yaw)) * 0.22, -0.12, 0.12);
  }

  protected override atStart(w: HenWorld): void {
    const { rig, walker } = this;
    const { pose } = rig;
    if (abs(this.fall) < 0.02 && gapTo(walker, this.spot) > 0.5) {
      this.settled(w);
      this.stance();
      this.goal = { ...this.spot };
      return;
    }
    this.path = [];
    this.t += w.dt;
    this.topples -= w.dt;
    if (this.counting > 0 || this.cheering > 0 || this.fright > 0) {
      // Eerst dit; daarna danst ze verder.
      if (this.act !== 'dansen') this.begin('dansen', 0.4);
      this.lasts = this.t + 0.4;
    }
    if (this.t >= this.lasts) this.choose(w);
    const guest = this.nearest(w, 2.6);
    const down = this.act === 'omver' || this.act === 'zelf';
    if (!down) {
      const at = guest && gapTo(guest, walker) > 0.2 ? headingTo(walker, guest) : this.spot.yaw + sin(w.time * 0.23) * 0.35;
      walker.face(at, w.dt * 0.6);
      this.footwork(w, this.act === 'dansen' || this.act === 'links' || this.counting > 0);
    }
    if (this.act === 'uitblazen') return this.rest(w);
    this.stance();
    const pace = w.calm ? 1.1 : 2.3;
    switch (this.act) {
      case 'dansen':
        this.spring(w, pace, w.calm ? 0.005 : 0.013);
        // Losse schouders: de handschoenen gaan om en om een beetje op en neer.
        pose.twist += sin(this.bounce * PI) * 0.1;
        break;
      case 'links': case 'serie': case 'zwaaien':
        this.spring(w, pace, 0.005);
        if (this.flurry(w, w.calm ? 0.7 : 1)) this.t = this.lasts;
        break;
      case 'duiken': this.weave(w); break;
      case 'pasjes': this.shuffle(w); break;
      case 'neus': this.wipe(w); break;
      case 'omver': this.overdo(w); break;
      case 'zelf': this.oops(w); break;
    }
  }

  /** Duikt onder een onzichtbare vuist door: in een boog naar de ene kant, en dan naar de andere. */
  private weave(w: HenWorld): void {
    const { pose } = this.rig;
    const t = this.t / this.lasts;
    const [side, low] = [sin(t * PI * 2), sin(t * PI * 2) ** 2];
    const much = w.calm ? 0.5 : 1;
    pose.aside += side * 0.06 * much;
    pose.lean += side * 0.34 * much;
    pose.cock -= side * 0.16 * much;
    pose.lift -= (0.012 + low * 0.045) * much;
    pose.bow += low * 0.22 * much;
    pose.nod += low * 0.1;
    pose.twist += side * 0.2 * much;
    pose.look -= side * 0.2 * much;
  }

  /** Haar poten razendsnel om en om naar voren, met de handschoenen laag: dat hoort bij de show. */
  private shuffle(w: HenWorld): void {
    const { pose } = this.rig;
    this.wanted[0] = this.wanted[1] = LOOSE;
    const beat = this.t * 7;
    const side = Math.floor(beat) % 2 ? 1 : -1;
    const up = abs(sin(beat * PI));
    Object.assign(pose, { twist: 0, look: 0, kickL: side * 0.066, kickR: -side * 0.066, liftL: up * 0.016, liftR: up * 0.016, lift: 0.004 + up * 0.012, nod: -0.1, lean: side * 0.03 });
    if (this.beat !== Math.floor(beat)) {
      this.beat = Math.floor(beat);
      if (this.beat % 2 === 0) this.say(w, 'stap', 0.35);
    }
  }

  /** Veegt met haar handschoen langs haar snavel. */
  private wipe(w: HenWorld): void {
    const { pose } = this.rig;
    const at = over(this.t, 0.1, 0.25) * (1 - over(this.t, 1.1, 0.25));
    const rub = sin(this.t * 17) * at;
    this.wanted[1] = arm(lerp(GUARD.open, 0.62, at), lerp(GUARD.flap, 0.98 + rub * 0.12, at), lerp(GUARD.reach, 1.72 + rub * 0.12, at), 0, lerp(GUARD.pitch, 1.25, at), 0.8 * at);
    pose.nod += at * 0.2 + rub * 0.05;
    pose.look += at * 0.12;
    pose.cock = -at * 0.16;
    this.spring(w, 1.3, 0.004);
  }

  /** Even uitblazen: handschoenen omlaag, hijgen, nek losdraaien en haar vleugels uitschudden. */
  private rest(w: HenWorld): void {
    const { pose } = this.rig;
    this.stance(0);
    const t = this.t;
    const heave = sin(t * 9.5);
    const tired = 1 - over(t, 1.5, 0.5);
    Object.assign(pose, { puff: 0.25 + heave * 0.3 * tired, lift: -0.014 + heave * 0.005 * tired, bow: 0.2 * tired, nod: 0.18 * tired, push: heave * 0.006 * tired });
    const roll = over(t, 1.5, 0.3) * (1 - over(t, 2.6, 0.2));
    pose.cock += sin((t - 1.5) * 5.6) * 0.42 * roll;
    pose.nod += cos((t - 1.5) * 5.6) * 0.16 * roll;
    const loose = over(t, 2.55, 0.1) * (1 - over(t, 3.2, 0.15)) * (w.calm ? 0.4 : 1);
    pose.puff += loose * 0.7;
    pose.lean += sin(t * 41) * 0.09 * loose;
    pose.flapL = sin(t * 39) * 0.4 * loose;
    pose.flapR = -pose.flapL;
    const guest = this.nearest(w, 3);
    if (guest && roll < 0.1) this.gaze(guest.x, guest.y + 0.3, guest.z);
  }

  /** Slaat zo hard dat ze doordraait, wankelt en achterover valt. */
  private overdo(w: HenWorld): void {
    const { pose } = this.rig;
    const { t } = this;
    if (t < 1.02) {
      this.punch(w, 'zwaai', 1, t, 1.15);
      if (t < PUNCHES.zwaai.times[0]) return;
    }
    // De zwaai neemt haar mee: anderhalve slag op één poot, steeds langzamer.
    const turning = clamp((t - 0.44) / 0.95);
    this.spin = PI * 4 * (1 - (1 - turning) ** 2.1);
    if (t < 1.45) {
      this.wanted[0] = this.wanted[1] = arm(1, 0.25, turning < 0.4 ? 0.9 : 0.1, 0.1, 0.1);
      Object.assign(pose, { liftL: 0.045, kickL: 0.02, aside: 0.035, lean: 0.14, lift: -0.006, nod: -0.1, look: 0, twist: 0, puff: 0.3 });
    } else if (t < 2.25) this.teeter(t - 1.45, 0.8);
    this.tumble(w, 2.25, LYING.back);
  }

  /** Een opstoot tegen haar eigen snavel. Ze staat even stokstijf en gaat dan als een plank voorover. */
  private oops(w: HenWorld): void {
    const { pose } = this.rig;
    const { t } = this;
    if (t < 0.36) {
      this.punch(w, 'opstoot', 1, t, 1);
      this.wanted[1] = t < 0.18 ? PUNCHES.opstoot.wind : arm(0.72, 1.1, 1.75, 0, 1.4, 0.4);
    } else if (t < 1.7) {
      if (this.beat < 1) {
        this.beat = 1;
        this.rig.kick('nod', -16);
        this.rig.kick('push', -0.7);
        this.rig.kick('lift', 0.5);
        this.say(w, 'raak');
      }
      const back = 1 - over(t, 0.55, 0.3);
      this.wanted[0] = this.wanted[1] = LOOSE;
      Object.assign(pose, { twist: 0, look: 0, bow: -0.1 * back, nod: -0.55 * back - 0.05, kickL: 0, kickR: 0, lift: 0.012, puff: 0.25 });
      this.dizzy = max(this.dizzy, over(t, 0.5, 0.3));
      if (t > 0.95) pose.lean = sin((t - 0.95) * 7) * 0.05;
    } else if (t < 1.75) pose.lift = 0.012;
    this.tumble(w, 1.75, LYING.front);
  }

  /** Wankelt om haar evenwicht te houden, met molenwiekende vleugels. */
  private teeter(t: number, lasts: number): void {
    const { pose } = this.rig;
    const worse = t / lasts;
    this.wanted[0] = arm(1, sin(t * 19) * 0.8 + 0.2, 0.3, 0, 0);
    this.wanted[1] = arm(1, sin(t * 19 + 2.4) * 0.8 + 0.2, 0.3, 0, 0);
    this.dizzy = max(this.dizzy, worse);
    Object.assign(pose, {
      lean: sin(t * 8.5) * 0.26, aside: sin(t * 8.5) * 0.05, bow: cos(t * 8.5) * 0.1 - worse * 0.12, look: sin(t * 8.5 + 1) * 0.4, cock: -sin(t * 8.5) * 0.3, twist: 0,
      nod: -0.15, liftL: max(0, sin(t * 8.5)) * 0.03, liftR: max(0, -sin(t * 8.5)) * 0.03, lift: -0.008, kickL: 0, kickR: 0,
    });
  }

  /** Omvallen vanaf `from`: plat, sterretjes, haar kop schudden en opspringen alsof er niets gebeurd is. */
  private tumble(w: HenWorld, from: number, lying: number): void {
    const { rig } = this;
    const { pose } = rig;
    const t = this.t - from;
    if (t < 0) return;
    const [falls, lies, rises] = [0.48, 2.5, 0.42];
    const isBack = lying < 0;
    const up = falls + lies;
    if (t < falls) {
      // Steeds sneller, zoals alles wat valt.
      this.fall = lying * (t / falls) ** 2.2;
      this.wanted[0] = this.wanted[1] = isBack ? arm(1, 0.5, 0.2, 0, 0.3) : LOOSE;
      Object.assign(pose, { nod: isBack ? 0.3 : -0.1, tail: isBack ? 0.7 : 0, twist: 0, look: 0, bow: 0, kickL: 0, kickR: 0, lift: 0.01, open: 0.6 });
    } else if (t < up) {
      if (this.beat < 9) {
        this.beat = 9;
        rig.kick('squash', 9);
        rig.kick('nod', isBack ? -9 : 7);
        rig.kick('puff', 8);
        this.say(w, 'omver');
        this.say(w, 'sterretjes', 0.7);
      }
      const s = t - falls;
      // Een keer nastuiteren, dan stil. Haar poten trekken nog.
      this.fall = lying * (1 - abs(sin(min(s, 0.36) * PI / 0.18)) * 0.07 * exp(-s * 7));
      const wakes = over(s, 1.75, 0.25);
      const twitch = exp(-abs(((s * 1.3) % 1) - 0.5) * 9) * (1 - wakes);
      this.wanted[0] = this.wanted[1] = isBack ? arm(0.95, 0.06 - twitch * 0.06, 0.12, 0, 0.2) : arm(0.95, 0.3, 0.25, 0, 0.1);
      Object.assign(pose, {
        twist: 0, bow: 0, tail: isBack ? 1.15 : 0.35 + twitch * 0.3, tuck: 0, liftL: isBack ? twitch * 0.045 : 0.01, liftR: isBack ? 0.012 : 0.01, kickL: isBack ? 0.045 : -0.02, kickR: isBack ? 0.02 + twitch * 0.03 : -0.02 - twitch * 0.05,
        look: wakes * sin(s * 30) * 0.5 * (1 - over(s, 2.2, 0.2)) + (1 - wakes) * 0.35, nod: isBack ? 0.15 + wakes * 0.45 : -0.42 - wakes * 0.2, lift: 0,
      });
      this.dizzy = 1 - over(s, 2.0, 0.35);
    } else if (t < up + rises) {
      const s = (t - up) / rises;
      if (this.beat < 10) {
        this.beat = 10;
        this.jump(1.35);
        this.say(w, 'fladder', 0.6);
      }
      this.fall = lying * (1 - smooth(0, 0.85, s));
      this.wanted[0] = this.wanted[1] = LOOSE;
      Object.assign(pose, { open: 0.8, tuck: 0.7 * (1 - s), nod: 0.2, bow: 0.15 });
    } else {
      this.fall = 0;
      this.spin = 0;
      this.dizzy = 0;
      const s = t - up - rises;
      // Veren schudden, om zich heen kijken of niemand het zag, en verder.
      const shake = over(s, 0.12, 0.1) * (1 - over(s, 0.62, 0.15));
      const looks = over(s, 0.8, 0.15) * (1 - over(s, 1.75, 0.2));
      this.stance(s > 1.75 ? 1 : 0);
      pose.puff += shake;
      pose.lean += sin(s * 46) * 0.12 * shake;
      pose.look += sin(s * 40) * 0.4 * shake + (s < 1.25 ? 0.75 : -0.75) * looks;
      pose.nod -= 0.12 * looks;
      pose.lift += 0.008 * looks;
      if (s > 2) this.t = this.lasts;
      else this.lasts = this.t + 1;
    }
  }

  // --- Onderweg, in de kooi en als er iets gebeurt ---

  /** Ze looptraint naar Start, met af en toe een stoot. Wie nog ligt, staat eerst op. */
  protected override travel(w: HenWorld, path: Spot[], pace: number): boolean {
    if (abs(this.fall) > 0.25) return false;
    const there = super.travel(w, path, pace);
    const { pose } = this.rig;
    this.wanted[0] = this.wanted[1] = GUARD;
    pose.bow = 0.1;
    if (this.inLane) {
      // Door het deurtje: handschoenen voor haar borst, vleugels smal.
      this.wanted[0] = this.wanted[1] = NARROW;
      pose.bow = 0.16;
    }
    if (w.calm || this.inLane) return there;
    const t = this.clock % 1.05;
    const hand: Hand = this.clock % 2.1 < 1.05 ? 0 : 1;
    this.beat = Math.floor(this.clock / 1.05);
    if (this.clock > 0.7 && t < 0.3) this.punch(w, 'jab', hand, t);
    return there;
  }

  /** Uit de kooi met een lage sprong, zodat haar kop en haar handschoenen onder de bovenkant van het deurtje door gaan. */
  protected override jump(speed: number): void {
    super.jump(this.where === 'heen' && this.inLane ? min(speed, 1.35) : speed);
  }

  protected override become(where: GameHen['where']): void {
    super.become(where);
    this.begin('dansen', where === 'start' ? 0.8 : 0.3);
    this.goal = { x: this.walker.x, z: this.walker.z };
    this.vx = this.vz = 0;
    if (where === 'start') this.goal = { ...this.spot };
  }

  protected override inCage(w: HenWorld): void {
    const { rig, walker } = this;
    const { pose } = rig;
    this.t += w.dt;
    // Net terug: eerst een hapje.
    if (this.clock < 2.4 || this.chance('eet', [14, 24], w.dt, 2.4)) return this.eat(w);
    if (this.t >= this.lasts) {
      const roll = this.random();
      const acts: readonly [Act, number][] = [['serie', 2.6], ['dansen', 2.2], ['uitblazen', 3.4], ['links', 2.2]];
      const [act, lasts] = acts[w.calm ? (roll < 0.4 ? 0 : 2) : roll < 0.38 ? 0 : roll < 0.6 ? 1 : roll < 0.8 ? 2 : 3]!;
      this.series = SERIES[Math.floor(this.random() * 4)]!;
      this.begin(act, lasts + this.random() * 0.8);
    }
    const stand = this.local(0.105, -0.03);
    const guest = this.nearest(w, 3);
    if (this.act === 'serie' || this.act === 'links') {
      // Naar haar bokszak toe, en dan korte stootjes.
      const near = this.creep(w, stand);
      if (!walker.face(headingTo(walker, { x: this.bag.position.x, z: this.bag.position.z }), w.dt) || !near) {
        this.stance();
        this.t = 0;
        return;
      }
      this.stance();
      pose.twist *= 0.5;
      this.spring(w, 2.2, 0.006);
      const lasts = w.calm ? 0.9 : 0.42;
      const hand: Hand = Math.floor(this.t / lasts) % 3 === 2 ? 1 : 0;
      const t = this.t % lasts;
      this.beat = Math.floor(this.t / lasts);
      this.punch(w, 'jab', hand, t, 0.6);
      if (this.wanted[hand] === PUNCHES.jab.hit) this.wanted[hand] = arm(0.7, 0.6, 1.42, 0.1, 0.1);
      if (t > 0.11 && this.flick !== this.beat) {
        this.flick = this.beat;
        const push = (w.calm ? 0.7 : 1.9) + this.random() * 0.8;
        this.swing.vx -= sin(walker.yaw) * push;
        this.swing.vz -= cos(walker.yaw) * push;
        this.say(w, 'raak', 0.3);
      }
      return;
    }
    this.creep(w, this.local(0.05, -0.04));
    if (this.act === 'uitblazen') {
      walker.face(this.inside.yaw + sin(w.time * 0.3) * 0.5, w.dt);
      return this.rest(w);
    }
    // Warmspringen: haar poten om en om omhoog.
    walker.face(guest ? headingTo(walker, guest) : this.inside.yaw, w.dt);
    this.stance();
    const beat = this.t * (w.calm ? 1.6 : 3.1);
    const up = sin(beat * PI * 2);
    Object.assign(pose, { twist: 0, look: 0, kickL: 0, kickR: 0, liftL: max(0, up) * 0.05, liftR: max(0, -up) * 0.05, lift: 0.004 + abs(up) * 0.012, lean: up * 0.05, aside: -up * 0.012 });
  }

  /** Schuift met kleine pasjes naar een plek in de kooi. */
  private creep(w: HenWorld, to: Spot): boolean {
    const { walker } = this;
    const far = gapTo(walker, to);
    const step = min(far, w.dt * min(0.22, far * 4 + 0.02));
    if (far > 0.004) {
      walker.x += ((to.x - walker.x) / far) * step;
      walker.z += ((to.z - walker.z) / far) * step;
    }
    return far < 0.03;
  }

  protected override cheer(w: HenWorld, left: number): void {
    const { pose } = this.rig;
    // Handschoenen in de lucht, en twee keer tegen elkaar.
    const claps = left > 0.62;
    this.wanted[0] = this.wanted[1] = claps ? { ...GUARD, reach: 1.25 + (sin(left * 60) > 0 ? 0.35 : 0) } : HIGH;
    Object.assign(pose, { twist: 0, look: 0, nod: -0.3, lift: 0.01, lean: claps ? 0 : sin(left * 26) * 0.1, kickL: 0, kickR: 0 });
    if (claps && this.once('klap', 0.22)) this.say(w, 'raak', 0.5);
    if (!w.calm && !claps && !this.airborne && left > 0.12) this.jump(1.05);
  }

  protected override tellDown(w: HenWorld, count: number): void {
    // Elke seconde een stoot, en de laatste komt van onderen.
    this.counted = this.counted ? 0 : 1;
    this.counting = count === 1 ? 0.62 : 0.5;
    this.series = [[count === 1 ? 'opstoot' : 'cross', this.counted]];
    this.beat = count;
    this.struck = -1;
    this.say(w, 'tel');
  }

  protected override scared(_w: HenWorld, left: number): void {
    // Diep weggedoken achter haar handschoenen.
    this.wanted[0] = this.wanted[1] = HIDING;
    Object.assign(this.rig.pose, { twist: 0, look: 0, puff: left, nod: 0.28, bow: 0.12, lift: -0.03, lean: sin(left * 60) * 0.05 * left, kickL: 0, kickR: 0 });
  }

  protected override always(w: HenWorld): void {
    const { rig, brows } = this;
    const { pose } = rig;
    if (this.where === 'kooi' && this.door.wants) this.stance();
    if (this.counting > 0 && this.fright === 0) {
      const [[blow, hand]] = this.series as readonly [readonly [Blow, Hand]];
      this.counting = max(0, this.counting - w.dt);
      this.punch(w, blow, hand, lengthOf(blow) + 0.05 - this.counting);
    }
    const down = this.where === 'start' && (this.act === 'omver' || this.act === 'zelf');
    if (!down) {
      // Onderbroken terwijl ze lag of draaide: dan komt ze vlug overeind.
      this.fall *= exp(-w.dt * 9);
      this.spin = wrapAngle(this.spin) * exp(-w.dt * 10);
      this.dizzy = max(0, this.dizzy - w.dt * 3);
      if (abs(this.fall) < 0.004) this.fall = 0;
    }
    this.lie(w);
    this.fists(w.dt);
    // Boos, maar met opgetrokken wenkbrauwen als ze sterretjes ziet.
    const shocked = max(this.dizzy, this.fright > 0 ? 1 : 0);
    brows.forEach((one) => (one.rotation.x = lerp(-0.42, 0.45, shocked)));
    this.stars.visible = this.dizzy > 0.03;
    if (this.stars.visible) {
      const head = rig.worldOf('head', [0, 0.45, -0.14]);
      this.stars.position.set(head.x, max(head.y + 0.075, rig.floor + 0.32), head.z);
      this.stars.scale.setScalar(this.dizzy);
      this.stars.rotation.set(sin(w.time * 2.1) * 0.16, w.time * 3.6, cos(w.time * 1.7) * 0.16);
      this.stars.children.forEach((star, i) => (star.rotation.y = w.time * 2 + i));
    }
    this.sway(w.dt);
    pose.open = max(pose.open, 0);
  }

  /** Legt haar neer: ze kantelt over haar poten, en haar midden zakt tot haar rug of borst op het gras ligt. */
  private lie(w: HenWorld): void {
    const { rig, fall } = this;
    rig.tip = fall;
    rig.whirl = this.spin;
    rig.walks = abs(fall) < 0.03;
    if (fall === 0) return;
    const away = sin(fall) * MIDDLE;
    const yaw = rig.yaw + this.spin;
    rig.x -= sin(yaw) * away;
    rig.z -= cos(yaw) * away;
    rig.air += (max(cos(fall) * MIDDLE, LYING.height) - MIDDLE) * smooth(0, 0.3, abs(fall));
    if (w.dt === 0) this.fall = 0;
  }

  /** Zet haar vleugels en handschoenen in de gevraagde stand. De vuist wijst altijd waar de stoot heen gaat, hoe de vleugel ook staat. */
  private fists(dt: number): void {
    const { pose, now } = this.rig;
    const follow = dt === 0 ? 1 : 1 - exp(-dt * 38);
    const [left, right] = this.wanted;
    if (this.where !== 'kooi' && this.inLane) Object.assign(pose, { open: min(pose.open, 0.35), flapL: 0, flapR: 0 });
    pose.open = max(pose.open, left.open, right.open);
    pose.flapL += left.flap;
    pose.flapR += right.flap;
    pose.reachL += left.reach;
    pose.reachR += right.reach;
    this.gloves.forEach((mitt, i) => {
      const side = i ? 1 : -1;
      const [arm, wanted] = [this.arms[i]!, this.wanted[i]!];
      for (const key of ['stretch', 'pitch', 'inward'] as const) arm[key] += (wanted[key] - arm[key]) * follow;
      const holder = mitt.parent!;
      holder.parent!.scale.x = 1 + arm.stretch;
      holder.scale.x = 1 / (1 + arm.stretch);
      const [flap, reach] = i ? [now.flapR, now.reachR] : [now.flapL, now.reachL];
      WING.setFromEuler(TURN.set(0, side * reach, side * flap, 'YXZ')).invert();
      mitt.quaternion.setFromEuler(TURN.set(arm.pitch, side * arm.inward, 0, 'YXZ')).premultiply(WING);
    });
    this.wanted[0] = this.wanted[1] = LOOSE;
  }

  /** De bokszak zwaait uit aan zijn touwtje. */
  private sway(dt: number): void {
    const { swing } = this;
    for (let left = min(dt, 0.1); left > 0; left -= 0.01) {
      const step = min(left, 0.01);
      swing.vx += (-34 * swing.x - 2.4 * swing.vx) * step;
      swing.vz += (-34 * swing.z - 2.4 * swing.vz) * step;
      swing.x += swing.vx * step;
      swing.z += swing.vz * step;
      // Tegen de tralies komt hij zacht terug.
      if (abs(swing.x) > 0.21) [swing.x, swing.vx] = [Math.sign(swing.x) * 0.21, swing.vx * -0.4];
      if (abs(swing.z) > 0.3) [swing.z, swing.vz] = [Math.sign(swing.z) * 0.3, swing.vz * -0.4];
    }
    this.bag.rotation.set(-swing.z, 0, swing.x);
  }
}

const WING = new THREE.Quaternion();
const TURN = new THREE.Euler();
