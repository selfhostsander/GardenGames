import { wrapAngle } from '../../sim/pigeon';
import { clamp, smooth } from '../animals/flesh';
import { Spring } from './fitting';
import { GameHen, type Where } from './hen';
import { BOX, onlyLegs, wearBox } from './hideGear';
import { gapTo, headingTo, type Spot } from '../../sim/walker';
import { isClear, isFree } from './route';
import type { Heed } from './uproar';
import type { CageDoor, HenWorld } from './world';

/**
 * Wat er met de doos gebeurt als je kijkt: niets, haar ogen komen in de spleet, haar tenen komen eronderuit, haar kam duikt
 * weg, of hij bibbert. In de kooi eet ze ook.
 */
type Act = 'stil' | 'gluur' | 'tenen' | 'kam' | 'bibber' | 'eet';

/** Zo ver zakt ze door haar poten tot de doos op de grond staat. */
const SIT = -BOX.low;
/** Verder dan dit gaat ze niet van haar plek, en zoveel ruimte heeft de doos nodig. */
const ROAM = 0.8;
const ROOM = 0.25;
/** Zo snel gaat ze stiekem, en zo lang wacht ze voor ze durft. */
const [SNEAK, DARE] = [0.85, 0.35];
/** Hoger springen kan niet: dan stoot de doos zijn kleppen aan de deurpost. */
const HIGHEST = 0.95;
/** De punten van de doos die je kunt zien, ruim genomen: ze staat al stil voor hij in beeld komt. */
const EDGES = [[0, 0.25, 0], [0, 0.55, 0], [0, 0, 0], [0.36, 0.25, 0], [-0.36, 0.25, 0], [0, 0.25, 0.36], [0, 0.25, -0.36]] as const;

/** De kip van verstoppertje. Ze zit in een doos en denkt dat niemand dat weet. Kijk je weg, dan is ze net ergens anders. */
export class HideHen extends GameHen {
  private readonly box = wearBox(this.rig);
  protected override readonly pace = { out: 1.6, home: 1.9, ahead: 2.1 };
  private act: Act = 'stil';
  private since = 0;
  private lasts = 2;
  private watched = true;
  /** Hoe lang er al niemand kijkt, en hoe lang ze daarna nog blijft zitten. */
  private alone = 0;
  private waits = DARE;
  private sneaks: Spot[] = [];
  private arrived = false;
  /** In de kooi: staat de doos met zijn rug naar voren? */
  private turned = false;

  /** Hoe diep haar ogen weggedoken zijn (1 is helemaal), waar ze naar kijken, en hoe ver ze dicht zijn. */
  private ducked = 1;
  private shut = 0;
  private stare: { x: number; y: number; z: number } | null = null;
  private readonly duck = new Spring(17, 0.72);
  private readonly left = new Spring(18, 0.8);
  private readonly up = new Spring(18, 0.8);
  private readonly lid = new Spring(38, 0.9);
  /** De kam zakt in de doos, en wiebelt. */
  private crest = 0;
  private readonly crestAt = new Spring(16, 0.32);
  private readonly crestTip = new Spring(15, 0.16);
  private readonly flaps = [new Spring(13, 0.16), new Spring(12, 0.17), new Spring(15, 0.15), new Spring(14, 0.16)] as const;
  private flapping = 0;

  constructor(door: CageDoor) {
    super('hide', 'white', door);
    onlyLegs(this.rig);
    // Achterin, zodat de doos naast haar bakje neer kan komen en ze zich om kan draaien.
    Object.assign(this.inside, this.local(0, -0.09));
  }

  private begin(act: Act, lasts: number): void {
    [this.act, this.since, this.lasts] = [act, 0, lasts];
  }

  private between(low: number, high: number): number {
    return low + this.random() * (high - low);
  }

  private choose(acts: Act[]): void {
    const others = acts.filter((act) => act !== this.act);
    const next = others[Math.floor(this.random() * others.length)]!;
    this.begin(next, { stil: this.between(2.2, 5), gluur: this.between(4, 6), tenen: this.between(3, 4), kam: 2.6, bibber: 1.5, eet: 4.2 }[next]);
  }

  protected override become(where: Where): void {
    super.become(where);
    this.begin(where === 'kooi' ? 'eet' : 'stil', where === 'kooi' ? 3.4 : 1.6);
    [this.sneaks, this.alone, this.watched, this.turned] = [[], 0, true, false];
  }

  private isSeen(w: HenWorld): boolean {
    const { x, z } = this.walker;
    return EDGES.some(([dx, dy, dz]) => w.sees(x + dx, this.y + dy, z + dz));
  }

  // --- Bij Start ---

  protected override atStart(w: HenWorld): void {
    this.since += w.dt;
    const seen = this.isSeen(w);
    // Tijdens het juichen en tellen doet ze gewoon mee.
    if (this.fright > 0 || this.cheering > 0 || w.count !== null) {
      this.walker.stop(w.dt);
      this.rig.pose.lift = SIT;
      if (w.count !== null) this.peepAt(w, 0);
      this.watched = seen;
      return;
    }
    if (seen && !this.watched) this.freeze(w);
    this.watched = seen;
    if (seen) {
      this.alone = 0;
      return this.sit(w, ['stil', 'stil', 'gluur', 'gluur', 'tenen', 'kam', 'bibber']);
    }
    this.sneak(w);
  }

  /** Betrapt. Ze staat al stil, alleen de doos wiebelt nog een beetje na. */
  private freeze(w: HenWorld): void {
    const { rig, walker } = this;
    const moved = this.alone > DARE && rig.now.lift > SIT * 0.7;
    Object.assign(walker, { speed: 0, turning: 0 });
    this.sneaks = [];
    [this.arrived, this.waits] = [false, DARE];
    rig.pose.lift = SIT;
    rig.snap();
    if (moved) {
      rig.kick('lean', (this.random() < 0.5 ? -1 : 1) * 0.9);
      this.shakeFlaps(3);
      this.crestTip.speed += 5;
      this.say(w, 'doos-tok', 0.35);
    }
    // Heel onschuldig: eerst niets, en pas daarna kijkt ze of je het zag.
    this.duck.put(1);
    this.begin('stil', this.between(1, 2));
  }

  /** Niemand kijkt. Voetjes uit, een stukje verderop, en weer zitten. */
  private sneak(w: HenWorld): void {
    const { walker, rig } = this;
    this.alone += w.dt;
    this.peepAt(w, 0);
    if (this.alone < this.waits) {
      // Met de spleet naar waar jij straks weer kijkt.
      const isTurned = !this.arrived || walker.face(headingTo(walker, w.camera), w.dt);
      if (isTurned) walker.stop(w.dt);
      rig.pose.lift = isTurned ? SIT : 0.014;
      return;
    }
    this.arrived = false;
    if (this.sneaks.length === 0) {
      const goal = this.hideout(w);
      if (!goal) {
        this.waits = this.alone + 1;
        return void (rig.pose.lift = SIT);
      }
      this.sneaks = [goal];
      this.say(w, 'doos-schuif', 0.6);
    }
    if (!this.waddle(w, this.sneaks, SNEAK)) return;
    // Even bijkomen en dan verder.
    this.arrived = true;
    this.waits = this.alone + this.between(1.2, 3.4);
  }

  /** Een plekje in de buurt waar de doos past, uit de weg van iedereen. */
  private hideout(w: HenWorld): Spot | null {
    for (let i = 0; i < 14; i++) {
      const [angle, far] = [this.random() * Math.PI * 2, Math.sqrt(this.random()) * ROAM];
      const spot = { x: this.spot.x + Math.sin(angle) * far, z: this.spot.z + Math.cos(angle) * far };
      const isBusy = [...w.guests, ...w.others].some((other) => gapTo(other, spot) < 0.55);
      if (!isBusy && gapTo(spot, this.walker) > 0.25 && isFree(spot, w.map, ROOM) && isClear(this.walker, spot, w.map, ROOM)) return spot;
    }
    return null;
  }

  /** De doos waggelt op haar poten: bij elke stap helt hij naar de voet die staat. */
  private waddle(w: HenWorld, path: Spot[], pace: number): boolean {
    const { rig } = this;
    const isThere = this.walker.go(path, w.dt, pace);
    // Door haar deurtje past de doos maar net, dus daar waggelt ze bijna niet.
    const share = clamp(this.walker.speed / 0.5) * (this.where !== 'kooi' && this.inLane ? 0.35 : 1);
    const step = Math.sin(rig.gait.phase * Math.PI * 2);
    Object.assign(rig.pose, { lift: isThere ? SIT : 0.014, lean: step * 0.085 * share, twist: Math.sin(rig.gait.phase * Math.PI * 2 + 0.8) * 0.07 * share, bow: 0.04 * share });
    return isThere;
  }

  /** Iemand kijkt. Dit is gewoon een doos. */
  private sit(w: HenWorld, acts: Act[]): void {
    const { rig, walker, since, lasts } = this;
    const { pose } = rig;
    walker.stop(w.dt);
    pose.lift = SIT;
    const share = smooth(0, 0.4, since) * (1 - smooth(lasts - 0.4, lasts, since));
    if (this.act === 'gluur') {
      // Omhoog, links, rechts, en dan recht naar jou. Knipper.
      const t = since - 0.3;
      this.peepAt(w, t > 0 && since < lasts - 0.5 ? 0 : 1);
      if (t < 1.5) this.glance(t < 0.8 ? 0.75 : -0.75);
      this.shut = Math.max(blinkAt(t, 1.9), blinkAt(t, 2.2), blinkAt(t, 3.6));
      if (t > 2.6 && t < 3.3) this.shut = 0.42;
    } else if (this.act === 'tenen') {
      // Wipt de rand op, en daar komt een voet. Even voelen, en gauw weer terug.
      const out = smooth(0.3, 1.1, since) * (1 - smooth(lasts - 0.75, lasts - 0.5, since));
      const tap = Math.max(0, Math.sin((since - 1.1) * 9)) * smooth(1.1, 1.3, since) * out;
      Object.assign(pose, { bow: -0.24 * out, lift: SIT + 0.034 * out, ahead: -0.035 * out, kickL: 0.2 * out, liftL: 0.012 * out + 0.022 * tap });
      this.peepAt(w, out > 0.5 ? 0 : 1);
      this.glance(0.25, -0.35);
    } else if (this.act === 'kam') {
      // Oei, die stak eruit. Langzaam omlaag, en dan plopt hij weer omhoog.
      this.crest = smooth(0.3, 1.5, since) * Number(since < 2);
      if (since > 2 && this.once('plop', 1.5)) {
        this.shakeFlaps(1.6);
        this.say(w, 'doos-tok', 0.25);
      }
    } else if (this.act === 'bibber' && !w.calm) {
      pose.lean = Math.sin(since * 47) * 0.012 * share;
      pose.aside = Math.sin(since * 53) * 0.0025 * share;
      this.crestTip.speed += Math.sin(since * 41) * share * w.dt * 60;
      this.peepAt(w, 0.3);
      this.shut = 0.1;
      if (share > 0.8 && this.once('bibber', 0.35)) this.shakeFlaps(0.6);
    }
    if (since > lasts) this.choose(acts);
  }

  // --- Kijken door de spleet ---

  private peepAt(w: HenWorld, ducked: number): void {
    this.ducked = ducked;
    const guest = this.nearest(w, 1.6);
    this.stare = guest ? { x: guest.x, y: guest.y + 0.3, z: guest.z } : w.camera;
  }

  private glance(left: number, up = 0): void {
    const heading = this.walker.yaw + left;
    this.stare = { x: this.walker.x - Math.sin(heading), y: this.y + BOX.high * 0.6 + up, z: this.walker.z - Math.cos(heading) };
  }

  private shakeFlaps(speed: number): void {
    for (const [i, flap] of this.flaps.entries()) flap.speed += speed * (0.7 + ((i * 7) % 4) * 0.2);
  }

  // --- Klaar, tellen en schrikken ---

  /** De doos springt op en neer en klapt met zijn kleppen, alsof het vleugels zijn. */
  protected override cheer(w: HenWorld, left: number): void {
    const { pose } = this.rig;
    const isUp = left > 0.18;
    pose.lift = isUp ? 0.012 : SIT;
    this.peepAt(w, 0);
    this.shut = 0.3 + 0.15 * Math.sin(left * 30);
    if (!isUp) return;
    this.flapping = 1;
    if (w.calm) return void (pose.lean = Math.sin(left * 16) * 0.07);
    pose.lean = Math.sin(left * 21) * 0.1;
    pose.twist = Math.sin(left * 13) * 0.16;
    if (!this.airborne) this.jump(HIGHEST);
  }

  protected override tellDown(w: HenWorld, count: number): void {
    super.tellDown(w, count);
    this.say(w, 'doos-tok', 0.7);
    this.shakeFlaps(5);
    this.crestTip.speed += count % 2 ? 6 : -6;
  }

  /** Voeten weg, en de doos valt plat neer. Er zit niemand in. */
  override startle(w: HenWorld, from: Spot): void {
    const before = this.fright;
    super.startle(w, from);
    if (this.fright <= before) return;
    if (this.where === 'start') this.path = [];
    this.sneaks = [];
    this.begin('stil', this.between(2.6, 3.6));
    this.shakeFlaps(6);
    this.duck.put(1);
  }

  protected override scared(): void {
    Object.assign(this.rig.pose, { lift: SIT, tuck: 1 });
    [this.ducked, this.crest] = [1, 1];
  }

  protected override jump(speed: number): void {
    super.jump(Math.min(speed, HIGHEST));
  }

  protected override land(w: HenWorld, speed: number): void {
    // Karton veert niet door zijn poten, het ploft.
    this.shakeFlaps(speed * 4.5);
    this.crestTip.speed += speed * 5;
    this.crestAt.speed -= speed * 2;
    if (this.fright > 0) {
      this.rig.kick('squash', speed * 6);
      this.say(w, 'doos-plof', clamp(speed));
    } else {
      this.rig.kick('squash', speed * 2.5);
      if (speed > 0.5) this.say(w, 'doos-tok', clamp(speed * 0.6));
    }
  }

  // --- Onderweg en in de kooi ---

  /** Hier moet ze wel lopen als je kijkt. Haar ogen gaan heen en weer: niet kijken, niet kijken. */
  protected override travel(w: HenWorld, path: Spot[], pace: number): boolean {
    // Op de tast in een doos op de grond gaat niet.
    if (this.fright > 0) {
      this.walker.stop(w.dt);
      return false;
    }
    this.ducked = 0;
    this.glance(Math.sin(w.time * 3.1) * 0.7);
    if (this.once('schuif', 1.3)) this.say(w, 'doos-schuif', 0.3);
    return this.waddle(w, path, pace);
  }

  protected override inCage(w: HenWorld): void {
    this.since += w.dt;
    const { walker, rig } = this;
    const seen = this.isSeen(w);
    if (seen) this.alone = 0;
    else this.alone += w.dt;
    // Kijk je even niet, dan staat de doos ineens andersom.
    if (!seen && this.alone > 1.5 && this.act !== 'eet' && this.once('omdraaien', 5)) this.turned = !this.turned;
    const goal = this.inside.yaw + (this.turned ? Math.PI : 0) + (this.act === 'eet' ? -0.2 : 0);
    if (Math.abs(wrapAngle(goal - walker.yaw)) > 0.04) {
      if (seen && !this.watched && this.turned) this.turned = false;
      walker.face(goal, w.dt);
      this.watched = seen;
      this.peepAt(w, 0);
      return;
    }
    this.watched = seen;
    if (this.act !== 'eet') return this.sit(w, this.turned ? ['stil', 'kam', 'bibber'] : ['stil', 'gluur', 'gluur', 'kam', 'bibber', 'eet', 'eet']);
    walker.stop(w.dt);
    // De hele doos kiept over haar bakje. Tik, tik, tik.
    const { pose } = rig;
    const share = smooth(0, 0.35, this.since) * (1 - smooth(this.lasts - 0.4, this.lasts, this.since));
    const beat = this.since * 2.1;
    const down = beat % 4 < 3 ? Math.max(0, Math.sin((beat % 1) * Math.PI)) ** 0.7 * share : 0;
    Object.assign(pose, { lift: 0.006, bow: 0.12 * share + 0.24 * down, ahead: 0.03 * share + 0.02 * down });
    this.ducked = 0;
    this.stare = { x: this.dish.x, y: this.y, z: this.dish.z };
    if (down > 0.9 && this.once('pik', 0.3)) {
      this.say(w, 'pik', 0.6);
      this.shakeFlaps(1.1);
    }
    if (this.since > this.lasts) this.choose(['stil', 'gluur', 'kam']);
  }

  /** Er rammelt iemand. Dit is een doos. Maar er kijken wel twee ogen uit. */
  protected override heed(w: HenWorld, { at, still }: Heed): void {
    if (still) this.fright = 0;
    this.walker.stop(w.dt);
    this.rig.pose.lift = SIT;
    [this.ducked, this.stare] = [0, at];
  }

  // --- De doos zelf ---

  private moveBox(w: HenWorld): void {
    const { box, walker, rig, flaps } = this;
    const { dt } = w;
    // In de kooi en in de deuropening houdt ze haar kleppen in.
    const isTight = this.where === 'kooi' || this.inLane;
    const lift = rig.air > 0.01 ? clamp(this.vy * 0.5, -0.5, 0.5) : 0;
    const beat = this.flapping * Math.sin(w.time * 24);
    const jiggle = clamp(walker.speed) * Math.sin(rig.gait.phase * Math.PI * 4) * 0.13;
    for (const [i, flap] of flaps.entries()) {
      const isSide = i > 1;
      flap.update((isTight ? (isSide ? -0.52 : -0.2) : 0) + lift * (isSide ? 1 : 0.5) + (isSide ? beat * 0.55 : beat * 0.1) + (i % 2 ? jiggle : -jiggle), dt);
      if (flap.now > 0.75) flap.put(0.75);
      box.flap(i as 0 | 1 | 2 | 3, flap.now);
    }
    const crest = clamp(this.crestAt.update(this.crest, dt), -0.25, 1);
    box.comb.position.y = BOX.high - 0.034 - crest * 0.095;
    const tip = this.crestTip.update(-walker.turning * 0.05, dt);
    box.comb.rotation.set(-walker.speed * 0.08, 0, clamp(tip, -0.5, 0.5));

    const hidden = clamp(this.duck.update(this.ducked, dt), -0.05, 1);
    let [left, up] = [0, 0];
    if (this.stare) {
      const { x, y, z } = this.stare;
      left = clamp(wrapAngle(headingTo(walker, this.stare) - walker.yaw), -0.8, 0.8);
      up = clamp(Math.atan2(y - this.y - rig.now.lift - 0.35, Math.max(0.2, Math.hypot(x - walker.x, z - walker.z))), -0.5, 0.45);
    }
    box.peep(hidden, this.left.update(left, dt), this.up.update(up, dt), clamp(this.lid.update(Math.max(this.shut, hidden > 0.5 ? 0.3 : 0.08), dt)));
  }

  override settle(w: HenWorld, chosen: boolean): void {
    [this.watched, this.alone, this.sneaks, this.turned, this.ducked, this.crest, this.flapping] = [true, 0, [], false, 1, 0, 0];
    this.begin('stil', 1.2 + this.random());
    super.settle(w, chosen);
    this.rig.pose.lift = SIT;
    this.rig.snap();
    this.rig.show(0);
    this.duck.put(1);
    for (const flap of this.flaps) flap.put(0);
    this.moveBox({ ...w, dt: 0 });
  }

  override update(w: HenWorld, chosen: boolean): void {
    [this.ducked, this.shut, this.crest, this.flapping, this.stare] = [1, 0, 0, 0, null];
    super.update(w, chosen);
    this.moveBox(w);
  }
}

/** Eén knipper rond dit moment. */
const blinkAt = (time: number, at: number): number => Math.max(0, 1 - Math.abs(time - at) / 0.09);
