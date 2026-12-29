import { goals, pot } from '../maps/football';
import { layout } from '../maps/layout';
import type { Collider, GameMap } from '../maps/types';
import { homeward, isLow } from './footballPath';
import { nearestInteractable } from './interact';
import { isGameMode } from './modes';
import { GRAVITY, PIGEON_HEIGHT, PIGEON_RADIUS, STEP, pushOut, wrapAngle, type PigeonState } from './pigeon';
import { isOver, toLocal } from './shape';

/** De bal in de lobbytuin. Er zijn geen teams en er is geen begin: je loopt ertegenaan of je pikt hem weg. */

export const BALL_RADIUS = 0.11;
/** Hoger wordt de stand niet. */
export const MOST_GOALS = 99;
/** Zoveel meter tussen je borst en de bal mag er zijn om te schieten, en zo ver mag je ernaast kijken. */
const SHOT_REACH = 0.24;
const SHOT_ANGLE = 1.1;
const SHOT_SPEED = 4.5;
const SHOT_LIFT = 1.75;
/** Zoveel van je eigen snelheid gaat er bij een schot mee. */
const SHOT_CARRY = 0.45;
/** Zoveel telt een kooi zwaarder dan de bal, in radialen. Wie ze allebei voor zich heeft, gebruikt de kooi. */
const CAGE_FIRST = 0.35;
/** Een duw geeft de bal net iets meer vaart dan het dier zelf heeft, zodat hij voor je uit blijft rollen. */
const NUDGE = 1.18;
/** Zo sterk volgt de bal de kant die je op loopt in plaats van opzij weg te glippen. */
const GUIDE = 0.8;
/** Gras remt: een vast deel, en meer naarmate hij harder gaat. */
const GRASS = 0.95;
const DRAG = 0.36;
/** Een rollende bol versnelt op een helling minder dan een glijdend blok. */
const ROLLING = 5 / 7;
const WALL_BOUNCE = 0.55;
const GROUND_BOUNCE = 0.48;
/** Langzamer dan dit blijft hij op vlak gras liggen, en zachter dan dit stuitert hij niet meer. */
const REST_SPEED = 0.05;
const REST_FALL = 0.7;
/** Hier rolt hij zo overheen: net genoeg voor de drempel van een pot. */
const STEP_UP = 0.045;
/** Zoveel meter per keer schuift hij hooguit op, zodat hij nergens doorheen schiet. */
const SMALL_MOVE = 0.05;
const TOP_SPEED = 9;
/** Zoveel seconden ligt hij ergens naast het veldje voordat hij terugrolt, en zoveel in een doel. */
export const AWAY_TIME = 5;
export const GOAL_TIME = 1.7;
/** Zo hard rolt hij terug, en zo snel komt hij op gang. */
const HOME_SPEED = 1.55;
const HOME_PULL = 3;
/** Net hoog genoeg om over de rand van de zandbak of een voerbak te wippen. */
const HOP = 2.1;
/** Staat er iemand voor de pot, dan wacht de bal zoveel seconden. Lukt terugrollen niet, dan mag hij daarna overal doorheen. */
const PATIENCE = 3;
const STRUGGLE = 12;
const LONGEST_HOME = 24;

/** `free` rolt gewoon, `goal` ligt in een pot en `home` rolt vanzelf terug naar het midden. */
export const BALL_MODES = ['free', 'goal', 'home'] as const;
export type BallMode = (typeof BALL_MODES)[number];

export interface Ball {
  x: number;
  z: number;
  /** Hoogte van de onderkant, met de heuvel erbij. */
  y: number;
  vx: number;
  vz: number;
  vy: number;
  mode: BallMode;
  /** Hoeveel ballen er in de linker- en de rechterpot gegaan zijn. */
  left: number;
  right: number;
  /** Aantal schoten tot nu toe. Zo mist niemand er een. */
  kicks: number;
  /** Wie de bal het laatst raakte, of null als hij uit zichzelf rolt. */
  by: number | null;
  /** Seconden buiten het veldje, in het doel of onderweg terug. Alleen de host heeft hier iets aan. */
  wait: number;
}

/** Wat de bal van een dier moet weten. */
export type Mover = Pick<PigeonState, 'x' | 'y' | 'z' | 'vx' | 'vz' | 'yaw' | 'head'> & { id: number };
type Spot = Pick<Ball, 'x' | 'y' | 'z' | 'mode'>;
type Looker = Omit<Mover, 'id' | 'vx' | 'vz'>;

const { pitch } = layout;

export function freshBall(map: GameMap): Ball {
  return { x: pitch.x, z: pitch.z, y: map.terrain(pitch.x, pitch.z), vx: 0, vz: 0, vy: 0, mode: 'free', left: 0, right: 0, kicks: 0, by: null, wait: 0 };
}

/** Ligt de bal helemaal stil? */
export const isStill = ({ vx, vy, vz }: Ball): boolean => vx === 0 && vy === 0 && vz === 0;

/** Op het veldje. In en achter de potten is dat niet meer zo. */
export const isInPlay = ({ x, z }: { x: number; z: number }): boolean => Math.abs(x - pitch.x) < pitch.length / 2 && Math.abs(z - pitch.z) < pitch.width / 2;

const lookAt = ({ yaw, head }: Looker) => ({ x: -Math.sin(yaw + head), z: -Math.cos(yaw + head) });
const turnTo = (from: Looker, x: number, z: number) => Math.abs(wrapAngle(Math.atan2(from.x - x, from.z - z) - from.yaw - from.head));

/**
 * Of een pik van dit dier een schot is. De bal gaat voor een ander dier: wie om de bal speelt, stuurt elkaar niet steeds
 * terug naar het kleed. Een kooi gaat voor de bal als je daar ongeveer naar kijkt, en Start en de kraan altijd: een spel kiezen en je klaar
 * melden kan dus waar de bal ook ligt. Bij de andere bakken wint waar je het rechtst naar kijkt, en anders de bal. Zo gaat er
 * tijdens het voetballen geen menu open. `wash` is hoeveel je langs de was aan de waslijn kijkt.
 */
export function canShoot(map: GameMap, from: Looker, ball: Spot, wash = Infinity): boolean {
  if (ball.mode === 'goal' || isComingOut(ball)) return false;
  if (ball.y > from.y + PIGEON_HEIGHT || ball.y + 2 * BALL_RADIUS < from.y) return false;
  const away = Math.hypot(ball.x - from.x, ball.z - from.z);
  if (away > PIGEON_RADIUS + BALL_RADIUS + SHOT_REACH) return false;
  const off = away < BALL_RADIUS ? 0 : turnTo(from, ball.x, ball.z);
  if (off > SHOT_ANGLE || wash <= off) return false;
  const near = nearestInteractable(map, from.x, from.z);
  if (!near) return true;
  if (near.id === 'start' || near.id === 'tap') return false;
  const isCage = near.id === 'tournament' || isGameMode(near.id);
  return turnTo(from, near.x, near.z) >= off + (isCage ? CAGE_FIRST : 0);
}

/** Schiet de bal weg naar waar het dier kijkt. */
export function shoot(ball: Ball, from: Mover): Ball {
  const { x, z } = lookAt(from);
  const carry = Math.max(0, from.vx * x + from.vz * z) * SHOT_CARRY;
  return { ...ball, vx: x * (SHOT_SPEED + carry), vz: z * (SHOT_SPEED + carry), vy: SHOT_LIFT, mode: 'free', kicks: ball.kicks + 1, by: from.id, wait: 0 };
}

/** Geeft de bal een zet in meters per seconde, bijvoorbeeld met water. Ligt hij in een doel, dan gebeurt er niets. */
export function pushBall(ball: Ball, vx: number, vz: number, vy = 0): Ball {
  if (ball.mode === 'goal' || isComingOut(ball)) return ball;
  return { ...ball, vx: ball.vx + vx, vz: ball.vz + vz, vy: ball.vy + vy, mode: 'free', by: null, wait: 0 };
}

/** Eén stap van de bal. Verandert de oude toestand niet, en `movers` ook niet: een dier merkt niets van de bal. */
export function stepBall(ball: Ball, movers: readonly Mover[], map: GameMap): Ball {
  const close = movers.filter((mover) => Math.hypot(mover.x - ball.x, mover.z - ball.z) < 1.2);
  if (ball.mode === 'free' && isStill(ball) && !close.some((mover) => overlap(ball, mover) > 0)) {
    if (isInPlay(ball)) return ball.wait ? { ...ball, wait: 0 } : ball;
    const wait = ball.wait + STEP;
    return wait < AWAY_TIME ? { ...ball, wait } : { ...ball, wait: 0, mode: 'home', by: null };
  }
  const next = { ...ball };
  const things = nearThings(ball, map);
  if (next.mode === 'home') steerHome(next, close, map);
  else roll(next, things, map);

  const ghost = next.mode === 'home' && next.wait > STRUGGLE;
  const touchable = next.mode === 'free' || (next.mode === 'home' && !ghost && !isComingOut(next));
  const speed = Math.hypot(next.vx, next.vz);
  if (speed > TOP_SPEED) [next.vx, next.vz] = [(next.vx / speed) * TOP_SPEED, (next.vz / speed) * TOP_SPEED];
  const count = Math.max(1, Math.ceil((Math.min(speed, TOP_SPEED) * STEP) / SMALL_MOVE));
  let touched = false;
  for (let i = 0; i < count; i++) {
    next.x += (next.vx * STEP) / count;
    next.z += (next.vz * STEP) / count;
    if (touchable) for (const mover of close) touched = nudge(next, mover) || touched;
    if (!ghost) bounce(next, things, map);
    if (touchable) for (const mover of close) slipAway(next, mover);
  }
  fall(next, things, map);

  // Op weg naar huis telt alleen een dier dat loopt. Wie stilstaat, houdt de bal niet bij zich.
  if (touched) [next.mode, next.wait] = ['free', 0];
  if (next.mode === 'free') score(next);
  if (next.mode === 'free') settle(next, things, map, touched);
  else next.wait += STEP;
  if (next.mode === 'goal' && next.wait > GOAL_TIME) Object.assign(next, { mode: 'home', wait: 0, by: null });
  if (next.mode === 'home' && next.wait > LONGEST_HOME) return { ...freshBall(map), left: next.left, right: next.right, kicks: next.kicks };
  return next;
}

/** Of hij na een doelpunt nog bij de pot is. Dan rolt hij eerst weg voordat iemand hem weer kan raken, anders ligt hij er zo weer in. */
function isComingOut({ mode, x, z }: Spot): boolean {
  return mode === 'home' && goals.some((goal) => Math.hypot(goal.x - x, goal.z - z) < 0.55);
}

/** Voorwerpen waar de bal deze stap bij kan. */
function nearThings({ x, z }: Ball, { colliders }: GameMap): Collider[] {
  return colliders.filter((c) => Math.hypot(c.x - x, c.z - z) < (c.kind === 'circle' ? c.r : Math.hypot(c.halfW, c.halfD)) + 0.6);
}

/** Hoogte van wat er onder de bal ligt. */
function floorAt(x: number, z: number, y: number, things: readonly Collider[], map: GameMap): number {
  let floor = map.terrain(x, z);
  for (const c of things) if (c.height > floor && c.height <= y + STEP_UP && isOver(c, x, z, 0.02)) floor = c.height;
  return floor;
}

/** Hoe hard de helling aan de bal trekt, in meters per seconde per seconde. */
function downhill(x: number, z: number, { terrain }: GameMap): { x: number; z: number } {
  const pull = (GRAVITY * ROLLING) / 0.1;
  return { x: (terrain(x - 0.05, z) - terrain(x + 0.05, z)) * pull, z: (terrain(x, z - 0.05) - terrain(x, z + 0.05)) * pull };
}

/** Remt op het gras en volgt de helling. */
function roll(ball: Ball, things: readonly Collider[], map: GameMap): void {
  const { x, z, y } = ball;
  const floor = floorAt(x, z, y, things, map);
  if (y > floor + 0.005 || ball.vy > 0) return;
  if (floor === map.terrain(x, z)) {
    const down = downhill(x, z, map);
    ball.vx += down.x * STEP;
    ball.vz += down.z * STEP;
  }
  const speed = Math.hypot(ball.vx, ball.vz);
  const slower = Math.max(0, speed - (GRASS + DRAG * speed) * (ball.mode === 'goal' ? 3 : 1) * STEP);
  const share = speed > 0 ? slower / speed : 0;
  ball.vx *= share;
  ball.vz *= share;
}

/** Rolt over het vrije gras naar het midden, en wipt over lage randen. */
function steerHome(ball: Ball, movers: readonly Mover[], map: GameMap): void {
  const target = homeward(map, ball);
  const [dx, dz] = [target.x - ball.x, target.z - ball.z];
  const far = Math.hypot(dx, dz);
  const left = Math.hypot(pitch.x - ball.x, pitch.z - ball.z);
  // Iemand voor de pot krijgt even de tijd om opzij te gaan.
  const blocked = isComingOut(ball) && ball.wait < PATIENCE && movers.some((mover) => Math.hypot(mover.x - ball.x - (dx / (far || 1)) * 0.2, mover.z - ball.z - (dz / (far || 1)) * 0.2) < 0.34);
  const pace = blocked || far < 1e-6 ? 0 : Math.min(HOME_SPEED, 0.3 + left * 1.6);
  let [toX, toZ] = [dx / (far || 1), dz / (far || 1)];
  // Om een dier dat in de weg staat, rolt hij heen.
  for (const mover of movers) {
    const [mx, mz] = [mover.x - ball.x, mover.z - ball.z];
    const away = Math.hypot(mx, mz);
    if (away > 0.55 || (mx * toX + mz * toZ) / (away || 1) < 0.35) continue;
    const side = mx * toZ - mz * toX >= 0 ? -1 : 1;
    [toX, toZ] = [(mz / (away || 1)) * side, (-mx / (away || 1)) * side];
    break;
  }
  const [wantX, wantZ] = [toX * pace - ball.vx, toZ * pace - ball.vz];
  const change = Math.hypot(wantX, wantZ);
  const share = Math.min(1, (HOME_PULL * STEP) / (change || 1));
  ball.vx += wantX * share;
  ball.vz += wantZ * share;
  if (left < 0.07) [ball.mode, ball.vx, ball.vz] = ['free', ball.vx * 0.4, ball.vz * 0.4];
  const speed = Math.hypot(ball.vx, ball.vz);
  const onGround = ball.vy === 0;
  if (onGround && speed > 0.3 && isLow(map, ball.x + (ball.vx / speed) * 0.24, ball.z + (ball.vz / speed) * 0.24, ball.y + STEP_UP)) ball.vy = HOP;
}

const overlap = (ball: Ball, { x, y, z }: Pick<Mover, 'x' | 'y' | 'z'>): number =>
  (y > ball.y + 2 * BALL_RADIUS - 0.03 || y + PIGEON_HEIGHT < ball.y ? 0 : PIGEON_RADIUS + BALL_RADIUS - Math.hypot(ball.x - x, ball.z - z));

/** Een dier loopt tegen de bal, of de bal rolt tegen een dier. Alleen de bal gaat opzij. */
function nudge(ball: Ball, mover: Mover): boolean {
  if (overlap(ball, mover) <= 0) return false;
  const away = Math.hypot(ball.x - mover.x, ball.z - mover.z);
  const look = lookAt(mover);
  const [nx, nz] = away > 0.01 ? [(ball.x - mover.x) / away, (ball.z - mover.z) / away] : [look.x, look.z];
  ball.x = mover.x + nx * (PIGEON_RADIUS + BALL_RADIUS);
  ball.z = mover.z + nz * (PIGEON_RADIUS + BALL_RADIUS);
  const pace = Math.hypot(mover.vx, mover.vz);
  let [ax, az] = [nx, nz];
  if (pace > 0.3) {
    const [wx, wz] = [mover.vx / pace, mover.vz / pace];
    if (wx * nx + wz * nz > 0.3) {
      [ax, az] = [nx * (1 - GUIDE) + wx * GUIDE, nz * (1 - GUIDE) + wz * GUIDE];
      const long = Math.hypot(ax, az);
      [ax, az] = [ax / long, az / long];
      // Wat hij nog opzij rolt, houdt het dier met zijn borst grotendeels tegen.
      const aside = (ball.vx * -wz + ball.vz * wx) * 0.7;
      ball.vx += wz * aside;
      ball.vz -= wx * aside;
    }
  }
  const closing = (mover.vx - ball.vx) * ax + (mover.vz - ball.vz) * az;
  if (closing > 0) {
    ball.vx += ax * closing * NUDGE;
    ball.vz += az * closing * NUDGE;
  }
  if (ball.mode === 'home' && pace <= 0.3) return false;
  ball.by = mover.id;
  return true;
}

/** Klem tussen een dier en een muur glipt de bal opzij weg, aan de kant van het veldje als dat even ver is. */
function slipAway(ball: Ball, mover: Mover): void {
  if (overlap(ball, mover) < 0.03) return;
  const [dx, dz] = [ball.x - mover.x, ball.z - mover.z];
  const away = Math.hypot(dx, dz) || 1;
  const [sideX, sideZ] = [-dz / away, dx / away];
  const side = sideX * (pitch.x - ball.x) + sideZ * (pitch.z - ball.z) >= 0 ? 1 : -1;
  if ((ball.vx * sideX + ball.vz * sideZ) * side > 1.5) return;
  ball.vx = sideX * side * 1.7;
  ball.vz = sideZ * side * 1.7;
}

/** Kaatst terug van alles waar hij niet overheen of onderdoor kan, en van de rand van de tuin. */
function bounce(ball: Ball, things: readonly Collider[], map: GameMap): void {
  const hit = (x: number, z: number) => {
    const [dx, dz] = [x - ball.x, z - ball.z];
    const far = Math.hypot(dx, dz);
    if (far < 1e-9) return;
    [ball.x, ball.z] = [x, z];
    const into = (ball.vx * dx + ball.vz * dz) / far;
    if (into >= 0) return;
    // Onderweg naar huis schuift hij langs een voorwerp in plaats van terug te kaatsen, en de potgrond in een doel is zacht.
    const back = into * (ball.mode === 'home' ? 1 : 1 + (ball.mode === 'goal' ? 0.04 : WALL_BOUNCE));
    ball.vx -= (dx / far) * back;
    ball.vz -= (dz / far) * back;
  };
  for (let round = 0; round < 2; round++) {
    for (const c of things) {
      if (ball.y + STEP_UP >= c.height || ball.y + 2 * BALL_RADIUS <= (c.base ?? 0)) continue;
      const free = pushOut(ball.x, ball.z, BALL_RADIUS, c);
      if (free.x !== ball.x || free.z !== ball.z) hit(free.x, free.z);
    }
    const { minX, maxX, minZ, maxZ } = map.bounds;
    hit(Math.min(maxX - BALL_RADIUS, Math.max(minX + BALL_RADIUS, ball.x)), Math.min(maxZ - BALL_RADIUS, Math.max(minZ + BALL_RADIUS, ball.z)));
  }
}

function fall(ball: Ball, things: readonly Collider[], map: GameMap): void {
  const floor = floorAt(ball.x, ball.z, ball.y, things, map);
  if (ball.vy === 0 && ball.y - floor < 0.05) {
    ball.y = floor;
    return;
  }
  ball.y += ball.vy * STEP - (GRAVITY * STEP * STEP) / 2;
  ball.vy -= GRAVITY * STEP;
  if (ball.y > floor) return;
  ball.y = floor;
  ball.vy = ball.vy < -REST_FALL ? -ball.vy * GROUND_BOUNCE : 0;
}

/** Zover voorbij de rand van een pot is het een doelpunt. */
const LINE = 0.07;

/** Ligt de bal in een pot, dan telt hij. */
function score(ball: Ball): void {
  goals.forEach((goal, i) => {
    const { dx, dz } = toLocal({ kind: 'box', ...goal, halfW: 0, halfD: 0, height: 0 }, ball.x, ball.z);
    if (dz > -LINE || dz < -pot.length || Math.abs(dx) > pot.mouth || ball.y > 0.4) return;
    const side = i ? 'right' : 'left';
    ball[side] = Math.min(MOST_GOALS, ball[side] + 1);
    ball.mode = 'goal';
    ball.wait = 0;
  });
}

/** Komt tot stilstand, en telt hoe lang hij al buiten het veldje is. */
function settle(ball: Ball, things: readonly Collider[], map: GameMap, touched: boolean): void {
  const { x, z, y } = ball;
  if (!touched && ball.vy === 0 && Math.hypot(ball.vx, ball.vz) < REST_SPEED && y - floorAt(x, z, y, things, map) < 0.005) {
    // Op een flauwe helling houdt het gras hem tegen, op een steile rolt hij door.
    const down = downhill(x, z, map);
    if (Math.hypot(down.x, down.z) < GRASS) ball.vx = ball.vz = 0;
  }
  ball.wait = touched || isInPlay(ball) ? 0 : ball.wait + STEP;
  if (ball.wait >= AWAY_TIME) Object.assign(ball, { mode: 'home', wait: 0, by: null });
}

/** De bal zoals de host hem bijhoudt. */
export class Football {
  ball: Ball;
  /** Zoals hij een stap geleden was. */
  before: Ball;

  constructor(private readonly map: GameMap) {
    this.ball = this.before = freshBall(map);
  }

  step(movers: readonly Mover[]): void {
    this.before = this.ball;
    this.ball = stepBall(this.ball, movers, this.map);
  }

  /** Een dier pikt. Geeft terug of dat een schot was. */
  peck(from: Mover, wash?: number): boolean {
    if (!canShoot(this.map, from, this.ball, wash)) return false;
    this.ball = shoot(this.ball, from);
    return true;
  }

  /** Voor alles wat geen dier is en de bal toch een zet geeft, zoals de tuinslang. In meters per seconde. */
  push(vx: number, vz: number, vy = 0): void {
    this.ball = pushBall(this.ball, vx, vz, vy);
  }

  /** De stand op nul en de bal in het midden. */
  reset(): void {
    this.ball = this.before = { ...freshBall(this.map), kicks: this.ball.kicks };
  }

  clearScore(): void {
    this.ball = { ...this.ball, left: 0, right: 0 };
  }
}
