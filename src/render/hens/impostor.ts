import * as THREE from 'three';
import { GRAVITY, wrapAngle } from '../../sim/pigeon';
import { clamp, lerp, smooth, type V3 } from '../animals/flesh';
import { Spring } from './fitting';
import { GameHen, type Where } from './hen';
import { HANDLE, TASH_HALF, detectiveHat, magnifier, moustache, wearCoat } from './impostorGear';
import { gapTo, headingTo, type Spot } from '../../sim/walker';
import { isClear, isFree, route } from './route';
import type { CageDoor, HenGuest, HenWorld } from './world';

/** Wat ze aan het doen is. Bij Start: iemand bekijken, haar snor kwijtraken, sporen zoeken of gewoon staan. In de kooi: stro, tralies, eten of staan. */
type Act = 'kijk' | 'snor' | 'spoor' | 'rust' | 'stro' | 'gluur' | 'eet';

/**
 * Waar haar snor is: opgeplakt, los aan één kant, onderweg naar beneden, op het gras, in haar snavel, of op weg terug naar zijn plek.
 */
type Tash = 'vast' | 'los' | 'valt' | 'gras' | 'bek' | 'plakt';

/** De snor op zijn plek boven haar snavel, en als ze hem in de punt van haar snavel heeft. */
const LIP: V3 = [0, 0.42, -0.188];
const NIB: V3 = [0, 0.411, -0.207];
const EYE: V3 = [0.0188, 0.4365, -0.155];
/** Zo ver ligt iets voor haar als ze het zonder stappen kan oprapen. */
const PICK = 0.205;
/** Zo hoog blijft de snor op de sprieten liggen. */
const LIES = 0.04;
/** Een snor is licht: hij dwarrelt meer dan hij valt. */
const DRAG = 7;
/** Haar rechteroog kijkt opzij, dus ze houdt haar kop een stukje van je af. */
const SIDEWAYS = 0.7;

const place = new THREE.Vector3();
const goal = new THREE.Vector3();
const normal = new THREE.Vector3();
const [right, up] = [new THREE.Vector3(), new THREE.Vector3()];
const frame = new THREE.Matrix4();
const turn = new THREE.Quaternion();
const parentTurn = new THREE.Quaternion();
/** Een draaiing met de steel langs `along` en het glas naar `way`, voor zover dat haaks op de steel staat. */
const turned = (along: THREE.Vector3, way: THREE.Vector3): THREE.Quaternion => {
  normal.copy(way).addScaledVector(along, -way.dot(along)).normalize();
  return turn.setFromRotationMatrix(frame.makeBasis(right.crossVectors(along, normal), along, normal));
};
/** Zo draagt ze het glas als ze het niet gebruikt: schuin naar voren, gezien vanuit haar pols. */
const REST = { at: new THREE.Vector3(0.012, -0.035, -0.088), turn: new THREE.Quaternion() };
REST.turn.copy(turned(up.copy(REST.at).normalize(), goal.set(1, 0, 0)));

/** De speurkip. Ze vertrouwt niemand, en haar snor zit niet goed vast. */
export class ImpostorHen extends GameHen {
  private readonly hat = this.rig.wear('head', new THREE.Group());
  private readonly face = this.rig.wear('head', new THREE.Group());
  private readonly tash = moustache();
  private readonly glass = magnifier();
  private act: Act = 'rust';
  private since = 0;
  private lasts = 2;
  /** Wie ze nu bekijkt, en wie ze net had. */
  private suspect: HenGuest | null = null;
  private seen = -99;
  private wander: Spot[] = [];

  private tashIs: Tash = 'vast';
  private tashClock = 0;
  /** Hoe scheef hij zit. Dat verandert elke keer dat ze hem weer opplakt. */
  private tilt = 0;
  private side = 1;
  private readonly swing = new Spring(9, 0.12);
  private readonly fall = new THREE.Vector3();
  private readonly from = { at: new THREE.Vector3(), turn: new THREE.Quaternion() };
  private pickClock = -1;
  private detour = false;

  /** Waar het glas heen moet, in de wereld, en welke kant het op kijkt. `lens` is hoe ver het daar al is. */
  private aim: { at: THREE.Vector3; way: THREE.Vector3 } | null = null;
  private readonly aimAt = { at: new THREE.Vector3(), way: new THREE.Vector3() };
  private lens = 0;
  private squint = 0;
  private readonly wide = new Spring(24, 0.35);
  private readonly hatUp = new Spring(20, 0.3);
  private readonly hatTip = new Spring(16, 0.22);

  constructor(door: CageDoor) {
    super('impostor', 'grey', door);
    wearCoat(this.rig);
    this.hat.position.set(0, 0.4495, -0.145);
    this.hat.add(detectiveHat());
    this.face.add(this.tash);
    this.rig.hold('R', this.glass.root);
  }

  // --- Wat ze doet ---

  private begin(act: Act, lasts: number): void {
    [this.act, this.since, this.lasts] = [act, 0, lasts];
    this.wander = [];
  }

  private between(low: number, high: number): number {
    return low + this.random() * (high - low);
  }

  protected override become(where: Where): void {
    super.become(where);
    this.begin('rust', where === 'start' ? 0.5 : 2);
    if (where === 'weg' && this.tashIs !== 'vast') this.stick();
  }

  protected override atStart(w: HenWorld): void {
    // Zolang ze juicht, wacht de rest.
    if (this.cheering > 0) return;
    this.since += w.dt;
    if (w.count !== null) return this.countdown(w);
    if (this.act !== 'snor' && this.tashIs !== 'vast' && this.tashIs !== 'plakt') this.begin('snor', 20);
    if (this.act === 'kijk') this.inspect(w);
    else if (this.act === 'snor') this.loseTash(w);
    else if (this.act === 'spoor') this.track(w);
    else if (this.settled(w)) this.doubt(w);
    if (this.since > this.lasts) this.choose(w);
  }

  private choose(w: HenWorld): void {
    const dice = this.random();
    const { act } = this;
    if (act === 'kijk' && dice < 0.55) return this.begin('snor', 20);
    if (act !== 'kijk' || dice > 0.8) {
      this.suspect = this.nextSuspect(w);
      if (this.suspect && dice > 0.22) {
        this.seen = this.suspect.id;
        return this.begin('kijk', this.between(4.6, 6));
      }
    }
    if (act !== 'spoor' && dice < 0.75) return this.begin('spoor', this.between(5, 7));
    this.begin('rust', this.between(2.5, w.calm ? 7 : 4.5));
  }

  /** Iemand anders dan net. Is er niemand, dan houdt ze wie er kijkt in de gaten. */
  private nextSuspect(w: HenWorld): HenGuest | null {
    const near = w.guests.filter((guest) => gapTo(guest, this.walker) < 5).sort((a, b) => gapTo(a, this.walker) - gapTo(b, this.walker));
    const watcher = { ...w.camera, y: Math.max(0, w.camera.y - 0.6), id: -1, yaw: 0, pecks: 0, ready: false };
    return near.find(({ id }) => id !== this.seen) ?? near[0] ?? (gapTo(watcher, this.walker) < 6 ? watcher : null);
  }

  /** Bekijkt iemand door het glas: van zijn poten naar boven, en dan knikt ze. Ze gelooft er niets van. */
  private inspect(w: HenWorld): void {
    const { rig, walker, since } = this;
    const suspect = w.guests.find(({ id }) => id === this.suspect?.id) ?? this.suspect;
    if (!suspect || gapTo(suspect, walker) > 6) return this.begin('rust', 1.5);
    this.suspect = suspect;
    const { pose } = rig;
    walker.face(headingTo(walker, suspect) + 0.3, w.dt);
    const leave = this.lasts - 1.7;
    const scan = smooth(0.7, leave - 0.3, since + Math.sin(since * 2.6) * 0.22);
    const deep = smooth(0.1, 0.6, since) * (1 - smooth(leave, leave + 0.35, since) * 0.65);
    pose.bow = deep * lerp(0.5, 0.2, scan);
    pose.push = deep * 0.03;
    pose.lift = -deep * lerp(0.022, 0.0, scan);
    pose.ahead = deep * 0.022;
    pose.tail = deep * 0.2;
    const bearing = wrapAngle(headingTo(walker, suspect) - walker.yaw);
    pose.look = clamp(bearing + SIDEWAYS * smooth(0.2, 0.7, since), -1.2, 1.2);
    const height = suspect.y + lerp(0.03, 0.42, scan);
    const pitch = Math.atan2(this.y + 0.4 - height, Math.max(0.3, gapTo(walker, suspect)));
    pose.nod = clamp(pitch * 0.8, -0.35, 0.6) - pose.bow * 0.75;
    pose.cock = Math.sin(since * 1.7) * 0.12 * deep - 0.1 * deep;
    if (since > 0.15 && since < leave + 0.75) this.peer(suspect.x, height, suspect.z);
    if (since > 0.4 && this.once('speur', 7)) this.say(w, 'speur');
    this.squint = 0.25 + 0.3 * smooth(leave - 0.6, leave, since);
    // En dan dat knikje: ja ja. Eén, twee.
    for (const [i, at] of [leave + 0.15, leave + 0.6].entries()) if (since > at && since < at + 0.2 && this.once(`knik${i}`, 1.5)) {
      rig.kick('nod', 7);
      rig.kick('push', 0.5);
      if (i === 0) this.say(w, 'tok', 0.5);
    }
  }

  /** Laat los, bungelt, valt. Ze schrikt, kijkt of iemand het zag, en plakt hem er snel weer op. */
  private loseTash(w: HenWorld): void {
    const { rig, since } = this;
    const { pose } = rig;
    if (this.tashIs === 'vast' && since < 1) {
      this.side = this.random() < 0.5 ? -1 : 1;
      this.tashTo('los');
      this.swing.put(0);
      this.say(w, 'snor-plop');
    }
    if (this.tashIs === 'los') {
      // Ze heeft nog niets door, tot hij langs haar snavel zwiept.
      const notice = smooth(0.7, 1.1, since);
      this.walker.stop(w.dt);
      pose.look = lerp(Math.sin(since * 2) * 0.25, -this.side * 0.3, notice);
      pose.cock = this.side * 0.3 * notice;
      pose.nod = 0.22 * notice;
      this.squint = 0.4 - 0.4 * notice;
      if (this.tashClock > 1.75) this.drop(new THREE.Vector3(0, 0, 0));
    } else if (this.tashIs === 'valt') {
      pose.nod = 0.45;
      this.pickClock = -1;
    } else if (this.tashIs === 'gras' && this.tashClock < (w.calm ? 1.2 : 1.9)) {
      // O nee. Heeft iemand dat gezien?
      const t = this.tashClock;
      if (t > 0.25 && this.once('ontmaskerd', 3)) {
        this.say(w, 'schrik', 0.5);
        this.wide.speed += 9;
        this.hatUp.speed += 0.5;
        if (!w.calm) this.jump(0.95);
      }
      pose.nod = t < 0.25 ? 0.75 : -0.22;
      pose.puff = smooth(0.2, 0.3, t) * (1 - smooth(0.9, 1.5, t));
      pose.look = t < 0.6 ? 0 : t < 1.05 ? 0.95 : -0.95;
      pose.open = 0.3 * pose.puff;
      this.squint = 0;
    } else if (this.pickUp(w, true)) this.begin('rust', this.between(2.2, 4));
  }

  /** Zoekt met haar glas vlak boven het gras naar sporen, een paar pasjes verderop. */
  private track(w: HenWorld): void {
    const { walker, since } = this;
    if (since < 0.1 && this.wander.length === 0) {
      const start = this.random() * Math.PI * 2;
      this.wander = [0, 1.3, 2.4].map((more) => ({ x: this.spot.x + Math.sin(start + more) * 0.38, z: this.spot.z + Math.cos(start + more) * 0.38 }))
        .filter((spot, i, list) => isFree(spot, w.map) && isClear(i ? list[i - 1]! : walker, spot, w.map));
      if (this.wander.length === 0) return this.begin('rust', 2);
    }
    const ending = since > this.lasts - 1;
    if (ending || this.wander.length === 0) walker.stop(w.dt);
    // Steeds een stukje, en dan even goed kijken.
    else if (Math.sin(since * 2.3) > -0.25) walker.go(this.wander, w.dt, 0.3);
    else walker.stop(w.dt);
    const low = smooth(0, 0.6, since) * (1 - smooth(this.lasts - 1, this.lasts - 0.5, since));
    this.overGround(low, Math.sin(since * 1.9) * 0.05);
    if (since > 0.6 && this.once('speur', 9)) this.say(w, 'speur', 0.6);
  }

  /** Gebukt, met het glas tussen haar oog en de grond. */
  private overGround(low: number, aside: number): void {
    const { rig, walker } = this;
    Object.assign(rig.pose, { bow: 0.62 * low, nod: 0.25 * low, lift: -0.02 * low, look: 0.35 * low + aside * 3, tail: 0.25 * low, push: 0.02 * low });
    this.squint = 0.3;
    if (low < 0.35) return;
    const [ahead, over] = [0.27, 0.05 + aside];
    const { yaw } = walker;
    const floor = this.y + 0.02;
    const spot = place.set(walker.x - Math.sin(yaw) * ahead + Math.cos(yaw) * over, floor, walker.z - Math.cos(yaw) * ahead - Math.sin(yaw) * over);
    const eye = rig.worldOf('head', EYE);
    this.aimAt.way.copy(spot).sub(eye).normalize();
    this.aimAt.at.copy(eye).lerp(spot, 0.55);
    this.aim = this.aimAt;
  }

  /** Staat stil, vertrouwt het niet, en kijkt om zich heen. */
  private doubt(w: HenWorld): void {
    const { pose } = this.rig;
    const beat = Math.floor(w.time / 1.35);
    const glance = Math.sin(beat * 12.9898) * 43758.5453;
    const way = (glance - Math.floor(glance)) * 2 - 1;
    pose.look = way * (w.calm ? 0.5 : 0.9);
    pose.nod = Math.abs(way) > 0.7 ? 0.12 : 0;
    pose.aside = Math.sin(w.time * 0.7) * 0.008;
    pose.lean = Math.sin(w.time * 0.7) * 0.03;
    this.squint = 0.5;
  }

  /** Nog even en het begint. Iedereen is verdacht: glas voor haar oog, dat bij elke tel groter wordt. */
  private countdown(w: HenWorld): void {
    if (this.tashIs !== 'vast' && this.tashIs !== 'plakt') this.stick();
    this.begin('rust', 1);
    const suspect = this.nextSuspect(w);
    if (!suspect) return void this.settled(w);
    const { rig, walker } = this;
    walker.face(headingTo(walker, suspect) + 0.3, w.dt);
    rig.pose.look = clamp(wrapAngle(headingTo(walker, suspect) - walker.yaw) + SIDEWAYS, -1.2, 1.2);
    rig.pose.bow = 0.18;
    rig.pose.nod = -0.12;
    this.peer(suspect.x, suspect.y + 0.3, suspect.z);
    // Bij elke tel gaat haar oog wijd open.
    this.squint = 0.5 - this.wide.now * 2.4;
  }

  protected override tellDown(w: HenWorld, count: number): void {
    super.tellDown(w, count);
    this.wide.speed += 7;
    this.hatUp.speed += 0.3;
  }

  /** Ze zwaait met haar glas en licht haar hoed: goed gezien. */
  protected override cheer(w: HenWorld, left: number): void {
    super.cheer(w, left);
    const { pose } = this.rig;
    const wave = Math.sin(left * 26);
    Object.assign(pose, { open: 0.75, flapR: 0.95 + wave * 0.25, reachR: 0.35 + wave * 0.2, flapL: 0.7 + wave * 0.35, cock: wave * 0.12 });
    this.aim = null;
    this.squint = 0;
    this.hatUp.speed += w.dt * 2.2;
  }

  protected override scared(w: HenWorld, left: number): void {
    super.scared(w, left);
    this.aim = null;
    this.squint = 0;
  }

  /** Van schrik schiet haar snor los. Onderweg houdt ze hem net tegen. */
  override startle(w: HenWorld, from: Spot): void {
    const before = this.fright;
    super.startle(w, from);
    if (this.fright <= before) return;
    this.hatUp.speed += 0.9;
    this.hatTip.speed += 3;
    this.wide.speed += 9;
    this.begin('rust', 0.6);
    if (this.where === 'start' && (this.tashIs === 'vast' || this.tashIs === 'los')) {
      const away = headingTo(from, this.walker) + (this.random() - 0.5);
      this.drop(new THREE.Vector3(-Math.sin(away) * 0.5, 1.5, -Math.cos(away) * 0.5));
      this.say(w, 'snor-plop');
    }
  }

  override rattled(w: HenWorld, strength: number): void {
    super.rattled(w, strength);
    if (!w.calm && this.where === 'kooi') this.hatUp.speed += 0.5 * strength;
  }

  // --- In de kooi ---

  protected override inCage(w: HenWorld): void {
    this.since += w.dt;
    if (this.clock < 2.6) this.act = 'eet';
    if (this.since > this.lasts) {
      const acts = (['stro', 'gluur', 'eet', 'rust', 'rust'] as const).filter((act) => act !== this.act);
      const next = acts[Math.floor(this.random() * acts.length)]!;
      this.begin(next, { stro: this.between(4, 7), gluur: this.between(3.5, 6), eet: 2.6, rust: this.between(2.5, 6) }[next]);
    }
    const { rig, walker, since, lasts } = this;
    if (this.act === 'eet') return this.eat(w);
    if (this.act === 'stro') {
      // Stukje bij beetje het hele stro langs, van links naar rechts.
      walker.face(this.inside.yaw + Math.sin(since * 0.8 + this.lasts) * 0.55 - 0.15, w.dt);
      const low = smooth(0, 0.5, since) * (1 - smooth(lasts - 0.5, lasts, since));
      this.overGround(low, Math.sin(since * 1.6) * 0.03);
      if (this.once('speur', 14)) this.say(w, 'speur', 0.4);
      return;
    }
    if (this.act === 'gluur') {
      const guest = this.nearest(w, 5) ?? w.camera;
      const bearing = clamp(wrapAngle(headingTo(walker, guest) - this.inside.yaw), -0.6, 0.6);
      walker.face(this.inside.yaw + bearing + 0.35, w.dt);
      const near = smooth(0, 0.5, since) * (1 - smooth(lasts - 0.6, lasts, since));
      Object.assign(rig.pose, { bow: 0.2 * near, ahead: 0.03 * near, push: 0.04 * near, look: clamp(wrapAngle(headingTo(walker, guest) - walker.yaw) + SIDEWAYS * near, -1.1, 1.1), nod: -0.1 * near, cock: Math.sin(since * 1.3) * 0.15 * near });
      if (near > 0.3) this.peer(guest.x, guest.y + 0.3, guest.z);
      this.squint = 0.3 + 0.3 * Math.sin(since * 1.1);
      return;
    }
    if (walker.face(this.inside.yaw + Math.sin(w.time * 0.31) * 0.6, w.dt)) this.doubt(w);
  }

  // --- De snor ---

  private tashTo(is: Tash): void {
    [this.tashIs, this.tashClock] = [is, 0];
  }

  /** Hij laat helemaal los en gaat verder als een gewoon ding in de tuin. */
  private drop(speed: THREE.Vector3): void {
    this.toGarden();
    this.fall.copy(speed);
    this.tashTo('valt');
    this.pickClock = -1;
  }

  /** Maakt hem los van haar kop zonder dat hij verspringt. */
  private toGarden(): void {
    this.rig.stand.updateWorldMatrix(true, true);
    this.props.attach(this.tash);
  }

  /** In één veeg weer op zijn plek, waar hij ook was. */
  private stick(): void {
    this.face.attach(this.tash);
    this.from.at.copy(this.tash.position);
    this.from.turn.copy(this.tash.quaternion);
    this.tashTo('plakt');
    this.pickClock = -1;
  }

  /** Loopt naar de snor, raapt hem op, gooit hem omhoog en klopt hem vast. Geeft true terug als hij weer zit. */
  private pickUp(w: HenWorld, pats: boolean): boolean {
    const { rig, walker } = this;
    const { pose } = rig;
    const { position } = this.tash;
    if (this.tashIs === 'valt' || this.tashIs === 'los') {
      if (this.tashIs === 'los') this.stick();
      walker.stop(w.dt);
      return false;
    }
    if (this.tashIs === 'gras') {
      const gap = gapTo(walker, position);
      if (this.pickClock < 0) {
        const heading = headingTo(walker, position);
        const near = { x: position.x + Math.sin(heading) * PICK, z: position.z + Math.cos(heading) * PICK };
        // Ligt hij te ver weg of tegen een voerbak aan, of moet ze in de rij, dan zit hij in één veeg weer vast.
        if (gap > 1.4 || !isFree(near, w.map) || (this.isExtra && w.count !== null)) this.stick();
        // Binnen negen centimeter vindt een lopende kip zichzelf al aangekomen, dus dan reikt ze het laatste stukje.
        const isThere = gap < PICK + 0.095 ? walker.face(heading, w.dt) : (walker.go([near], w.dt, 0.75), false);
        pose.nod = 0.4;
        if (!isThere) return false;
        this.pickClock = 0;
      }
      this.pickClock += w.dt;
      walker.stop(w.dt);
      const down = smooth(0, 0.24, this.pickClock);
      Object.assign(pose, { nod: down * 1.05, bow: down * 0.78, lift: -down * 0.03, ahead: clamp(gap - PICK, -0.05, 0.05) * down });
      if (this.pickClock > 0.3) {
        this.say(w, 'pik', 0.8);
        this.face.attach(this.tash);
        this.tashTo('bek');
      }
      return false;
    }
    walker.stop(w.dt);
    if (this.tashIs === 'bek') {
      const t = this.tashClock;
      // Omhoog met die kop, en een zwieper.
      Object.assign(pose, { nod: lerp(0.9, -0.05, smooth(0.05, 0.45, t)) - 0.5 * smooth(0.5, 0.58, t), bow: 0.6 * (1 - smooth(0, 0.4, t)) - 0.12 * smooth(0.5, 0.6, t) });
      if (t > 0.6) this.stick();
      return false;
    }
    if (this.tashIs === 'plakt') {
      pose.nod = -0.35;
      return false;
    }
    if (this.pickClock < 0) this.pickClock = 0;
    this.pickClock += w.dt;
    const t = this.pickClock;
    if (!pats || t > 1.15) {
      this.pickClock = -1;
      return true;
    }
    // Aankloppen met haar linkervleugel: tik, tik. Ziet niemand iets van.
    const reach = smooth(0, 0.22, t) * (1 - smooth(0.85, 1.1, t));
    const pat = Math.max(0, Math.sin(t * 15)) * reach;
    Object.assign(pose, { open: 0.5 * reach, flapL: 1.0 * reach, reachL: (1.75 + pat * 0.35) * reach, flapR: -0.35 * reach, nod: 0.18 * reach, look: 0.45 * reach, cock: -0.12 * reach });
    if (pat > 0.8 && this.once('klop', 0.25)) {
      rig.kick('nod', 2.5);
      this.say(w, 'snor-plak', 0.4);
    }
    return false;
  }

  private moveTash(w: HenWorld): void {
    const { tash } = this;
    this.tashClock += w.dt;
    if (this.tashIs === 'vast') {
      tash.position.set(...LIP);
      tash.rotation.set(0, 0, this.tilt + Math.sin(w.time * 31) * 0.02 * clamp(this.walker.speed));
    } else if (this.tashIs === 'los') {
      // Hangt nog aan één punt, en slingert daar omheen.
      const peel = smooth(0, 0.35, this.tashClock);
      const angle = this.swing.update(this.side * peel * 1.35, w.dt) + this.tilt * (1 - peel);
      const end = this.side * TASH_HALF * peel;
      tash.position.set(LIP[0] + end - Math.cos(angle) * end, LIP[1] - Math.sin(angle) * end, LIP[2] - 0.004 * peel);
      tash.rotation.set(0, 0.25 * this.side * peel, angle);
    } else if (this.tashIs === 'bek') {
      const settle = 1 - Math.exp(-w.dt * 25);
      tash.position.lerp(place.set(...NIB), settle);
      tash.quaternion.slerp(turn.setFromEuler(new THREE.Euler(0.3, 0, this.side * 0.25 + Math.sin(this.tashClock * 22) * 0.18)), settle);
    } else if (this.tashIs === 'plakt') {
      const t = clamp(this.tashClock / 0.24);
      const arc = Math.sin(t * Math.PI) * 0.035;
      tash.position.lerpVectors(this.from.at, place.set(...LIP), t * t);
      tash.position.z -= arc;
      tash.position.y += arc;
      tash.quaternion.slerpQuaternions(this.from.turn, turn.setFromEuler(new THREE.Euler(0, 0, this.nextTilt())), t);
      if (t < 1) return;
      this.tilt = this.nextTilt();
      this.tashTo('vast');
      this.say(w, 'snor-plak');
      this.rig.kick('nod', 5);
      this.rig.kick('squash', 2);
    } else if (this.tashIs === 'valt') {
      const { fall } = this;
      const still = Math.exp(-w.dt * DRAG);
      fall.x *= still;
      fall.z *= still;
      fall.y = fall.y > 0 ? fall.y - GRAVITY * w.dt : fall.y * still - GRAVITY * w.dt;
      tash.position.addScaledVector(fall, w.dt);
      // Dwarrelt heen en weer als een veertje.
      const flutter = Math.sin(this.tashClock * 13);
      tash.position.x += flutter * w.dt * 0.16;
      tash.rotation.set(tash.rotation.x + (-1.35 - tash.rotation.x) * (1 - still) * 0.5, tash.rotation.y + w.dt * 2.2 * this.side, flutter * 0.5);
      const ground = w.floor(tash.position.x, tash.position.z) + LIES;
      if (tash.position.y > ground) return;
      tash.position.y = ground;
      this.tashTo('gras');
    } else {
      // Veert nog even na op de sprieten.
      const bounce = Math.exp(-this.tashClock * 9) * Math.sin(this.tashClock * 28);
      tash.position.y = w.floor(tash.position.x, tash.position.z) + LIES + bounce * 0.006;
      tash.rotation.set(-1.35 + bounce * 0.2, tash.rotation.y, tash.rotation.z * Math.exp(-w.dt * 10));
    }
  }

  /** Elke keer anders scheef. */
  private nextTilt(): number {
    return this.side * (0.16 + 0.2 * Math.abs(Math.sin(this.tilt * 57 + 1.7)));
  }

  // --- Het glas en de hoed ---

  /** Brengt het glas voor haar oog, naar deze plek toe gekeerd. */
  private peer(x: number, y: number, z: number): void {
    const eye = this.rig.worldOf('head', EYE);
    this.aimAt.way.set(x, y, z).sub(eye).normalize();
    // Net voorbij de rand van haar hoed.
    this.aimAt.at.copy(eye).addScaledVector(this.aimAt.way, 0.064).y -= 0.004;
    this.aim = this.aimAt;
  }

  /** Zet het glas neer, nu haar vleugel op zijn plek staat. In haar poot gaat de steel altijd door haar pols. */
  private moveGlass(dt: number): void {
    const { rig, glass: { root }, aim } = this;
    this.lens += ((aim ? 1 : 0) - this.lens) * (1 - Math.exp(-dt * (aim ? 9 : 7)));
    const hand = root.parent!;
    // Bukt ze, dan houdt ze het glas omhoog: anders sleept het over de grond.
    const level = turn.setFromAxisAngle(right.set(1, 0, 0), clamp(rig.now.bow, 0, 1) * 1.1);
    root.position.copy(REST.at).applyQuaternion(level);
    root.quaternion.copy(level).multiply(REST.turn);
    let near = 0;
    if (this.lens > 0.01) {
      hand.updateWorldMatrix(true, false);
      hand.getWorldPosition(place);
      const { at, way } = this.aimAt;
      up.copy(at).sub(place);
      const far = Math.min(up.length(), HANDLE - 0.006);
      up.normalize();
      goal.copy(place).addScaledVector(up, far);
      turned(up, way).premultiply(hand.getWorldQuaternion(parentTurn).invert());
      const share = smooth(0, 1, this.lens);
      root.position.lerp(hand.worldToLocal(goal), share);
      root.quaternion.slerp(turn, share);
      root.updateWorldMatrix(false, false);
      near = smooth(0.12, 0.075, root.getWorldPosition(goal).distanceTo(rig.worldOf('head', EYE)));
    }
    this.glass.show(near * clamp(1 + this.wide.update(0, dt), 0.6, 1), clamp(this.squint), Math.sin(this.since * 2.1) * near);
  }

  protected override always(w: HenWorld): void {
    this.moveTash(w);
    const { pose } = this.rig;
    if (this.aim) {
      // Haar vleugel gaat mee omhoog, als een arm.
      const eyeward = smooth(0.24, 0.36, this.aimAt.at.y - this.y);
      Object.assign(pose, { open: Math.max(pose.open, 0.5), flapR: lerp(0.15, 1.05, eyeward), reachR: lerp(1.0, 1.15, eyeward), flapL: Math.min(pose.flapL, -0.4) });
    }
    const { hat, hatUp, hatTip } = this;
    // De hoed ligt los op haar kop. Bij een sprong komt hij even los.
    const lift = Math.max(0, hatUp.update(0, w.dt));
    if (hatUp.now < 0) hatUp.put(0);
    hat.position.y = 0.4495 + lift;
    hat.rotation.set(-hatTip.update(this.rig.now.nod * -0.03, w.dt) - lift * 3, 0, Math.sin(w.time * 9) * lift * 2);
  }

  /** Met een hoed op past ze net onder het deurtje door. */
  protected override jump(speed: number): void {
    super.jump(this.inLane ? Math.min(speed, 1.55) : speed);
  }

  protected override land(w: HenWorld, speed: number): void {
    super.land(w, speed);
    this.hatUp.speed += speed * 0.28;
    this.hatTip.speed += speed * 0.8;
  }

  // --- Overal netjes weg kunnen ---

  /** Zonder snor gaat ze nergens heen. */
  protected override travel(w: HenWorld, path: Spot[], pace: number): boolean {
    if (this.fright > 0 || this.where === 'weg' || this.tashIs === 'vast' || this.tashIs === 'plakt') {
      // Van waar ze hem opraapte, kan de weg anders lopen.
      if (this.detour && path[0] && !this.inLane) path.unshift(...route(this.walker, path[0], w.map).slice(0, -1));
      this.detour = false;
      return super.travel(w, path, pace);
    }
    this.detour = true;
    this.pickUp(w, false);
    return false;
  }

  override settle(w: HenWorld, chosen: boolean): void {
    this.face.add(this.tash);
    this.tashTo('vast');
    [this.lens, this.pickClock, this.aim] = [0, -1, null];
    this.begin('rust', 1 + this.random() * 1.5);
    super.settle(w, chosen);
    this.moveGlass(0);
  }

  override update(w: HenWorld, chosen: boolean): void {
    this.aim = null;
    this.squint = 0.35;
    super.update(w, chosen);
    this.moveGlass(w.dt);
  }
}
