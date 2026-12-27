import type { LightMap } from '../maps/types';
import type { AnimalKind } from './animals';
import type { Spot } from './bot';
import { NO_EMOTE } from './emotes';
import { STEP, idle, stepPigeon, type PigeonInput, type PigeonState } from './pigeon';
import { FIRST_BODY, NO_BODY, ROUND_ANIMALS, crowdKinds, openRoles, shuffled, type Body, type RoundBasics, type RoundPhase } from './round';
import { freshStamina } from './stamina';

/** Zoveel seconden sta je achter het hek te wachten. Ruim, want de tuin moet er bij iedereen staan. */
export const COUNT_TIME = 8;
export const LIGHT_TIME = 3 * 60;
/** Van startlijn tot finish, in meters. */
export const TRACK = 60;
/** Zo lang mag je nog bewegen vanaf het moment dat je het meisje ziet draaien. */
export const GRACE = 0.6;
/** Zoveel later mag een gast het zien, door de vertraging van de verbinding heen en terug. */
export const MAX_LAG = 0.5;
/** Hoe lang groen en rood duren. De host loot het, en vertelt het aan niemand. */
export const GREEN_TIME = { min: 2, max: 5 };
export const RED_TIME = { min: 2.4, max: 4.2 };
/** Zijn alle spelers klaar, dan zie je dat nog even voordat de uitslag komt. */
export const END_PAUSE = 1.5;

/** Zo vaak let een AI-dier niet goed op bij rood licht. */
const MISTAKE = 0.17;

export type Light = 'green' | 'red';
export type RunnerState = 'running' | 'safe' | 'out';

export interface Runner {
  body: number;
  /** Null is een AI-dier. */
  player: number | null;
  state: RunnerState;
  /** Meters tot de finish, op een decimeter precies. */
  left: number;
}

export interface LightInfo extends RoundBasics {
  mode: 'light';
  /** Hele seconden tot het hek zakt. */
  countdown: number;
  timeLeft: number;
  light: Light;
  /** Hoe vaak het licht al veranderd is. Een gast stuurt dit terug, zodat de host weet welk licht hij zag. */
  changes: number;
  /** Iedereen, op volgorde: eerst wie binnen is, daarna wie het verst kwam. */
  runners: Runner[];
  /** Het dier dat als eerste over de streep ging, na afloop. Null als niemand het haalde. */
  winner: number | null;
}

export interface LightPlayer {
  id: number;
  animal: AnimalKind;
}

/** Wat een AI-dier bij dit licht van plan is. */
interface Plan {
  /** Seconden tot hij doorheeft dat het licht anders is. */
  reaction: number;
  /** Zo lang durft hij door te lopen bij groen. */
  nerve: number;
  runs: boolean;
}

interface Actor {
  body: Body;
  player: number | null;
  state: RunnerState;
  /** Zoveel seconden weet hij al dat het rood is. */
  seen: number;
  /** Hoe brutaal een AI-dier is, van 0 tot 1. Wie brutaal is, rent meer en aarzelt minder. */
  daring: number;
  plan: Plan;
  /** Hier rent een AI-dier recht vooruit. */
  lane: number;
}

const seconds = (time: number) => Math.max(0, Math.ceil(time - 1e-6));

/** Of iemand zelf iets doet. Rondkijken mag, en geduwd worden of uitglijden telt niet. */
export const isMoving = ({ moveX, moveZ, jump, peck, emote }: PigeonInput): boolean => Math.hypot(moveX, moveZ) > 0.05 || jump || peck || emote !== undefined;

/** Bij rood licht rust je niet uit: het balkje kan dan alleen leger worden. */
export function holdStamina(before: PigeonState, after: PigeonState): PigeonState {
  return before.stamina && after.stamina && after.stamina.left > before.stamina.left ? { ...after, stamina: before.stamina } : after;
}

/** De regels van Red light, green light. Alleen de host gebruikt dit. */
export class LightRound {
  phase: RoundPhase = 'counting';
  /** Wordt hoger als de spelers iets nieuws moeten horen. */
  version = 0;

  private readonly actors: Actor[];
  private countLeft = COUNT_TIME;
  private timeLeft = LIGHT_TIME;
  private light: Light = 'green';
  private changes = 0;
  /** Hoe lang dit licht al aan is, en hoe lang het duurt. */
  private lightFor = 0;
  private lightTime: number;
  private doneFor = 0;
  /** Wie er binnen is, met de eerste vooraan. */
  private readonly home: Actor[] = [];
  /** De eindstand. Die verandert niet meer als er daarna iemand weggaat. */
  private final: Runner[] | null = null;
  private winner: number | null = null;
  private told = '';

  constructor(private readonly place: LightMap, players: readonly LightPlayer[], private readonly random: () => number = Math.random) {
    const { slots, yaw } = place.start;
    const spots = shuffled(slots, random);
    this.lightTime = this.between(GREEN_TIME);
    const rest = crowdKinds(random).slice(0, Math.max(0, ROUND_ANIMALS - players.length));
    this.actors = openRoles(players, rest, random).map(({ kind, player }, i) => {
      const { x, z } = spots[i]!;
      const daring = random();
      const state: PigeonState = {
        x, z, y: place.terrain(x, z), yaw, head: 0, vx: 0, vz: 0, vy: 0, peckLeft: 0, pecks: 0, slowLeft: 0, carries: false, life: 0, stamina: freshStamina(), ...NO_EMOTE,
      };
      return { body: { id: FIRST_BODY + i, kind, state, attacks: 0, angry: false, dead: false }, player, state: 'running', seen: 0, daring, plan: this.plan('green', daring), lane: z };
    });
  }

  /** Tot de start staat het hek er nog. */
  get map(): LightMap | LightMap['start']['open'] {
    return this.phase === 'counting' ? this.place : this.place.start.open;
  }

  get bodies(): Body[] {
    return this.actors.map(({ body }) => body);
  }

  bodyOf(player: number): Body | null {
    return this.actorOf(player)?.body ?? null;
  }

  info(player: number): LightInfo {
    return {
      mode: 'light',
      phase: this.phase,
      bodyId: this.bodyOf(player)?.id ?? NO_BODY,
      animals: this.actors.map(({ body: { id, kind } }) => ({ id, kind })),
      countdown: seconds(this.countLeft),
      timeLeft: seconds(this.timeLeft),
      light: this.light,
      changes: this.changes,
      runners: this.final ?? this.ranking(),
      winner: this.winner,
    };
  }

  controls(player: number): boolean {
    const actor = this.actorOf(player);
    return this.phase === 'playing' && actor !== undefined && actor.state !== 'out';
  }

  control(player: number, input: PigeonInput): void {
    const actor = this.actorOf(player);
    if (actor && this.controls(player)) this.step(actor, input);
  }

  /** Iemand vertrekt. Zijn dier verdwijnt, en de ronde gaat door. */
  leave(player: number): void {
    const actor = this.actorOf(player);
    if (!actor) return;
    this.actors.splice(this.actors.indexOf(actor), 1);
    if (this.phase !== 'over' && this.home.includes(actor)) this.home.splice(this.home.indexOf(actor), 1);
    this.version++;
  }

  tick(): void {
    const isPlaying = this.phase === 'playing';
    for (const actor of this.actors) {
      const { body, player } = actor;
      if (isPlaying && player === null && actor.state !== 'out') this.step(actor, this.think(actor));
      // Wie af is, of nog moet wachten, komt neer en remt af.
      else if (!isPlaying || actor.state === 'out') body.state = stepPigeon(body.state, idle(body.state), this.map);
    }
    if (this.phase === 'counting') {
      this.countLeft -= STEP;
      if (seconds(this.countLeft) === 0) this.start();
    } else if (isPlaying) this.play();
    const news = [this.countLeft, this.timeLeft].map(seconds).join();
    if (news !== this.told) this.version++;
    this.told = news;
  }

  private start(): void {
    this.phase = 'playing';
    this.version++;
  }

  private play(): void {
    this.arrive();
    this.timeLeft -= STEP;
    if (seconds(this.timeLeft) === 0) {
      for (const actor of this.actors) if (actor.state === 'running') this.fall(actor);
      return this.finish();
    }
    const isBusy = this.actors.some(({ player, state }) => player !== null && state === 'running');
    this.doneFor = isBusy ? 0 : this.doneFor + STEP;
    if (this.doneFor > END_PAUSE) return this.finish();
    this.lightFor += STEP;
    if (this.lightFor >= this.lightTime) this.change();
  }

  /** Het licht verandert: het meisje draait zich om, of weer terug naar de boom. */
  private change(): void {
    this.light = this.light === 'green' ? 'red' : 'green';
    this.lightTime = this.between(this.light === 'green' ? GREEN_TIME : RED_TIME);
    this.lightFor = 0;
    this.changes++;
    for (const actor of this.actors) {
      actor.seen = 0;
      // Wie bij rood nog even doorgaat, doet dat in hetzelfde tempo.
      if (actor.player === null) actor.plan = { ...this.plan(this.light, actor.daring), ...(this.light === 'red' && { runs: actor.plan.runs }) };
    }
    this.version++;
  }

  private step(actor: Actor, input: PigeonInput): void {
    const { body } = actor;
    const isRed = this.light === 'red';
    if (isRed && actor.state === 'running') {
      // Een gast ziet het later dan de host. Zijn tijd gaat pas in als hij het rode licht gezien heeft.
      if (input.light === undefined || input.light >= this.changes) actor.seen += STEP;
      const isLate = actor.seen > GRACE || this.lightFor > GRACE + MAX_LAG;
      if (isLate && isMoving(input)) return this.fall(actor);
    }
    const next = stepPigeon(body.state, input, actor.state === 'safe' ? this.place.race.home : this.map);
    body.state = isRed ? holdStamina(body.state, next) : next;
  }

  private fall(actor: Actor): void {
    actor.state = 'out';
    actor.body.dead = true;
    this.version++;
  }

  /** Over de streep is veilig. Gaan er twee tegelijk over, dan is de voorste eerst. */
  private arrive(): void {
    const { finish } = this.place.race;
    const fresh = this.actors.filter(({ state, body }) => state === 'running' && body.state.x <= finish).sort((a, b) => a.body.state.x - b.body.state.x);
    for (const actor of fresh) {
      actor.state = 'safe';
      this.home.push(actor);
      this.version++;
    }
  }

  private finish(): void {
    this.winner = this.home[0]?.body.id ?? null;
    this.final = this.ranking();
    this.phase = 'over';
    this.version++;
  }

  private ranking(): Runner[] {
    const { home } = this;
    const { finish } = this.place.race;
    const left = ({ body, state }: Actor) => (state === 'safe' ? 0 : Math.min(TRACK, Math.max(0, Math.round((body.state.x - finish) * 10) / 10)));
    const others = this.actors.filter((actor) => !home.includes(actor)).sort((a, b) => left(a) - left(b) || a.body.id - b.body.id);
    return [...home, ...others].map((actor) => ({ body: actor.body.id, player: actor.player, state: actor.state, left: left(actor) }));
  }

  private actorOf(player: number): Actor | undefined {
    return this.actors.find((actor) => actor.player === player);
  }

  private between({ min, max }: { min: number; max: number }): number {
    return min + this.random() * (max - min);
  }

  // --- AI-dieren ---

  private plan(light: Light, daring: number): Plan {
    const { random } = this;
    // Een goede reactie valt ruim binnen de marge, een foute er net buiten.
    const slip = light === 'red' && random() < MISTAKE;
    const reaction = light === 'green' ? 0.1 + random() * 0.5 : slip ? GRACE + 0.1 + random() * 0.5 : 0.15 + random() * (GRACE - 0.25);
    return { reaction, nerve: 1.4 + 3.2 * daring + random() * 2, runs: random() < 0.5 + 0.6 * daring };
  }

  private think(actor: Actor): PigeonInput {
    const { body: { state }, plan, lane } = actor;
    const still = idle(state);
    if (actor.state === 'safe') {
      // Nog een stukje doorlopen, om het meisje heen, zodat de streep vrij blijft.
      const spot = { x: this.place.race.finish - 1.3, z: lane };
      return state.x <= spot.x + 0.1 ? still : { ...this.walk(state, spot), sprint: false };
    }
    const isAware = this.lightFor >= plan.reaction;
    const goes = this.light === 'green' ? isAware && this.lightFor < plan.nerve : !isAware && state.vx < -0.3;
    return goes ? { ...this.walk(state, { x: state.x - 3, z: lane }), sprint: plan.runs } : still;
  }

  private walk(state: PigeonState, to: Spot): PigeonInput {
    const yaw = Math.atan2(state.x - to.x, state.z - to.z);
    return { ...idle(state), yaw, moveX: -Math.sin(yaw), moveZ: -Math.cos(yaw) };
  }
}
