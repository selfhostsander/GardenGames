import * as THREE from 'three';
import { layout } from '../../maps/layout';
import { wrapAngle } from '../../sim/pigeon';
import { LID_ANGLE } from '../animals/bareParts';
import { JOINT } from '../animals/bird';
import { clamp, smooth } from '../animals/flesh';
import { PLAN } from '../animals/chicken';
import { snippets } from '../child';
import { Spring } from './fitting';
import { DISH, GameHen, type Where } from './hen';
import { gapTo, headingTo, type Spot } from '../../sim/walker';
import { Chase, FEEDS, FEEDS_LOW, type Lead } from './petrykChase';
import { dropTail, growTufts } from './petrykGear';
import { isClear, isFree } from './route';
import type { CageDoor, HenWorld } from './world';

/**
 * Wat ze bij Start doet: op hem wachten, een stukje weglopen, omkijken, zich laten voeren, of van een afstandje kijken terwijl
 * hij zit en dan toch nieuwsgierig dichterbij komen.
 */
type Act = 'wacht' | 'weg' | 'kijk' | 'hap' | 'rust';

/** Zoveel hapjes duren zo lang, en zo lang kijkt ze eerst om zich heen of niemand het ziet. */
const SLY = 1.15;
const BITES = 1.7;
const INNOCENT = 1.3;
/** Hier mag ze komen: het open gras ten westen van Start, niet te ver van haar plek. */
const FIELD = { minX: -1.55, maxX: 0.6, minZ: -0.55, maxZ: 1.7, far: 2.25 } as const;
/** Zo ver blijft ze van hem vandaan als ze ergens heen loopt. */
const DODGE = 0.5;

/** De witte araucana met oorpluimen, en het kindje dat haar met alle geweld sla wil voeren. */
export class PetrykHen extends GameHen {
  readonly child = new Chase();
  /** Hangt in de tuin tot het kindje zelf klaar is. */
  private readonly herald = snippets();
  private readonly tufts = growTufts(this.rig);
  /** Per pluim: op en neer, en naar voren en achteren. De punten zijn trager. */
  private readonly flaps = [0, 1].map(() => ({ up: new Spring(17, 0.26), tip: new Spring(10, 0.18), sweep: new Spring(13, 0.25) }));
  private readonly lids: THREE.Object3D[] = [];
  private readonly lead: Lead = { x: 0, z: 0, isLoose: false, flees: false, rests: false, beak: new THREE.Vector3(), bites: false };
  private readonly leafTip = new THREE.Vector3();
  private act: Act = 'wacht';
  private since = 0;
  private lasts = 1;
  /** Zoveel rondjes nog tot hij even moet gaan zitten. */
  private laps = 3;
  private bites = false;
  /** Zo lang is ze al met het blad van een zittend kindje bezig. */
  private bitten = 0;
  private shut = 0;
  private readonly shutting = new Spring(20, 0.9);
  private readonly before = { nod: 0, lift: 0 };

  constructor(door: CageDoor) {
    super('petryk', 'white', door);
    // Ze pikt graantjes uit het stro: boven haar bakje in de hoek steekt er een pluim door de tralies.
    Object.assign(this.dish, this.local(0.03, DISH.front - 0.02));
    dropTail(this.rig);
    this.props.add(this.herald);
    this.rig.root.traverse((part) => {
      if (part instanceof THREE.SkinnedMesh && this.lids.length === 0) this.lids.push(...JOINT.lids.map((i) => part.skeleton.bones[i]!));
    });
  }

  private begin(act: Act, lasts = 1): void {
    [this.act, this.since, this.lasts] = [act, 0, lasts];
  }

  private between(low: number, high: number): number {
    return low + this.random() * (high - low);
  }

  protected override become(where: Where): void {
    super.become(where);
    this.begin('wacht');
    this.laps = 3;
  }

  // --- Bij Start ---

  protected override atStart(w: HenWorld): void {
    if (this.cheering > 0) return;
    this.since += w.dt;
    const { child, walker } = this;
    const gap = gapTo(child.walker, walker);
    if (this.act === 'wacht') {
      // Hij komt eraan. Tot die tijd staat ze op haar plek, en doet ze alsof ze niets hoort.
      if (this.settled(w)) this.pretend(w);
      if (gap < 1.5 && this.since > 0.8) this.begin(this.random() < 0.5 ? 'hap' : 'kijk', 0.8);
    } else if (this.act === 'weg') this.wander(w, gap);
    else if (this.act === 'kijk') this.peek(w, gap);
    else if (this.act === 'hap') this.takeBite(w, gap);
    else this.comeCloser(w, gap);
  }

  /** Kijkt rond, maar steeds even naar waar het geschreeuw vandaan komt. */
  private pretend(w: HenWorld): void {
    const { pose } = this.rig;
    const beat = Math.floor(w.time / 1.3) % 4;
    if (beat === 1 || beat === 2) this.watchChild();
    else Object.assign(pose, { look: beat ? 0.7 : -0.6, nod: 0.1 });
  }

  private watchChild(): void {
    const { walker } = this.child;
    this.gaze(walker.x, this.rig.floor + (this.child.isDown ? 0.55 : 0.85), walker.z);
  }

  /** Een stukje verderop, met een bocht om hem heen. */
  private wander(w: HenWorld, gap: number): void {
    const { pose } = this.rig;
    if (this.path.length === 0 || this.since > 6 || this.travel(w, this.path, w.calm ? 0.55 : gap < 0.8 ? 1.05 : 0.78)) {
      this.path = [];
      this.begin('kijk', this.between(1.4, 2.6));
      return;
    }
    // Af en toe een blik over haar schouder: is hij er nog? Ja.
    if (this.since % 1.7 > 1.1) {
      const turn = wrapAngle(headingTo(this.walker, this.child.walker) - this.walker.yaw);
      Object.assign(pose, { look: clamp(turn, -1.7, 1.7), nod: -0.05 });
    }
    pose.puff = 0.12;
  }

  private startLap(w: HenWorld): void {
    const spot = this.pickSpot(w);
    if (!spot) return this.begin('hap');
    this.laps--;
    this.path = spot;
    this.begin('weg');
    if (this.once('tok', 5)) this.say(w, 'tok', 0.6);
  }

  /** Een vrije plek op het gras, en een weg erheen die niet door hem heen gaat. */
  private pickSpot(w: HenWorld): Spot[] | null {
    const { walker, child } = this;
    let best: { path: Spot[]; score: number } | null = null;
    for (let i = 0; i < 14; i++) {
      const spot = { x: this.between(FIELD.minX, FIELD.maxX), z: this.between(FIELD.minZ, FIELD.maxZ) };
      const far = gapTo(spot, walker);
      if (far < 0.7 || far > 2 || gapTo(spot, this.spot) > FIELD.far || !isFree(spot, w.map, 0.2)) continue;
      // Bij een toernooi blijft ze weg bij Start: daar staat de gouden kip.
      if (this.isExtra && spot.x > layout.henSpot.x - 0.8) continue;
      const path = this.around(spot, w);
      if (!path) continue;
      const score = Math.min(1.3, gapTo(spot, child.walker)) + this.random() * 0.7 - (w.others.some((other) => gapTo(other, spot) < 0.6) ? 1 : 0);
      if (!best || score > best.score) best = { path, score };
    }
    return best?.path ?? null;
  }

  private around(to: Spot, w: HenWorld): Spot[] | null {
    const { walker, child: { walker: child } } = this;
    const clear = (a: Spot, b: Spot) => {
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      const t = clamp(((child.x - a.x) * dx + (child.z - a.z) * dz) / (dx * dx + dz * dz || 1));
      return Math.hypot(a.x + dx * t - child.x, a.z + dz * t - child.z) > Math.min(DODGE, gapTo(walker, child) - 0.02);
    };
    if (clear(walker, to) && isClear(walker, to, w.map, 0.18)) return [to];
    for (const side of [1, -1]) {
      const heading = headingTo(walker, child) + side * 1.5;
      const via = { x: walker.x - Math.sin(heading) * 0.55, z: walker.z - Math.cos(heading) * 0.55 };
      if (clear(walker, via) && clear(via, to) && isClear(walker, via, w.map, 0.18) && isClear(via, to, w.map, 0.18)) return [via, to];
    }
    return null;
  }

  /** Staat stil en kijkt over haar schouder. Is hij bijna bij haar, dan gaat ze weer, of ze laat zich toch voeren. */
  private peek(w: HenWorld, gap: number): void {
    const { walker, rig: { pose }, child } = this;
    const heading = headingTo(walker, child.walker);
    const off = wrapAngle(heading - walker.yaw);
    // Alleen haar kop, tot hij te ver achter haar staat.
    if (Math.abs(off) > 1.75) walker.face(heading - Math.sign(off) * 1.3, w.dt);
    else walker.stop(w.dt);
    Object.assign(pose, { look: clamp(off, -1.75, 1.75), nod: -0.05, cock: child.isDown ? -0.35 * Math.sign(off || 1) : 0.08 });
    pose.lift = 0.006;
    if (child.isDown) {
      // Gevallen. Ze blijft kijken tot hij weer staat.
      this.lasts = this.since + 0.6;
      if (Math.sin(w.time * 1.9) > 0) pose.cock *= -1;
      return;
    }
    if (this.since < this.lasts && gap > FEEDS + 0.12) return;
    if (gap > 1.6 && this.since < 7) return;
    if (this.laps <= 0) this.begin('rust');
    else if (gap < 1.2 && this.random() < 0.55) this.begin('hap');
    else this.startLap(w);
  }

  /** Draait zich naar hem toe en wacht tot het blad onder haar snavel hangt. Kijkt links, kijkt rechts, en neemt een hapje. */
  private takeBite(w: HenWorld, gap: number): void {
    const { walker, child } = this;
    const faces = walker.face(headingTo(walker, child.walker), w.dt);
    if (!child.isOffering || !faces || child.isDown) {
      this.watchChild();
      // Duurt het te lang, dan gaat ze maar weer.
      if (this.since > 7) this.startLap(w);
      this.lasts = this.since;
      return;
    }
    if (this.nibble(w, this.since - this.lasts, BITES)) {
      if (this.laps <= 0) this.begin('rust');
      else this.startLap(w);
    }
    // Komt hij te dichtbij, dan schuifelt ze een stukje opzij in plaats van door hem heen te staan.
    if (gap < FEEDS - 0.22) this.startLap(w);
  }

  /** Links, rechts, niemand? Dan gauw een hapje, en daarna kijken alsof er niets gebeurd is. True als ze klaar is. */
  private nibble(w: HenWorld, t: number, bites: number): boolean {
    const { pose } = this.rig;
    if (t < SLY) {
      const side = t < SLY / 2 ? 1 : -1;
      Object.assign(pose, { look: side * 1.15, nod: 0.05, lift: -0.008 });
      return false;
    }
    const end = SLY + bites;
    if (t < end) {
      this.peck(w, smooth(SLY, SLY + 0.25, t) * (1 - smooth(end - 0.15, end, t)), t);
      return false;
    }
    // Wie, ik? Kauwt nog even door.
    const chew = Math.sin((t - end) * 19) * (1 - smooth(0.6, 1, t - end));
    Object.assign(pose, { nod: -0.24 + chew * 0.05, look: 0.9 * smooth(0, 0.3, t - end) });
    if (t > end + 0.5) this.shut = 0.85 * Math.max(0, Math.sin((t - end - 0.5) * 11));
    return t > end + INNOCENT;
  }

  /** Met haar snavel bij de top van het blad, zoveel als `share`. */
  private peck(w: HenWorld, share: number, t: number): void {
    const { rig, child, leafTip } = this;
    const { pose } = rig;
    const tip = child.baby.leafAt(0.9, leafTip);
    const bite = Math.max(0, Math.sin(t * 15));
    if (tip) this.gaze(tip.x, tip.y + 0.02, tip.z);
    else pose.nod = 0.3;
    const near = tip ? gapTo(tip, this.walker) - 0.2 : 0;
    const down = tip ? clamp((rig.floor + 0.41 - tip.y) * 1.6, -0.1, 0.35) : 0.1;
    Object.assign(pose, { nod: (pose.nod * 0.7 + bite * 0.12) * share, look: pose.look * share, bow: down * share, push: bite * 0.012 * share, ahead: clamp(near, -0.03, 0.06) * share });
    // In haar kooi blijft ze een stukje achter de tralies, anders steken haar pluimen erdoorheen.
    if (this.where === 'kooi') Object.assign(pose, { ahead: -0.045 * share, push: 0, bow: pose.bow * 0.5, look: clamp(pose.look, -0.25, 0.25) });
    this.bites = share > 0.5;
    if (bite > 0.9 && share > 0.8 && this.once('hap', 0.36)) {
      this.say(w, 'knabbel', 0.7);
      child.baby.shake(-2.4);
    }
  }

  /** Hij zit. Ze loopt een eindje weg, kijkt, en komt in stukjes toch naar het blad toe. */
  private comeCloser(w: HenWorld, gap: number): void {
    const { walker, child } = this;
    if (!child.isDown || !child.isOffering) {
      walker.face(headingTo(walker, child.walker), w.dt);
      this.watchChild();
      if (this.since > 8) this.endRest(w);
      this.lasts = this.since;
      return;
    }
    const t = this.since - this.lasts;
    const { yaw } = child.walker;
    // Recht voor hem, zo ver dat haar snavel bij het blad komt.
    const plate = { x: child.walker.x - Math.sin(yaw) * FEEDS_LOW, z: child.walker.z - Math.cos(yaw) * FEEDS_LOW };
    const left = gapTo(walker, plate);
    const isThere = left < 0.1 || (gap < FEEDS_LOW + 0.05 && left < 0.25);
    if (!isThere) {
      // Drie passen, stilstaan, kijken. Nog drie passen.
      const steps = t > 1.4 && (t * 0.62) % 1 < 0.55;
      if (steps && isFree(plate, w.map)) {
        if (this.path.length === 0) this.path = [plate];
        this.travel(w, this.path, 0.42);
        this.rig.pose.nod = 0.12;
      } else {
        this.path = [];
        walker.face(headingTo(walker, child.walker), w.dt);
        this.watchChild();
        this.rig.pose.cock = Math.sin(t * 2.1) > 0 ? 0.3 : -0.25;
      }
      this.bitten = 0;
      if (t > 16) this.endRest(w);
      return;
    }
    this.path = [];
    if (!walker.face(headingTo(walker, child.walker), w.dt)) return;
    this.bitten += w.dt;
    if (this.nibble(w, this.bitten, BITES * 1.8)) this.endRest(w);
  }

  private endRest(w: HenWorld): void {
    this.laps = 2 + Math.floor(this.random() * 3);
    this.bitten = 0;
    this.path = [];
    this.startLap(w);
  }

  // --- Klaar, tellen en schrikken ---

  protected override cheer(w: HenWorld, left: number): void {
    super.cheer(w, left);
    if (this.once('juich', 1.6)) this.child.cheer(1.5);
  }

  protected override tellDown(w: HenWorld, count: number): void {
    super.tellDown(w, count);
    this.child.wave();
  }

  override startle(w: HenWorld, from: Spot): void {
    const before = this.fright;
    super.startle(w, from);
    if (this.fright <= before) return;
    this.child.scare(w);
    this.begin('kijk', 1.2);
    for (const { up, sweep } of this.flaps) {
      up.speed += 9;
      sweep.speed -= 6;
    }
  }

  // --- In de kooi ---

  /** Hij zit achter haar kooi en steekt het blad door de tralies. Ze eet uit haar bakje, maar steeds vaker van het blad. */
  protected override inCage(w: HenWorld): void {
    const { child, walker } = this;
    if (!child.isHome || !child.isOffering || !this.chance('blad', [6, 10], w.dt, 4)) {
      this.bitten = 0;
      return super.inCage(w);
    }
    // Kort, want met haar staart naar het deurtje zie je haar pluimen niet. Haar snavel gaat naar het blad dat tussen de tralies door steekt.
    const tip = child.baby.leafAt(0.9, this.leafTip);
    if (!walker.face(tip ? headingTo(walker, tip) : wrapAngle(this.inside.yaw + Math.PI), w.dt)) return;
    this.bitten += w.dt;
    if (this.bitten < 0.7) return this.watchChild();
    const share = smooth(0.7, 1, this.bitten) * (1 - smooth(2.7, 3.1, this.bitten));
    this.peck(w, share, this.bitten);
    if (share < 0.1) this.rig.pose.nod = -0.1;
  }

  // --- Elk beeld ---

  /** Haar pluimen veren mee met alles wat haar kop doet, en gaan van schrik recht overeind. */
  private ruffle(dt: number): void {
    const { rig: { now }, walker, before, fright } = this;
    const quick = dt > 0 ? 1 / dt : 0;
    const drop = clamp(((now.nod - before.nod) * 0.35 + (this.y + now.lift - before.lift) * -2) * quick, -4, 4);
    Object.assign(before, { nod: now.nod, lift: this.y + now.lift });
    const step = Math.sin(this.rig.gait.phase * Math.PI * 4) * clamp(walker.speed);
    // Door het deurtje gaan ze plat, anders komen ze tegen de lat.
    const flat = this.where !== 'kooi' && this.inLane ? 0.45 : 0;
    this.flaps.forEach(({ up, tip, sweep }, i) => {
      const side = i ? 1 : -1;
      const { short, long } = this.tufts[i]!;
      const goal = 0.3 * clamp(fright * 1.5) - flat + step * 0.1 - drop * 0.06 + now.cock * side * 0.2;
      up.update(goal, dt);
      tip.update(up.now * 1.5, dt);
      sweep.update(clamp(walker.speed * 0.3, 0, 0.45) - walker.turning * side * 0.05 + now.look * side * 0.08, dt);
      short.rotation.set(0, -side * sweep.now * 0.6, side * up.now * 0.7);
      long.rotation.set(0, -side * sweep.now, side * clamp(tip.now, -0.7, 0.6));
    });
  }

  private follow(w: HenWorld): void {
    const { lead, child, walker, where } = this;
    // Tijdens verstoppertje is dit dezelfde tuin, maar dan speelt hij niet mee.
    const isHere = w.map.id === 'garden';
    const { baby } = child;
    if (!baby.root.parent && baby.grow(w.simple ? 3 : 4)) {
      this.props.remove(this.herald);
      this.props.add(baby.root);
    }
    this.props.visible = isHere;
    Object.assign(lead, { x: walker.x, z: walker.z, isLoose: where === 'heen' || where === 'start' || where === 'weg', flees: where === 'weg', rests: where === 'start' && this.act === 'rust' && this.cheering <= 0, bites: this.bites });
    lead.beak.copy(this.rig.worldOf('head', PLAN.beak));
    if (isHere) child.update(w, lead);
  }

  override settle(w: HenWorld, chosen: boolean): void {
    super.settle(w, chosen);
    this.begin('wacht');
    [this.laps, this.bitten, this.shut] = [3, 0, 0];
    // Links achter haar, op weg naar haar toe.
    const spot = { x: this.spot.x - 0.95, z: this.spot.z + 0.25 };
    this.child.settle(w, chosen ? { ...spot, yaw: headingTo(spot, this.spot) } : null);
  }

  /** Hij staat vaak pal naast haar als ze naar huis gaat: eerst om hem heen. */
  override leave(...[w, ...how]: Parameters<GameHen['leave']>): void {
    super.leave(w, ...how);
    const [first, ...rest] = this.path;
    if (first && !this.inLane) this.path = [...(this.around(first, w) ?? [first]), ...rest];
  }

  override update(w: HenWorld, chosen: boolean): void {
    this.bites = false;
    this.shut = 0;
    super.update(w, chosen);
    this.ruffle(w.dt);
    const shut = clamp(this.shutting.update(this.shut, w.dt));
    // Knipperen doet ze zelf al. Dit komt er alleen bovenop.
    for (const [i, lid] of this.lids.entries()) {
      const side = i ? 1 : -1;
      lid.rotation.z = -side * Math.max(shut * LID_ANGLE, Math.abs(lid.rotation.z));
    }
    this.follow(w);
  }
}

