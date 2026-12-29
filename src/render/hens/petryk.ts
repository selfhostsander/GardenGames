import * as THREE from 'three';
import { wrapAngle } from '../../sim/pigeon';
import { JOINT } from '../animals/bird';
import { LID_ANGLE } from '../animals/bareParts';
import { clamp, lerp, smooth } from '../animals/flesh';
import { createLeaf } from '../leaf';
import { Spring } from './fitting';
import { GameHen, type Where } from './hen';
import { headingTo, type Spot } from './mover';
import { wearKerchief } from './petrykGear';
import type { CageDoor, HenGuest, HenWorld } from './world';

/** Wat ze met haar blaadje doet: wiegen, haar wang ertegen wrijven, stiekem een hapje, gewoon vasthouden, of het verstoppen voor wie te dichtbij komt. */
type Act = 'wieg' | 'wrijf' | 'hap' | 'rust' | 'verstop' | 'zucht';

/** Komt er iemand zo dichtbij, dan draait ze zich om. Pas een stuk verder weg vertrouwt ze het weer. */
const [CLOSE, FAR] = [1.35, 1.8];
/** Zo zitten haar vleugels om het blaadje: open, een beetje omlaag en ver naar voren, tot de punten elkaar kruisen. */
const HUG = { flap: -0.3, reach: 2.35 } as const;
/** Het blaadje tegen haar borst, midden op het blad gemeten. */
const CHEST = { y: 0.219, z: -0.186, tilt: 0.16 } as const;
const LEAF_SIZE = 0.72;
/** Een blaadje valt trager dan een steen. */
const FLOAT = 7;

/** De kip met de hoofddoek. Ze heeft een slablaadje, en dat is van haar. */
export class PetrykHen extends GameHen {
  private readonly kerchief = wearKerchief(this.rig);
  private readonly leaf = this.rig.wear('body', new THREE.Group());
  private readonly lids: THREE.Object3D[] = [];
  private act: Act = 'rust';
  private since = 0;
  private lasts = 2;
  /** Over welke schouder ze kijkt: 1 is links. En hoe lang ze al zo staat. */
  private shoulder = 1;
  private peeks = false;
  private turnClock = 0;
  private turnLasts = 1.5;

  /** Het blaadje naar haar snavel toe, hoe scheef het hangt, en een tikje omhoog. */
  private bring = 0;
  private readonly brought = new Spring(16, 0.7);
  private readonly tilt = new Spring(11, 0.3);
  private readonly bounce = new Spring(17, 0.28);
  /** Het losse blaadje in de lucht: hoogte, snelheid, en hoe lang het onderweg is. */
  private loft = 0;
  private lofty = 0;
  private flight = 0;
  private flies = false;
  /** Hoe ver haar ogen dicht zijn. */
  private shut = 0;
  private readonly shutting = new Spring(20, 0.9);
  private readonly sway = new Spring(10, 0.18);
  private readonly blow = new Spring(10, 0.2);

  constructor(door: CageDoor) {
    super('petryk', 'white', door);
    const leaf = createLeaf();
    leaf.scale.setScalar(LEAF_SIZE);
    leaf.position.y = -0.12 * LEAF_SIZE;
    this.leaf.add(leaf);
    this.rig.root.traverse((part) => {
      if (part instanceof THREE.SkinnedMesh && this.lids.length === 0) this.lids.push(...JOINT.lids.map((i) => part.skeleton.bones[i]!));
    });
  }

  // --- Wat ze doet ---

  private begin(act: Act, lasts: number): void {
    [this.act, this.since, this.lasts] = [act, 0, lasts];
  }

  private between(low: number, high: number): number {
    return low + this.random() * (high - low);
  }

  protected override become(where: Where): void {
    super.become(where);
    this.begin(where === 'kooi' ? 'hap' : 'rust', where === 'kooi' ? 3.2 : 0.8);
  }

  protected override atStart(w: HenWorld): void {
    if (this.cheering > 0) return;
    this.since += w.dt;
    const close = this.nearest(w, this.act === 'verstop' ? FAR : CLOSE);
    if (close) {
      if (this.act !== 'verstop') this.hide(w, close);
      return this.shield(w, close, 1);
    }
    if (this.act === 'verstop') this.begin('zucht', 1.9);
    if (this.act === 'zucht') this.sigh();
    else if (this.settled(w)) this.cherish(w, true);
    if (this.since > this.lasts) this.choose(['wieg', 'wrijf', 'hap', 'rust']);
  }

  /** Nooit twee keer hetzelfde achter elkaar. */
  private choose(acts: Act[]): void {
    const others = acts.filter((act) => act !== this.act);
    const next = others[Math.floor(this.random() * others.length)]!;
    this.begin(next, { wieg: this.between(3.5, 6), wrijf: this.between(2.6, 4), hap: this.between(4.4, 5.2), rust: this.between(2, 4.5), verstop: this.between(4, 6), zucht: 1.9 }[next]);
  }

  /** Alles wat ze doet als niemand haar lastigvalt. */
  private cherish(w: HenWorld, isSly: boolean): void {
    if (this.act === 'wieg') this.rock(w);
    else if (this.act === 'wrijf') this.rub(w);
    else if (this.act === 'hap') this.nibble(w, isSly);
    else this.watch(w);
  }

  /** Heen en weer, als een baby in haar armen. */
  private rock(w: HenWorld): void {
    const { pose } = this.rig;
    const share = this.share(0.6);
    const beat = Math.sin(this.since * (w.calm ? 1.7 : 2.6)) * share;
    Object.assign(pose, { aside: beat * 0.018, lean: beat * 0.11, twist: beat * 0.09, lift: -Math.abs(beat) * 0.006, nod: 0.42 * share, look: -beat * 0.12, cock: beat * 0.16, wag: beat * 0.2 });
    this.rockWings(beat);
    this.shut = 0.62 * share;
  }

  /** Haar wang langs het blad, eerst aan de ene kant en dan aan de andere. Met haar ogen dicht. */
  private rub(w: HenWorld): void {
    const { pose } = this.rig;
    const share = this.share(0.45);
    const side = Math.sin((this.since / this.lasts) * Math.PI * 2 + 0.2) > 0 ? 1 : -1;
    const stroke = Math.sin(this.since * 6.5);
    Object.assign(pose, { nod: (0.52 + stroke * 0.09) * share, look: side * (0.62 + stroke * 0.16) * share, cock: -side * (0.28 + stroke * 0.1) * share, bow: 0.07 * share, tail: 0.25 * share, wag: stroke * 0.16 * share, lean: side * 0.05 * share });
    this.bring = 0.5 * share;
    this.shut = share;
    if (share > 0.7 && this.once('knuffel', 6)) this.say(w, 'knuffel', 0.7);
  }

  /** Even links, even rechts. Niemand? Dan gauw een hapje, en daarna kijken alsof er niets gebeurd is. */
  private nibble(w: HenWorld, isSly: boolean): void {
    const { pose } = this.rig;
    const start = isSly ? 1.35 : 0.2;
    const end = this.lasts - (isSly ? 1.7 : 0.4);
    const t = this.since;
    if (t < start) {
      pose.look = isSly ? (t < 0.65 ? 1.05 : -1.05) : 0;
      pose.nod = 0.12;
      pose.lift = -0.01;
      return;
    }
    if (t < end) {
      const down = smooth(start, start + 0.25, t) * (1 - smooth(end - 0.15, end, t));
      const bite = Math.max(0, Math.sin((t - start) * 15));
      Object.assign(pose, { nod: (0.56 + bite * 0.13) * down, bow: 0.05 * down, push: bite * 0.008 });
      this.bring = down;
      if (bite > 0.9 && down > 0.8 && this.once('hap', isSly ? 0.3 : 0.7)) {
        this.say(w, 'knabbel', isSly ? 0.7 : 0.4);
        this.bounce.speed -= 0.12;
        this.tilt.speed += (this.random() - 0.5) * 3;
      }
      return;
    }
    // Wie, ik? Kauwt nog even door.
    const chew = Math.sin((t - end) * 19) * (1 - smooth(end + 0.7, end + 1.1, t));
    pose.nod = (isSly ? -0.24 : 0.05) + chew * 0.05;
    if (isSly) pose.look = 0.35 * smooth(end, end + 0.3, t);
    if (isSly && t > end + 0.5) this.shut = 0.85 * Math.max(0, Math.sin((t - end - 0.5) * 11));
  }

  /** Houdt het blaadje vast en kijkt wie er allemaal zijn. */
  private watch(w: HenWorld): void {
    const { pose } = this.rig;
    const guest = this.nearest(w, 4);
    const beat = Math.floor(w.time / 1.6);
    if (guest && beat % 3 !== 2) {
      this.gaze(guest.x, guest.y + 0.3, guest.z);
      pose.cock = beat % 2 ? 0.14 : -0.1;
    } else {
      pose.look = [0.7, -0.5, 0.15, -0.85][beat % 4]!;
      pose.nod = 0.1;
    }
    pose.aside = Math.sin(w.time * 1.1) * 0.006;
    this.rockWings(Math.sin(w.time * 1.1) * 0.3);
  }

  /** Zoveel is ze in deze houding: rustig erin, rustig eruit. */
  private share(ease: number): number {
    return smooth(0, ease, this.since) * (1 - smooth(this.lasts - ease, this.lasts, this.since));
  }

  private rockWings(beat: number): void {
    const { pose } = this.rig;
    pose.flapR += beat * 0.16;
    pose.flapL -= beat * 0.16;
  }

  // --- Van mij ---

  private hide(w: HenWorld, guest: HenGuest): void {
    this.begin('verstop', 4);
    this.turnTo(false, 1.1);
    this.shoulder = Math.sign(this.bearing(guest)) || 1;
    this.path = [];
    this.bounce.speed -= 0.4;
    this.rig.kick('puff', 6);
    if (this.once('mijn', 4)) this.say(w, 'mijn');
  }

  private turnTo(peeks: boolean, lasts: number): void {
    [this.peeks, this.turnClock, this.turnLasts] = [peeks, 0, lasts];
  }

  /** Hoeveel ze naar links zou moeten draaien om iemand recht aan te kijken. */
  private bearing(at: Spot): number {
    return wrapAngle(headingTo(this.walker, at) - this.walker.yaw);
  }

  /** Met haar rug naar je toe, om het blaadje heen gebogen. Af en toe kijkt ze over haar schouder of je er nog bent. */
  private shield(w: HenWorld, guest: Spot & { y: number }, deep: number): void {
    const { rig, walker } = this;
    const { pose } = rig;
    this.turnClock += w.dt;
    if (this.turnClock > this.turnLasts) {
      if (this.peeks) {
        // Je bent er nog. Ze schrikt ervan en duikt weer weg.
        this.turnTo(false, this.between(1.3, 2.8));
        rig.kick('puff', 5);
        rig.kick('lift', 0.25);
        this.bounce.speed -= 0.3;
        if (this.once('mijn', 5)) this.say(w, 'mijn', 0.8);
      } else {
        this.turnTo(true, this.between(0.9, 1.7));
        // Net zo vaak over links als over rechts, maar nooit de lange kant om.
        const bearing = this.bearing(guest);
        this.shoulder = Math.abs(bearing) < 2.6 ? Math.sign(bearing) : this.random() < 0.5 ? 1 : -1;
      }
    }
    const heading = headingTo(walker, guest);
    // Om te gluren draait ze haar schouder een stukje bij.
    walker.face(heading + Math.PI + (this.peeks ? this.shoulder * 0.62 : 0) * deep, w.dt);
    const bearing = this.bearing(guest);
    if (this.peeks) {
      const slow = smooth(0, 0.35, this.turnClock);
      const way = Math.sign(bearing) === this.shoulder ? Math.abs(bearing) : Math.PI;
      const twist = 0.4 * slow;
      Object.assign(pose, { twist: this.shoulder * twist, look: this.shoulder * Math.min(1.95, way - twist) * slow, nod: -0.04, bow: 0.1, lift: -0.008, cock: -this.shoulder * 0.12, puff: 0.15 });
      // Knijpt haar ogen tot spleetjes.
      this.shut = 0.42 * smooth(0.45, 0.7, this.turnClock);
      return;
    }
    const tremble = w.calm ? 0 : Math.sin(w.time * 38) * 0.004 * (1 - smooth(0.4, 1.2, this.turnClock));
    Object.assign(pose, { bow: 0.2, nod: 0.44, lift: -0.02, puff: 0.35, tail: 0.32, aside: tremble, wag: tremble * 20 });
    pose.reachL = pose.reachR = 0.12;
    this.bring = 0.2;
  }

  /** Weg? Echt weg? Pfoe. */
  private sigh(): void {
    const { pose } = this.rig;
    this.walker.stop(0);
    const t = this.since;
    if (t < 1) {
      const way = t < 0.5 ? this.shoulder : -this.shoulder;
      Object.assign(pose, { look: way * 1.45, twist: way * 0.25, lift: 0.008 });
      return;
    }
    const out = smooth(1, 1.3, t) * (1 - smooth(1.6, 1.9, t));
    Object.assign(pose, { squash: 0.35 * out, lift: -0.014 * out, nod: 0.3 * out, puff: 0.5 * smooth(1, 1.1, t) * (1 - smooth(1.15, 1.5, t)) });
    this.shut = out;
  }

  // --- Klaar, tellen en schrikken ---

  /** Gooit haar blaadje op van blijdschap, en vangt het weer. */
  protected override cheer(w: HenWorld, left: number): void {
    const { pose } = this.rig;
    if (w.calm) {
      this.rockWings(Math.sin(left * 14));
      Object.assign(pose, { lean: Math.sin(left * 14) * 0.1, nod: -0.15 });
      return;
    }
    if (!this.flies && left > 0.4 && this.once('gooi', 0.74)) {
      this.toss(1.95);
      this.jump(0.95);
    }
    Object.assign(pose, { nod: this.flies ? -0.42 : 0.1, wag: Math.sin(left * 40) * 0.25, tail: 0.3 });
  }

  protected override tellDown(w: HenWorld, count: number): void {
    super.tellDown(w, count);
    this.bounce.speed += 0.75;
    this.tilt.speed += count % 2 ? 7 : -7;
  }

  /** Het blaadje schiet uit haar vleugels. Ze grijpt mis, grijpt mis, en heeft het. */
  protected override scared(w: HenWorld, left: number): void {
    super.scared(w, left);
    if (this.flies) this.rig.pose.nod = -0.5;
  }

  override startle(w: HenWorld, from: Spot): void {
    const before = this.fright;
    super.startle(w, from);
    if (this.fright <= before) return;
    this.begin('rust', 0.5);
    this.toss(w.calm ? 0.9 : 2.1);
  }

  private toss(speed: number): void {
    this.lofty = Math.max(this.lofty, speed);
    if (!this.flies) this.flight = 0;
    this.flies = true;
  }

  // --- In de kooi ---

  /** Achter tralies voelt ze zich veilig genoeg om gewoon te eten. */
  protected override inCage(w: HenWorld): void {
    this.since += w.dt;
    const guest = this.nearest(w, 2);
    if (this.act === 'zucht' || (this.act === 'verstop' && !guest)) this.begin('rust', 2);
    if (this.act === 'verstop' && guest) this.shield(w, guest, 0.8);
    else if (this.walker.face(this.inside.yaw + Math.sin(w.time * 0.23 + 1) * 0.5, w.dt) || this.since > 0.6) this.cherish(w, false);
    if (this.since <= this.lasts) return;
    this.choose(guest ? ['hap', 'wieg', 'wrijf', 'hap', 'rust', 'verstop'] : ['hap', 'wieg', 'wrijf', 'hap', 'rust']);
    if (this.act === 'verstop' && guest) {
      const { lasts } = this;
      this.hide(w, guest);
      this.lasts = lasts;
    }
  }

  // --- Het blaadje ---

  protected override always(w: HenWorld): void {
    const { pose } = this.rig;
    if (this.flies) {
      // Vleugels wijd, klaar om te vangen.
      const grab = this.fright > 0 ? Math.sin(w.time * 34) * 0.5 : 0;
      Object.assign(pose, { open: 1, flapL: 0.05 + grab, flapR: 0.05 - grab, reachL: 1.75, reachR: 1.75 });
      return;
    }
    // Wat ze ook doet, ze laat het niet los. Ook niet om te fladderen.
    const [left, right] = this.airborne ? [0, 0] : [clamp(pose.flapL, -0.25, 0.25), clamp(pose.flapR, -0.25, 0.25)];
    const more = 0.12 * this.bring;
    Object.assign(pose, { open: 1, flapL: HUG.flap + left + more, flapR: HUG.flap + right + more, reachL: HUG.reach + clamp(pose.reachL, 0, 0.2), reachR: HUG.reach + clamp(pose.reachR, 0, 0.2) });
  }

  /** Zet het blaadje tussen haar vleugels, of ergens daarboven. */
  private moveLeaf(dt: number): void {
    const { rig: { now }, leaf } = this;
    if (this.flies) {
      this.flight += dt;
      this.lofty -= FLOAT * dt;
      this.loft += this.lofty * dt;
      if (this.loft <= 0 && this.lofty < 0) {
        this.bounce.speed -= 0.7;
        this.tilt.speed += 5;
        [this.loft, this.lofty, this.flies] = [0, 0, false];
        this.rig.kick('nod', 3);
      }
    }
    this.brought.update(this.bring, dt);
    this.tilt.update((now.flapR - now.flapL) * 0.75, dt);
    this.bounce.update(0, dt);
    this.sway.update(clamp(this.walker.turning * 0.12, -0.7, 0.7), dt);
    this.blow.update(clamp(this.walker.speed * 0.45, 0, 0.8) + now.nod * 0.5, dt);
    const near = clamp(this.brought.now, 0, 1.1);
    // In de lucht blijft het voor haar snavel langs, en draait het om zijn as.
    const away = smooth(0, 0.07, this.loft);
    leaf.position.set(Math.sin(this.flight * 9) * 0.02 * away - Math.sin(this.tilt.now) * 0.02, CHEST.y + near * 0.08 + this.bounce.now + this.loft, CHEST.z - near * 0.026 - away * 0.085);
    leaf.rotation.set(CHEST.tilt - near * 0.62 - away * 0.2 + Math.sin(this.flight * 11) * 0.3 * away, away * this.flight * 11, -this.tilt.now + this.sway.now * 0.12);
    for (const [i, end] of this.kerchief.ends.entries()) end.rotation.set(this.blow.now, 0, this.sway.now + (i ? 1 : -1) * Math.abs(this.sway.speed) * 0.02);
    const shut = clamp(this.shutting.update(this.shut, dt));
    // Knipperen doet ze zelf al. Dit komt er alleen bovenop.
    for (const [i, lid] of this.lids.entries()) {
      const side = i ? 1 : -1;
      lid.rotation.z = -side * Math.max(shut * LID_ANGLE, Math.abs(lid.rotation.z));
    }
  }

  override settle(w: HenWorld, chosen: boolean): void {
    [this.loft, this.lofty, this.flies, this.bring, this.shut] = [0, 0, false, 0, 0];
    this.brought.put(0);
    this.begin('rust', lerp(0.6, 2, this.random()));
    super.settle(w, chosen);
    this.always(w);
    this.rig.snap();
    this.rig.show(0);
    this.moveLeaf(0);
  }

  override update(w: HenWorld, chosen: boolean): void {
    this.bring = this.shut = 0;
    super.update(w, chosen);
    this.moveLeaf(w.dt);
  }
}
