import type { Collider, GameMap, Trampoline } from '../maps/types';
import { GRAVITY, JUMP_HEIGHT, PIGEON_RADIUS, STEP, type PigeonInput, type PigeonState } from './pigeon';
import { isOver, toLocal, toWorld } from './shape';

/**
 * De hangmat in de lobbytuin is een trampoline. Land je erop, dan zakt het doek even door en veert het je weer omhoog. Hoe
 * hoog, hangt af van wanneer je op springen drukt. Alles wat daarvoor nodig is, staat in `Bounce`. Host en gast rekenen er
 * dus hetzelfde mee, ook als een ander je lanceert: de host zet dan alleen dat het doek je opving, en de sprong zelf komt
 * een paar stappen later. In die tijd is het bericht meestal al bij de gast.
 */
export interface Bounce {
  /** Aantal stappen dat het doek je nu al opvangt, of 0 in de lucht. */
  sag: number;
  /** Aantal stappen sinds je voor het laatst op springen drukte. Telt niet verder dan `LONG_AGO`. */
  pressed: number;
  /** Of springen bij de vorige stap ook al ingedrukt was. Ingedrukt houden is maar één keer drukken. */
  down: boolean;
  /** De laatste keer drukken kwam te snel na die daarvoor. */
  rushed: boolean;
  /** Zoveel meter boven het doek kwam je vandaan. */
  from: number;
  /** Zo hoog gooit een ander die bij je landt je op, in meters boven het doek. */
  pushed: number;
  /** Hoger dan een gewone sprong. Dan blijf je boven het doek. */
  high: boolean;
}

/** Zo hoog komen je poten nooit, in meters boven het laagste punt van het doek. Dat is een meter boven de schutting. */
export const BOUNCE_LIMIT = 2.3;
/** Zoveel stappen, een kleine kwart seconde, vangt het doek je op voordat het je weer omhoog gooit. */
export const SAG_STEPS = 7;
/**
 * Het beste moment om te drukken: een halve stap na het landen, want je ziet het altijd iets later dan het gebeurt. Een
 * tiende seconde ernaast is ook perfect. Daarna telt het steeds minder, tot je er een derde seconde naast zit.
 */
const [BEST, PERFECT, FADES] = [0.5, 2.5, 7];
/** Een sprong die eerder dan zoveel stappen voor het landen komt, hoort daar niet bij. */
const EARLY = PERFECT + FADES - BEST;
/** Twee keer drukken binnen zoveel stappen is maar wat rammen, en dat telt niet als goed gemikt. */
const RUSHED = 14;
const LONG_AGO = 60;
/** Perfect gemikt kom je zoveel dichter bij de hoogste sprong. Helemaal mis houd je de helft over. */
const [GAIN, MISSED] = [0.3, 0.5];
/** Zonder te springen veer je zoveel van je hoogte terug, en onder deze hoogte blijf je liggen. */
const [LAZY, REST] = [0.35, 0.12];
/** Van minder hoog dan dit geeft het doek alleen een beetje mee. Zo loop en spring je er gewoon in, en loop je er rustig doorheen. */
const SOFT = 0.3;
/** Zoveel van de hoogte waar iemand vandaan komt gaat naar wie er ook op het doek staat. */
const SHARED = 0.8;
/** Wie zelf ook net landt, krijgt nog zoveel van de laagste van de twee erbij. */
const TOGETHER = 0.25;
/** Zoveel kun je tijdens een hoge sprong nog bijsturen. */
const STEER = 0.45;
/** Een hoge sprong gaat niet verder dan dit van het midden, langs en dwars. Aan de zijkant val je dan net naast het doek. */
const [ALONG, ACROSS] = [1.15, 0.64];
/** Zo ver om de hangmat heen houden we bij wanneer je drukt. */
const [NEAR_ALONG, NEAR_ACROSS] = [1.8, 1.2];

/** Ruim boven alles wat er kan. Een groter getal over het netwerk is onzin. */
const HIGHEST = 5;

const CALM: Bounce = { sag: 0, pressed: LONG_AGO, down: false, rushed: false, from: 0, pushed: 0, high: false };
/** Net zo grof als over het netwerk, zodat host en gast met hetzelfde getal rekenen. */
const rounded = (value: number) => Math.round(value * 1e4) / 1e4;

const isBetween = (value: unknown, most: number): value is number => typeof value === 'number' && value >= 0 && value <= most;
const isCount = (value: unknown, most: number): value is number => isBetween(value, most) && Number.isInteger(value);

/** Leest wat er over het netwerk kwam. Undefined bij onzin. */
export function parseBounce(data: unknown): Bounce | undefined {
  if (typeof data !== 'object' || data === null) return undefined;
  const { sag, pressed, down, rushed, from, pushed, high } = data as Record<string, unknown>;
  if (!isCount(sag, SAG_STEPS) || !isCount(pressed, LONG_AGO) || !isBetween(from, HIGHEST) || !isBetween(pushed, HIGHEST)) return undefined;
  if (typeof down !== 'boolean' || typeof rushed !== 'boolean' || typeof high !== 'boolean') return undefined;
  return { sag, pressed, down, rushed, from, pushed, high };
}

export function parseHighJump(data: unknown): HighJump | null {
  if (typeof data !== 'object' || data === null) return null;
  const { name, height } = data as Record<string, unknown>;
  return typeof name === 'string' && name.length <= 200 && isBetween(height, HIGHEST) && height > 0 ? { name, height } : null;
}

type Walk = (state: PigeonState, input: PigeonInput, map: GameMap) => PigeonState;
type Spot = Pick<PigeonState, 'x' | 'y' | 'z'>;

const frame = ({ x, z, turn = 0 }: Trampoline): Collider => ({ kind: 'box', x, z, halfW: 0, halfD: 0, height: 0, turn });

/** Hoe hoog het doek is waar dit dier op staat, of null als het ergens anders is. `slack` is hoeveel zijn hoogte mag schelen. */
export function clothUnder({ cloth }: Trampoline, { x, y, z }: Spot, slack = 0.005): number | null {
  return cloth.find((c) => Math.abs(c.height - y) < slack && isOver(c, x, z, PIGEON_RADIUS * 0.6))?.height ?? null;
}

/** Tot hoe hoog dit dier nog komt als er niets in de weg zit. Blijft de hele vlucht gelijk. */
export const apexOf = ({ y, vy }: Pick<PigeonState, 'y' | 'vy'>): number => y + (vy * Math.abs(vy)) / (2 * GRAVITY);

/** Eén stap van een dier in een tuin met een trampoline. `walk` is de gewone stap. */
export function stepOnTrampoline(state: PigeonState, input: PigeonInput, map: GameMap, spot: Trampoline, walk: Walk): PigeonState {
  const before = state.bounce ?? CALM;
  const press = pressOf(before, input.jump);
  if (before.sag > 0) {
    // Zolang het doek je opvangt, sta je stil.
    const caught = { ...state, vx: 0, vz: 0 };
    const still = { ...input, moveX: 0, moveZ: 0, jump: false };
    if (before.sag < SAG_STEPS) return { ...walk(caught, still, map), bounce: { ...before, ...press, sag: before.sag + 1 } };
    const height = launchHeight({ ...before, ...press }, spot.low + BOUNCE_LIMIT - state.y);
    if (height < REST) return walk(caught, still, map);
    return { ...walk({ ...caught, vy: Math.sqrt(2 * GRAVITY * height) }, still, map), bounce: { ...CALM, ...press, high: height > JUMP_HEIGHT + 0.01 } };
  }

  const { high } = before;
  let next = walk(state, high ? { ...input, moveX: input.moveX * STEER, moveZ: input.moveZ * STEER } : input, map);
  if (high) next = keepAbove(spot, state, next);
  if (next.vy === 0) {
    const from = state.vy < 0 && clothUnder(spot, next) !== null ? rounded(apexOf({ y: state.y, vy: -state.vy }) - next.y) : 0;
    return from < SOFT ? next : { ...next, bounce: { ...before, ...press, sag: 1, from, pushed: 0, high: false } };
  }
  return high || isNear(spot, next) ? { ...next, bounce: { ...before, ...press } } : next;
}

function pressOf({ pressed, down, rushed }: Bounce, jump: boolean): Pick<Bounce, 'pressed' | 'down' | 'rushed'> {
  if (jump && !down) return { pressed: 0, down: true, rushed: pressed < RUSHED };
  return { pressed: Math.min(LONG_AGO, pressed + 1), down: jump, rushed };
}

/** Hoe goed je mikte, van 0 tot 1. `late` is hoeveel stappen na het landen je drukte. */
const aim = (late: number) => Math.min(1, Math.max(0, 1 - (Math.abs(late - BEST) - PERFECT) / FADES));

/** Hoe hoog het doek je opgooit, vanaf waar je nu staat. `most` is hoe hoog het vanaf hier hooguit mag. */
function launchHeight({ pressed, down, rushed, from, pushed }: Bounce, most: number): number {
  const push = Math.min(most, pushed);
  if (pressed > SAG_STEPS + EARLY && !down) return Math.max(push, from * LAZY);
  const had = Math.min(most, Math.max(from, push) + Math.min(from, push) * TOGETHER);
  const missed = had * MISSED;
  const best = had + (most - had) * GAIN;
  // Drukken geeft altijd minstens een gewone sprong.
  return Math.max(push, Math.min(most, JUMP_HEIGHT), missed + (best - missed) * (rushed ? 0 : aim(SAG_STEPS - pressed)));
}

function isNear(spot: Trampoline, { x, z }: Spot): boolean {
  const { dx, dz } = toLocal(frame(spot), x, z);
  return Math.abs(dx) < NEAR_ALONG && Math.abs(dz) < NEAR_ACROSS;
}

/** Bij een hoge sprong kom je niet verder dan net naast het doek. Anders land je op de schuur, de kooien of de schutting. */
function keepAbove(spot: Trampoline, before: PigeonState, next: PigeonState): PigeonState {
  const place = frame(spot);
  const [was, is] = [toLocal(place, before.x, before.z), toLocal(place, next.x, next.z)];
  // Wie daar al was, wordt niet teruggetrokken.
  const within = (value: number, old: number, most: number) => Math.min(Math.max(most, Math.abs(old)), Math.max(-Math.max(most, Math.abs(old)), value));
  const [dx, dz] = [within(is.dx, was.dx, ALONG), within(is.dz, was.dz, ACROSS)];
  if (dx === is.dx && dz === is.dz) return next;
  const { x, z } = toWorld(place, dx, dz);
  return { ...next, x, z, vx: (x - before.x) / STEP, vz: (z - before.z) / STEP };
}

// --- Alleen bij de host ---

export interface HighJump {
  /** De naam van wie zo hoog kwam. */
  name: string;
  /** Hoogte van de poten boven de grond, in meters. */
  height: number;
}

interface Jumper { id: number; state: PigeonState }

/** Lanceert wie er samen op het doek staan, en onthoudt de hoogste sprong zolang deze tuin bestaat. */
export class Jumps {
  highest: { id: number; height: number } | null = null;

  constructor(private readonly spot: Trampoline | undefined) {}

  /** Na elke stap van een dier. `before` is hoe het er daarvoor aan toe was. */
  follow(jumper: Jumper, before: PigeonState, all: readonly Jumper[]): void {
    if (!this.spot) return;
    const { state } = jumper;
    if (state.bounce?.sag === 1) this.share(this.spot, jumper, all);
    if (!before.bounce?.high || before.vy <= 0 || state.vy > 0) return;
    const height = Math.round(apexOf(before) * 100) / 100;
    if (height > (this.highest?.height ?? 0)) this.highest = { id: jumper.id, height };
  }

  /** Iemand landt. Iedereen die ook op het doek staat, gaat de lucht in. */
  private share(spot: Trampoline, lander: Jumper, all: readonly Jumper[]): void {
    const { bounce } = lander.state;
    if (!bounce || bounce.from < SOFT) return;
    let back = bounce.pushed;
    for (const other of all) {
      const { state } = other;
      if (other === lander || state.vy !== 0 || clothUnder(spot, state) === null) continue;
      const own = state.bounce ?? { ...CALM, sag: 1 };
      other.state = { ...state, bounce: { ...own, pushed: Math.max(own.pushed, rounded(bounce.from * SHARED)) } };
      if (own.from >= SOFT) back = Math.max(back, rounded(own.from * SHARED));
    }
    lander.state = { ...lander.state, bounce: { ...bounce, pushed: back } };
  }
}
