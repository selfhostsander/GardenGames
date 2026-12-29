import { wrapAngle } from '../../sim/pigeon';
import { clamp, smooth } from '../animals/flesh';
import type { Footing, Two } from './gait';
import { GameHen, type Where } from './hen';
import { LAMPS, cap, trafficLight, type Lamp } from './lightGear';
import { gapTo, headingTo, type Spot } from '../../sim/walker';
import { STANDING, type HenPose, type PoseKey } from './rig';
import type { Heed } from './uproar';
import type { CageDoor, HenWorld } from './world';

const { sin, cos, PI, abs, max, min, exp, floor } = Math;

/** Eén tel van de muziek, en zo vaak begint het deuntje opnieuw. */
const BEAT = 0.4;
const TUNE = 4;
/** Zo lang duurt een pas: hij komt precies op de volgende tel neer. */
const SWING = 0.52;

/**
 * Eén tel van een dans. `foot` is de poot die een pas zet: links is -1, rechts 1, en 0 is allebei laten staan. Aan het eind
 * van de tel staat haar lijf `side` naar rechts van haar plek en `turn` naar links gedraaid, en de poot `wide` verder opzij dan gewoon.
 */
interface Pas { foot: -1 | 0 | 1; side: number; wide: number; turn: number }
const pas = (foot: Pas['foot'], side = 0, wide = 0, turn = 0): Pas => ({ foot, side, wide, turn });

interface Dance {
  steps: readonly Pas[];
  /** Op deze tellen is het leuk om te bevriezen: met een poot in de lucht of in een rare houding. */
  freeze: readonly number[];
  /** Haar lijf, kop en vleugels. `n` is de hoeveelste tel, `p` hoe ver daarin, en `a` hoe groot ze danst. */
  pose(pose: HenPose, n: number, p: number, a: number): void;
  /** Hoe ver de poot die ze optilt naar buiten zwaait. */
  fling?(n: number, p: number): number;
}

/** Van 0 naar 1 en terug binnen een tel, met de top op de helft. */
const arch = (p: number) => sin(p * PI);
const STILL = [pas(0)];
/** Hoe ver een poot omhoog is die op de ene tel uitschopt en op de volgende weer neerkomt. */
const thrown = (n: number, p: number) => (n % 2 === 0 ? smooth(0.2, 0.75, p) : 1 - smooth(0.3, 0.85, p));

const DANCES = {
  /** Opzij, aansluiten, en in haar vleugels klappen. */
  stap: {
    steps: [pas(1, 0.09, 0.03), pas(-1, 0.13), pas(-1, -0.09, 0.03), pas(1, -0.13)],
    freeze: [0, 2],
    pose(pose, n, p, a) {
      const closes = n % 2 === 1;
      const side = n % 4 < 2 ? 1 : -1;
      const clap = closes ? smooth(0.35, 0.9, p) : 1 - smooth(0, 0.35, p);
      pose.open = 0.75;
      pose.flapL = pose.flapR = (0.05 + clap * 0.6) * a;
      pose.reachL = pose.reachR = clap * 0.7 * a;
      pose.twist = -side * 0.16 * a;
      pose.cock += side * 0.2 * a;
      pose.wag = -side * 0.35 * a;
    },
  },
  /** De vogeltjesdans: knikken, fladderen, door de knieën met een schuddende staart, en stampen. */
  vogel: {
    steps: [...STILL, ...STILL, ...STILL, ...STILL, ...STILL, ...STILL, pas(1), pas(-1)],
    freeze: [2, 3, 5, 6],
    pose(pose, n, p, a) {
      const part = floor((n % 8) / 2);
      const quick = sin(p * PI * 4);
      if (part === 0) {
        pose.nod += quick * 0.26 * a;
        pose.push += max(0, quick) * 0.022 * a;
        pose.open = 0.25;
      } else if (part === 1) {
        // Ellebogen: de vleugels half open en op en neer.
        pose.open = 0.62;
        pose.flapL = pose.flapR = (0.25 + quick * 0.5) * a;
        pose.lift += 0.008;
      } else if (part === 2) {
        pose.lift = -0.04 * a;
        pose.bow = 0.16 * a;
        pose.nod -= 0.2 * a;
        pose.tail = 0.4 * a;
        pose.wag = sin(p * PI * 4) * 0.75 * a;
        pose.twist = sin(p * PI * 4) * 0.13 * a;
        pose.open = 0.35;
      } else {
        const clap = arch((p * 2) % 1);
        pose.open = 0.8;
        pose.flapL = pose.flapR = 0.1 + clap * 0.35 * a;
        pose.reachL = pose.reachR = (0.4 + clap * 0.7) * a;
        pose.bow = -0.08 * a;
      }
    },
  },
  /** Om de beurt een poot naar voren gooien, met haar lijf achterover. */
  trap: {
    steps: STILL,
    freeze: [0, 2],
    pose(pose, n, p, a) {
      const right = n % 4 < 2;
      const up = thrown(n, p);
      pose[right ? 'liftR' : 'liftL'] = up * 0.075 * a;
      pose[right ? 'kickR' : 'kickL'] = up * 0.105 * a;
      const side = right ? -1 : 1;
      pose.aside = side * 0.032;
      pose.lean = side * 0.1 * a;
      pose.bow = -up * 0.2 * a;
      pose.nod += up * 0.14;
      pose.open = 0.85;
      pose.flapL = (0.3 + (right ? up : -up) * 0.4) * a;
      pose.flapR = (0.3 + (right ? -up : up) * 0.4) * a;
      pose.tail = -up * 0.25;
    },
    fling: (n, p) => (n % 4 < 2 ? 1 : -1) * thrown(n, p) * 0.075,
  },
  /** Eén vleugel naar de hemel, één naar de grond, en dan andersom. */
  disco: {
    steps: [pas(1, 0.03, 0.035), pas(0, 0.03), pas(-1, -0.03, 0.035), pas(0, -0.03)],
    freeze: [0, 1, 2, 3],
    pose(pose, n, p, a) {
      const right = n % 4 < 2 ? 1 : -1;
      const beat = n % 2 === 0 ? smooth(0.25, 0.8, p) : 1;
      const way = right * (beat * 2 - 1);
      pose.open = 0.95;
      pose.flapR = (0.25 + way * 0.75) * a;
      pose.flapL = (0.25 - way * 0.75) * a;
      pose.reachR = way * 0.3 * a;
      pose.reachL = -way * 0.3 * a;
      pose.twist = way * 0.2 * a;
      pose.lean = -way * 0.13 * a;
      pose.look += -way * 0.5 * a;
      pose.nod -= 0.14 * a;
      pose.wag = way * 0.45 * a;
    },
  },
  /** Hoekig en met rukjes: ze doet een robot na. */
  robot: {
    steps: [pas(0), pas(1), pas(0), pas(-1)],
    freeze: [0, 1, 2, 3],
    pose(pose, n, p, a) {
      // Elke tel een andere stand, die ze in één ruk aanneemt.
      const k = (n + (p > 0.12 ? 1 : 0)) % 8;
      const [look, left, right, bend] = ([[0, 0, 0, 0], [0.7, 0.6, -0.3, 0], [0.7, -0.3, 0.6, 0.12], [0, 0.6, 0.6, 0], [-0.7, 0.6, -0.3, 0.12], [-0.7, -0.3, 0.6, 0], [0, 0, 0, 0.26], [0, 0.7, 0.7, -0.08]] as const)[k]!;
      pose.look = look * a;
      pose.open = 0.7;
      pose.flapL = left * a;
      pose.flapR = right * a;
      pose.reachL = (0.6 - left) * a;
      pose.reachR = (0.6 - right) * a;
      pose.bow = bend * a;
      pose.twist = -look * 0.25 * a;
      pose.cock = 0;
    },
  },
  /** Een heel rondje op de plek, met een pas per kwartslag. */
  draai: {
    steps: [pas(-1, 0, 0, PI / 2), pas(1, 0, 0, PI), pas(-1, 0, 0, PI * 1.5), pas(1, 0, 0, PI * 2)],
    freeze: [],
    pose(pose, _n, p, a) {
      pose.open = 1;
      pose.flapL = 0.4 * a + arch(p) * 0.15;
      pose.flapR = 0.3 * a + arch(p) * 0.15;
      pose.lean = 0.12 * a;
      pose.look = 0.35 * a;
      pose.tail = 0.2;
    },
  },
} satisfies Record<string, Dance>;
/** Een dans duurt twee keer het deuntje, het rondje één keer. */
const lengthOf = (name: Name) => (name === 'draai' ? TUNE : TUNE * 2);
const danceOf = (name: Name): Dance => DANCES[name];
type Name = keyof typeof DANCES;

/** Met deze dansen blijft ze naar voren kijken, dus dan zie je haar lampen als het rood wordt. */
const FACING: readonly Name[] = ['stap', 'vogel', 'trap', 'disco', 'robot'];
const LIVELY: readonly Name[] = [...FACING, 'draai'];
const QUIET: readonly Name[] = ['stap', 'vogel', 'disco'];

interface Foot { x: number; z: number; fromX: number; fromZ: number; toX: number; toZ: number }
const foot = (): Foot => ({ x: 0, z: 0, fromX: 0, fromZ: 0, toX: 0, toZ: 0 });
const KEYS = Object.keys(STANDING) as PoseKey[];
/** Zover staat een poot uit het midden. */
const ASIDE = 0.05;

/**
 * Red light, green light: een witte kip met een stoplicht op haar borst. De lamp is de baas. Bij groen danst ze, bij oranje
 * schrikt ze al een beetje, en bij rood bevriest ze midden in haar pas. Er is maar één plek waar dat staat, `lamp`, dus wat
 * ze doet en wat er brandt kan nooit verschillen.
 */
export class LightHen extends GameHen {
  private readonly light = trafficLight();
  private lamp: Lamp = 'groen';
  /** Zo lang brandt hij al, hoe fel elke lamp nu is, en hoe ver hij even inzakt bij het aftellen. */
  private lit = 0;
  private readonly power: Record<Lamp, number> = { rood: 0, oranje: 0, groen: 1 };
  private dip = 0;
  /** De muziek: seconden sinds ze begon, hoeveel tellen groen het blijft, en bij welke tel van welke dans ze is. */
  private music = 0;
  private beats = 16;
  private last = -1;
  private dance: Name = 'stap';
  private since = 0;
  private hold = 3;
  private stopAt = Infinity;
  /** Haar poten tijdens het dansen. Een poot die staat, blijft op zijn plek op de grond. */
  private readonly steps: Two<Foot> = [foot(), foot()];
  private readonly footing: Two<Footing> = [{ forward: 0, aside: 0, lift: 0, droop: 0 }, { forward: 0, aside: 0, lift: 0, droop: 0 }];
  private shown: Two<Footing> = this.footing;
  private dancing = false;
  private danced = false;
  private stepping: Pas['foot'] = 0;
  private part = 0;
  private flung = 0;
  private readonly from = { x: 0, z: 0, yaw: 0 };
  private readonly to = { x: 0, z: 0, yaw: 0 };
  /** De houding waarin ze bevroren is, en die van het vorige beeld. */
  private readonly frozen: HenPose = { ...STANDING };
  private readonly before: HenPose = { ...STANDING };
  private wobbles = false;
  /** Eén keer rood onderweg: na zoveel seconden, en zo lang nog. */
  private halt = Infinity;
  /** Hoe ver het kastje opzij hangt (dan kan ze bij haar voer), en hoe het schommelt. */
  private carry = 0;
  private aside = false;
  private meal = 2.4;
  private readonly sway = { x: 0, vx: 0, z: 0, vz: 0, y: 0, speed: 0 };

  constructor(door: CageDoor) {
    super('light', 'white', door);
    const { rig } = this;
    rig.wear('body', this.light.root);
    rig.wear('body', this.light.straps);
    rig.wear('head', cap());
    const { gait } = rig;
    const walk = gait.update.bind(gait);
    // Bij rood staan haar poten stil, wat er ook gebeurt. Bij het dansen zet ze ze zelf neer, op de maat.
    gait.update = (x, z, yaw, dt, grounded = true) => {
      if (this.lamp === 'rood') {
        gait.landed = [false, false];
        return this.shown;
      }
      if (this.dancing && grounded) return (this.shown = this.footwork(x, z, yaw, dt));
      if (this.danced) this.handOver(x, z, yaw);
      return (this.shown = walk(x, z, yaw, dt, grounded));
    };
  }

  override settle(w: HenWorld, chosen: boolean): void {
    Object.assign(this, { lamp: 'groen', lit: 0, dip: 0, dancing: false, danced: false, last: -1, music: 0, halt: Infinity, carry: 0, aside: false, meal: 0, stopAt: Infinity });
    super.settle(w, chosen);
  }

  // --- De lamp ---

  /** Een andere lamp. Alleen hier verandert hij. */
  private turn(w: HenWorld | null, lamp: Lamp): void {
    if (this.lamp === lamp) return;
    this.lamp = lamp;
    this.lit = 0;
    if (lamp === 'rood') this.freeze();
    if (w && lamp !== 'oranje' && this.audible(w)) this.say(w, lamp === 'rood' ? 'klik-rood' : 'klik-groen', this.where === 'kooi' ? 0.35 : 1);
  }

  /** In haar kooi hoor je haar alleen als er iemand voor staat. */
  private audible(w: HenWorld): boolean {
    return this.where !== 'kooi' || this.nearest(w, 3) !== null;
  }

  /** Op slag stil: de houding van dit moment blijft staan, en de vaart gaat eruit. */
  private freeze(): void {
    const { rig, walker } = this;
    Object.assign(this.frozen, rig.now);
    for (const key of KEYS) rig.kick(key, clamp((this.before[key] - rig.now[key]) * 60, -14, 14) * 0.8);
    walker.speed = walker.turning = 0;
    const [left, right] = this.shown;
    const up = [left.lift + rig.now.liftL, right.lift + rig.now.liftR];
    // Staat ze op één poot, dan hangt haar lijf daarboven. Anders zou ze omvallen.
    const stood = up[0]! > 0.012 ? 1 : up[1]! > 0.012 ? -1 : 0;
    if (stood) this.frozen.aside = stood * 0.034;
    this.wobbles = stood !== 0 || this.random() < 0.3;
  }

  /** Stokstijf, met hooguit een wiebeltje om niet om te vallen. */
  private beStill(w: HenWorld): void {
    const { pose } = this.rig;
    const { lit } = this;
    Object.assign(pose, this.frozen);
    if (!this.wobbles) return;
    // Eerst gaat het goed, dan zwiept ze even heen en weer, en dan staat ze weer.
    const shaky = smooth(0.7, 1.3, lit) * (1 - smooth(1.7, 2.6, lit)) * (w.calm ? 0.4 : 1);
    const swing = sin(lit * 13) * shaky;
    pose.lean += swing * 0.075;
    pose.aside += swing * 0.006;
    pose.cock -= swing * 0.09;
    pose.flapL += swing * 0.22;
    pose.flapR -= swing * 0.22;
  }

  // --- Dansen ---

  private readonly pick = (w: HenWorld, left: number): Name => {
    const names = (w.calm ? QUIET : this.where === 'kooi' ? FACING : LIVELY).filter((name) => name !== this.dance && lengthOf(name) <= left);
    return names[floor(this.random() * names.length)] ?? 'stap';
  };

  /** Begint op de eerste tel. */
  private strikeUp(w: HenWorld): void {
    const phrases = this.where === 'kooi' ? 2 + floor(this.random() * 2) : w.calm ? 5 + floor(this.random() * 2) : 3 + floor(this.random() * 3);
    Object.assign(this, { music: 0, last: -1, since: 0, beats: phrases * TUNE, stopAt: Infinity });
    this.dance = this.pick(w, this.beats);
  }

  /**
   * De hele ronde: groen en dansen, oranje, rood en stil, en weer groen. `size` is hoe groot ze danst en `at` waar.
   */
  private round(w: HenWorld, at: Spot & { yaw: number }, size: number): void {
    const { rig, walker } = this;
    if (this.lamp === 'rood') {
      this.beStill(w);
      if (this.lit < this.hold) return;
      this.turn(w, 'groen');
      this.strikeUp(w);
    }
    if (this.last < 0 && this.music === 0) this.begin();
    this.dancing = true;
    this.music += w.dt;
    const beat = floor(this.music / BEAT + 1e-6);
    if (beat !== this.last) this.onBeat(w, beat, at, size);
    const p = (this.part = clamp(this.music / BEAT - beat));
    if (beat >= this.stopAt && p > 0.7 && !this.airborne) {
      this.hold = (w.calm ? 3.6 : 2.5) + this.random() * 1.5;
      this.turn(w, 'rood');
      this.beStill(w);
      return;
    }
    // Haar lijf gaat met de pas mee, en is er net voordat haar poot neerkomt.
    const t = smooth(0.3, 0.96, p);
    const { from, to } = this;
    walker.x = from.x + (to.x - from.x) * t;
    walker.z = from.z + (to.z - from.z) * t;
    walker.yaw = wrapAngle(from.yaw + (to.yaw - from.yaw) * t);
    walker.speed = 0;
    const { pose } = rig;
    const n = beat - this.since;
    // Op de tel zakt ze door haar poten en knikt ze, daartussen veert ze op.
    const down = cos(p * PI * 2);
    pose.lift = -0.007 * size - down * 0.016 * size;
    pose.nod = down * 0.09 * size;
    pose.push = down * 0.008 * size;
    pose.aside = -this.stepping * 0.026;
    pose.lean = this.stepping * 0.12 * size;
    const guest = this.nearest(w, 3);
    if (guest) pose.look = clamp(wrapAngle(headingTo(walker, guest) - walker.yaw), -0.9, 0.9) * 0.5;
    const dance = danceOf(this.dance);
    dance.pose(pose, n, p, size);
    this.flung = (dance.fling?.(n, p) ?? 0) * size;
    // Oranje: ze danst door, maar trekt haar kop al in en kijkt of er iemand kijkt.
    if (this.lamp === 'oranje') {
      pose.look = sin(this.lit * 11) * 0.5 * size;
      pose.lift -= 0.01;
      pose.nod -= 0.12;
    }
  }

  /** De eerste pas begint waar ze staat. */
  private begin(): void {
    Object.assign(this.from, { x: this.walker.x, z: this.walker.z, yaw: this.walker.yaw });
    Object.assign(this.to, this.from);
  }

  private onBeat(w: HenWorld, beat: number, at: Spot & { yaw: number }, size: number): void {
    const { from, to, steps } = this;
    // De vorige pas is helemaal klaar.
    if (this.last >= 0) {
      const done = steps[this.stepping === 1 ? 1 : 0];
      if (this.stepping !== 0) [done.x, done.z] = [done.toX, done.toZ];
      Object.assign(from, { x: to.x, z: to.z, yaw: wrapAngle(to.yaw) });
    }
    this.last = beat;
    if (this.lamp === 'groen' && beat >= this.beats) {
      this.turn(w, 'oranje');
      // Hierin gaat ze zo bevriezen, over een tel of twee, drie.
      if (this.dance === 'draai') this.dance = this.pick({ ...w, calm: true }, 8);
      this.since = beat;
      const { freeze } = DANCES[this.dance];
      this.stopAt = beat + (freeze.find((n) => n >= 2 && this.random() < 0.6) ?? freeze.at(-1)!);
    } else if (this.lamp === 'groen') {
      if (beat % TUNE === 0 && this.audible(w)) this.say(w, 'dans', this.where === 'kooi' ? 0.3 : 0.9);
      if (beat > 0 && beat - this.since >= lengthOf(this.dance)) {
        this.dance = this.pick(w, this.beats - beat);
        this.since = beat;
      }
    }
    const { steps: score } = DANCES[this.dance];
    const { foot: moves, side, wide, turn } = score[(beat - this.since) % score.length]!;
    this.stepping = moves;
    const small = this.where === 'kooi' ? 0.4 : size;
    Object.assign(to, { x: at.x + cos(at.yaw) * side * small, z: at.z - sin(at.yaw) * side * small });
    // Een heel rondje draait door, en niet terug.
    to.yaw = from.yaw + (turn ? wrapAngle(at.yaw + turn - from.yaw) : wrapAngle(at.yaw - from.yaw));
    if (moves === 0) return;
    const out = (ASIDE + wide * small) * moves;
    const moved = steps[moves === 1 ? 1 : 0];
    Object.assign(moved, { fromX: moved.x, fromZ: moved.z, toX: to.x + cos(to.yaw) * out, toZ: to.z - sin(to.yaw) * out });
  }

  /** De poten op dit moment, gezien vanuit haar lijf. */
  private footwork(x: number, z: number, yaw: number, dt: number): Two<Footing> {
    const { gait } = this.rig;
    const { steps, footing } = this;
    if (!this.danced) {
      // Neem de poten over zoals ze stonden.
      this.danced = true;
      gait.feet.forEach((old, i) => {
        const mine = steps[i]!;
        [mine.x, mine.z] = [old.x, old.z];
        if (this.stepping === (i ? 1 : -1)) [mine.fromX, mine.fromZ] = [old.x, old.z];
        this.rig.now[i ? 'liftR' : 'liftL'] += this.shown[i]!.lift;
      });
    }
    gait.landed = [false, false];
    const fade = exp(-dt * 12);
    [gait.bob, gait.roll, gait.push] = [gait.bob * fade, gait.roll * fade, gait.push * fade];
    const swing = clamp((this.part - (1 - SWING)) / SWING);
    steps.forEach((mine, i) => {
      const side = i ? 1 : -1;
      let up = 0;
      if (this.stepping === side) {
        const t = swing * swing * (3 - 2 * swing);
        mine.x = mine.fromX + (mine.toX - mine.fromX) * t;
        mine.z = mine.fromZ + (mine.toZ - mine.fromZ) * t;
        up = sin(swing * PI) ** 0.75;
      }
      const [dx, dz] = [mine.x - x - cos(yaw) * ASIDE * side, mine.z - z + sin(yaw) * ASIDE * side];
      Object.assign(footing[i]!, { forward: -sin(yaw) * dx - cos(yaw) * dz, aside: cos(yaw) * dx - sin(yaw) * dz + (this.flung * side > 0 ? this.flung : 0), lift: up * 0.052, droop: up * 0.8 });
    });
    return footing;
  }

  /** Terug naar gewoon lopen: haar poten staan waar ze stonden. */
  private handOver(x: number, z: number, yaw: number): void {
    this.danced = false;
    const { rig } = this;
    rig.gait.plant(x, z, yaw);
    rig.gait.feet.forEach((old, i) => {
      [old.x, old.z] = [this.steps[i]!.x, this.steps[i]!.z];
      rig.now[i ? 'liftR' : 'liftL'] += this.shown[i]!.lift;
    });
  }

  // --- Wat ze waar doet ---

  protected override become(where: Where): void {
    super.become(where);
    this.turn(null, 'groen');
    this.music = 0;
    this.last = -1;
    // Onderweg naar Start springt het licht één keer kort op rood. Naar huis en naar het spel heeft ze gewoon groen.
    if (where === 'kooi') this.meal = 3;
    this.halt = where === 'heen' ? 0.75 + this.random() * 0.3 : Infinity;
  }

  override update(w: HenWorld, chosen: boolean): void {
    this.lit += w.dt;
    this.dancing = false;
    this.aside = false;
    // Het deurtje gaat open: groen licht.
    if (chosen && this.where === 'kooi') this.turn(w, 'groen');
    super.update(w, chosen);
  }

  protected override travel(w: HenWorld, path: Spot[], pace: number): boolean {
    if (this.where === 'heen' && !(this.isExtra && w.count !== null)) {
      this.halt -= w.dt;
      // Alleen als ze er nog lang niet is, en als het eenmaal oranje is, wordt het ook rood.
      const far = this.lamp === 'oranje' || (path.length > 0 && gapTo(this.walker, path.at(-1)!) > 0.9);
      if (this.lamp === 'rood') {
        this.beStill(w);
        if (this.lit < (w.calm ? 1.4 : 1.05)) return false;
        this.turn(w, 'groen');
        this.halt = Infinity;
      } else if (this.halt < 0 && this.halt > -9 && !this.inLane && this.fright <= 0 && far) {
        this.turn(w, 'oranje');
        if (this.lit > 0.4 && !this.airborne) {
          this.turn(w, 'rood');
          this.beStill(w);
          return false;
        }
      } else if (this.lamp === 'oranje' && this.fright <= 0) this.turn(w, 'groen');
    }
    const there = super.travel(w, path, pace);
    const { rig: { pose }, walker } = this;
    // Met een kast op je borst loop je iets achterover.
    const fast = clamp(walker.speed / 1.8);
    pose.bow = -0.05 + fast * 0.05;
    pose.open = max(pose.open, fast * 0.35);
    pose.flapL = pose.flapR = -0.2 * fast;
    pose.tail = 0.12 * fast;
    if (this.lamp === 'oranje') {
      pose.nod -= 0.15;
      pose.open = 0.6;
    }
    return there;
  }

  protected override atStart(w: HenWorld): void {
    if (w.count !== null) return this.countdown(w);
    if (this.lamp === 'rood' || (this.music > 0 && gapTo(this.walker, this.to) < 0.25)) return this.round(w, this.spot, w.calm ? 0.55 : 1);
    if (this.fright > 0) return;
    this.turn(w, 'groen');
    this.last = -1;
    if (!this.settled(w)) return;
    this.strikeUp(w);
    this.round(w, this.spot, w.calm ? 0.55 : 1);
  }

  /** Er wordt afgeteld, en dat doen haar lampen: rood zolang het duurt, oranje bij twee, groen bij één. */
  private countdown(w: HenWorld): void {
    const { rig: { pose }, walker } = this;
    this.music = 0;
    this.last = -1;
    const next: Lamp = w.count! > 2 ? 'rood' : w.count === 2 ? 'oranje' : 'groen';
    if (next !== 'rood' || (!this.airborne && this.fright <= 0)) this.turn(w, next);
    if (this.lamp === 'rood') {
      this.beStill(w);
      return;
    }
    walker.face(this.spot.yaw, w.dt);
    // In de startblokken, en bij groen op haar tenen.
    if (this.lamp === 'oranje') Object.assign(pose, { lift: -0.026, bow: 0.13, nod: -0.14, open: 0.35, flapL: -0.1, flapR: -0.1, tail: 0.3 });
    else Object.assign(pose, { lift: 0.014, bow: -0.06, nod: -0.16, open: 0.95, flapL: 0.45 + sin(this.clock * 26) * 0.4, flapR: 0.45 + sin(this.clock * 26) * 0.4 });
  }

  protected override tellDown(w: HenWorld, _count: number): void {
    // Elke seconde gaat de lamp even uit en weer aan. Voor wie rust wil zakt hij alleen wat in.
    this.dip = 1;
    this.say(w, 'tel');
  }

  protected override cheer(w: HenWorld, left: number): void {
    // Iemand is klaar: groen licht! Behalve als er al afgeteld wordt, dan blijft rood rood.
    if (w.count !== null && this.where === 'start') return;
    if (this.lamp !== 'groen' && this.fright <= 0) {
      this.turn(w, 'groen');
      this.halt = Infinity;
      if (this.where === 'start') this.strikeUp(w);
    }
    const { pose } = this.rig;
    const wave = sin(left * 44);
    Object.assign(pose, { open: 0.95, flapL: 0.45 + wave * 0.5, flapR: 0.45 + wave * 0.5, nod: -0.2 + sin(left * 25) * 0.1, bow: -0.1 });
    if (!w.calm && !this.airborne && left > 0.35) this.jump(0.9);
  }

  override startle(w: HenWorld, from: Spot): void {
    super.startle(w, from);
    if (this.fright > 0) this.turn(w, 'oranje');
  }

  protected override scared(w: HenWorld, left: number): void {
    this.turn(w, 'oranje');
    this.music = 0;
    this.last = -1;
    // Ze duikt weg achter haar eigen kastje.
    const shiver = sin(left * 40);
    Object.assign(this.rig.pose, { puff: left, lift: -0.034 * left, nod: 0.16, push: -0.02, open: 0.75 * left, flapL: shiver * 0.6, flapR: shiver * 0.6, reachL: 0.4, reachR: 0.4 });
  }

  protected override inCage(w: HenWorld): void {
    const { walker, rig: { pose } } = this;
    if (this.meal > 0 && this.lamp === 'groen') {
      // Met het kastje op haar borst komt ze niet bij het bakje. Dus schuift ze het eerst opzij, als een tas.
      this.meal -= w.dt;
      this.aside = this.meal > 0.35;
      if (this.carry > 0.9) this.eat(w);
      else walker.face(this.meal > 0.6 ? headingTo(walker, this.dish) : this.inside.yaw, w.dt);
      pose.twist = this.aside && this.carry < 0.9 ? -0.3 : 0;
      return;
    }
    if (this.lamp !== 'rood' && this.music === 0) {
      const { inside } = this;
      const far = gapTo(walker, inside);
      if (far > 0.004) {
        const step = min(far, w.dt * 0.16) / far;
        walker.x += (inside.x - walker.x) * step;
        walker.z += (inside.z - walker.z) * step;
      }
      if (!walker.face(inside.yaw, w.dt) || far > 0.02) return;
      this.strikeUp(w);
    }
    const was = this.lamp;
    this.round(w, this.inside, w.calm ? 0.4 : 0.6);
    // Na een paar keer rood heeft ze trek. Eten doet ze bij groen.
    if (was === 'rood' && this.lamp === 'groen' && this.random() < 0.34) {
      this.meal = 4.2;
      this.music = 0;
      this.last = -1;
      this.dancing = false;
    }
  }

  /** Iedereen is ineens stil. Dat is haar vak: rood licht. */
  protected override heed(w: HenWorld, heeds: Heed): void {
    super.heed(w, heeds);
    if (heeds.still) this.turn(null, 'rood');
  }

  // --- Elk beeld ---

  /** Uit de kooi met een lage sprong, anders stoot ze haar petje aan de bovenkant van het deurtje. */
  protected override jump(speed: number): void {
    if (this.lamp === 'rood') return;
    super.jump(this.where === 'heen' && this.inLane ? min(speed, 1.35) : speed);
  }

  protected override always(w: HenWorld): void {
    const { rig, light, power, sway } = this;
    const { pose, now } = rig;
    const { dt } = w;
    // Verder kan haar snavel niet omlaag, anders zit hij in het kastje.
    pose.nod = min(pose.nod, 0.2 + this.carry * 1.2);
    Object.assign(this.before, now);

    // Een gloeidraad is niet in één keer aan of uit.
    this.dip = max(0, this.dip - dt * (w.calm ? 1.6 : 4.5));
    const blink = this.fright > 0 && !w.calm ? (sin(this.fright * 26) > -0.2 ? 1 : 0.15) : 1;
    for (const lamp of LAMPS) {
      const goal = this.lamp === lamp ? (1 - (w.calm ? 0.5 * arch(this.dip) : smooth(0.2, 0.5, this.dip))) * blink : 0;
      power[lamp] = dt > 0 ? power[lamp] + (goal - power[lamp]) * (1 - exp(-dt * 26)) : goal;
      light.shine(lamp, power[lamp]);
    }

    // Het kastje schuift om haar heen, en schommelt na van elke pas. Naar binnen kan niet, daar zit haar borst.
    this.carry += ((this.aside ? 1 : 0) - this.carry) * (1 - exp(-dt * 9));
    light.root.rotation.y = this.carry * 1.75;
    if (dt > 0) {
      const height = now.lift + rig.gait.bob + this.y;
      const rise = clamp((height - sway.y) / dt, -3, 3);
      sway.vx += clamp(abs(rise - sway.speed), 0, 0.6) * 0.9;
      sway.speed = rise;
      sway.y = height;
      for (let left = min(dt, 0.1); left > 0; left -= 0.008) {
        const step = min(left, 0.008);
        sway.vx += (-(sway.x - 0.012 - max(0, now.bow) * 0.35) * 150 - sway.vx * 7) * step;
        sway.x += sway.vx * step;
        if (sway.x < 0) [sway.x, sway.vx] = [0, abs(sway.vx) * 0.3];
        sway.vz += (-(sway.z - (now.lean + rig.gait.roll) * 0.8) * 110 - sway.vz * 6) * step;
        sway.z += sway.vz * step;
      }
      sway.x = min(sway.x, 0.3);
    } else Object.assign(sway, { x: 0.012, vx: 0, z: 0, vz: 0, y: now.lift + this.y, speed: 0 });
    light.swing.rotation.set(sway.x, 0, clamp(sway.z, -0.3, 0.3));
  }
}
