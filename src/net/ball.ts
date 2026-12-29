import type { GameMap } from '../maps/types';
import { BALL_MODES, MOST_GOALS, canShoot, shoot, stepBall, type Ball, type Mover } from '../sim/football';
import type { PigeonState } from '../sim/pigeon';
import { DRAW_DELAY } from './room';

/** De bal over het netwerk: het bericht van de host, en waar je hem op je eigen scherm ziet. */

/** Wat de host van de bal stuurt. Stil liggen kost niets: dan stuurt hij niets. */
export type BallMessage = Omit<Ball, 'wait'>;

/** Zo ver van het midden van de tuin en zo snel komt een bal nooit. */
const FARTHEST = 30;
const FASTEST = 30;

/** Null bij onzin. */
export function parseBall(data: unknown): BallMessage | null {
  if (typeof data !== 'object' || data === null) return null;
  const { x, y, z, vx, vy, vz, mode, left, right, kicks, by } = data as Record<string, unknown>;
  const within = (value: unknown, most: number): value is number => typeof value === 'number' && Math.abs(value) <= most;
  const isCount = (value: unknown, most = Number.MAX_SAFE_INTEGER): value is number => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= most;
  if (!within(x, FARTHEST) || !within(y, FARTHEST) || !within(z, FARTHEST)) return null;
  if (!within(vx, FASTEST) || !within(vy, FASTEST) || !within(vz, FASTEST)) return null;
  const known = BALL_MODES.find((one) => one === mode);
  if (!known || !isCount(left, MOST_GOALS) || !isCount(right, MOST_GOALS) || !isCount(kicks) || (by !== null && !isCount(by))) return null;
  return { x, y, z, vx, vy, vz, mode: known, left, right, kicks, by };
}

/** Kortere getallen op de lijn: een millimeter is nauwkeurig genoeg. */
export function packBall({ wait: _wait, ...ball }: Ball): BallMessage {
  const round = (value: number) => Math.round(value * 1e3) / 1e3;
  const { x, y, z, vx, vy, vz } = ball;
  return { ...ball, x: round(x), y: round(y), z: round(z), vx: round(vx), vy: round(vy), vz: round(vz) };
}

/** Onthoudt wat er het laatst gestuurd is, zodat een stilliggende bal niets kost. */
export class BallPost {
  private sent = '';

  /** Het bericht, of null als er niets veranderd is. */
  next(ball: Ball): { type: 'ball'; ball: BallMessage } | null {
    const packed = packBall(ball);
    const key = JSON.stringify(packed);
    if (key === this.sent) return null;
    this.sent = key;
    return { type: 'ball', ball: packed };
  }

  /** Stuur hem de volgende keer hoe dan ook. */
  forget(): void {
    this.sent = '';
  }
}

/** Waar je de bal ziet. */
export type BallView = Pick<Ball, 'x' | 'y' | 'z' | 'mode' | 'left' | 'right' | 'kicks'>;
type Spot = Pick<Ball, 'x' | 'y' | 'z'>;

const blend = (from: Spot, to: Spot, t: number): Spot => ({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, z: from.z + (to.z - from.z) * t });

/** Zo dichtbij is de bal van jou, en zo snel gaat het over, in delen per seconde. Terug gaat rustig, anders lijkt de bal even stil te liggen. */
const OWN_REACH = 1;
const OWN_PACE = { in: 4.5, out: 1.6 };

/**
 * Anderen zie je een fractie later dan ze echt zijn, en jezelf meteen. Een bal die iemand anders voor zich uit duwt, hoort
 * dus bij dat latere moment, anders rolt hij los voor hem uit. Ben je er zelf mee bezig, dan zie je hem waar hij nu is.
 */
export class BallSight {
  private readonly seen: ({ time: number } & Spot)[] = [];
  private own = 0;
  private last: number | null = null;

  push(time: number, { x, y, z }: Spot): void {
    this.seen.push({ time, x, y, z });
    if (this.seen.length > 40) this.seen.shift();
  }

  clear(): void {
    this.seen.length = 0;
    this.last = null;
  }

  /** `live` is waar de bal nu is. `isOwn` zegt dat jij hem het laatst raakte. */
  look(now: number, live: Spot, self: { x: number; z: number }, isOwn: boolean): Spot {
    const wanted = isOwn || Math.hypot(live.x - self.x, live.z - self.z) < OWN_REACH ? 1 : 0;
    const most = this.last === null ? 1 : Math.max(0, now - this.last) * (wanted ? OWN_PACE.in : OWN_PACE.out);
    this.last = now;
    this.own += Math.min(most, Math.max(-most, wanted - this.own));
    return blend(this.before(now) ?? live, live, this.own * this.own * (3 - 2 * this.own));
  }

  private before(now: number): Spot | null {
    const newest = this.seen.at(-1);
    if (!newest) return null;
    const time = now - DRAW_DELAY;
    let to = newest;
    for (let i = this.seen.length - 1; i >= 0; i--) {
      const from = this.seen[i]!;
      if (from.time <= time) return to.time > from.time ? blend(from, to, Math.min(1, (time - from.time) / (to.time - from.time))) : from;
      to = from;
    }
    return to;
  }
}

/** Zoveel van een verschil met de host blijft er per stap over, en een groter verschil dan dit springt. */
const EASE = 0.86;
const SNAP = 1.6;

/**
 * De bal bij een gast. Net als je eigen dier rolt hij meteen, zonder op de host te wachten. Zodra de host antwoordt, rekenen
 * we vanaf zijn bal alle stappen opnieuw die hij nog niet kent.
 */
export class GuestBall {
  private truth: Ball | null = null;
  private live: Ball | null = null;
  private previous: Ball | null = null;
  private offset: Spot = { x: 0, y: 0, z: 0 };
  /** Waar de bal was voordat we opnieuw gingen rekenen. */
  private shown: Ball | null = null;
  private others: readonly Mover[] = [];
  private readonly sight = new BallSight();

  constructor(private readonly map: GameMap) {}

  /** De host vertelt hoe het ervoor staat. */
  tell(ball: BallMessage): void {
    this.truth = { ...ball, wait: 0 };
    this.live ??= this.previous = this.truth;
  }

  /** Bij elk bericht met posities: begin weer bij wat de host weet. `others` zijn de andere dieren. */
  rewind(now: number | null, others: readonly Mover[]): void {
    this.others = others.map((other) => ({ ...other, vx: 0, vz: 0 }));
    if (!this.truth) return;
    if (now !== null) this.sight.push(now, this.truth);
    this.shown = this.live;
    this.live = this.truth;
  }

  /** Eén stap mee met je eigen dier. */
  follow(id: number, before: PigeonState, after: PigeonState): void {
    if (!this.live) return;
    const self = { ...after, id };
    if (after.pecks !== before.pecks && canShoot(this.map, self, this.live)) this.live = shoot(this.live, self);
    this.live = stepBall(this.live, [self, ...this.others], this.map);
  }

  /** Klaar met opnieuw rekenen: een verschil schuift rustig bij. */
  settle(): void {
    const { shown, live, previous } = this;
    this.shown = null;
    if (!shown || !live || !previous) return;
    const shift = { x: live.x - shown.x, y: live.y - shown.y, z: live.z - shown.z };
    this.previous = { ...previous, x: previous.x + shift.x, y: previous.y + shift.y, z: previous.z + shift.z };
    this.offset = { x: this.offset.x - shift.x, y: this.offset.y - shift.y, z: this.offset.z - shift.z };
    if (Math.hypot(this.offset.x, this.offset.z) > SNAP) this.offset = { x: 0, y: 0, z: 0 };
  }

  /** Een nieuwe stap van het spel begint. */
  step(): void {
    this.previous = this.live;
    for (const axis of ['x', 'y', 'z'] as const) this.offset[axis] *= EASE;
  }

  /** Een ronde begint: de bal is weg tot de host er weer een heeft. */
  clear(): void {
    this.truth = this.live = this.previous = this.shown = null;
    this.offset = { x: 0, y: 0, z: 0 };
    this.sight.clear();
  }

  view(now: number, alpha: number, id: number, self: { x: number; z: number }): BallView | null {
    const { live, previous, truth, offset } = this;
    if (!live || !previous || !truth) return null;
    const at = blend(previous, live, alpha);
    const spot = this.sight.look(now, { x: at.x + offset.x, y: Math.max(this.map.terrain(at.x + offset.x, at.z + offset.z), at.y + offset.y), z: at.z + offset.z }, self, live.by === id);
    // Een schot hoor je meteen, maar een doelpunt telt pas als de host het zegt.
    return { ...spot, mode: truth.mode, left: truth.left, right: truth.right, kicks: live.kicks };
  }
}
