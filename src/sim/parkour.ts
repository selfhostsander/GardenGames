import { footing, isOnFloor, reached, respawnAt } from '../maps/course';
import type { GameMap, ParkourMap } from '../maps/types';
import type { AnimalKind } from './animals';
import { NO_EMOTE } from './emotes';
import { STEP, idle, stepPigeon, type PigeonInput, type PigeonState } from './pigeon';
import { FIRST_BODY, NO_BODY, openRoles, shuffled, type Body, type RoundBasics, type RoundPhase } from './round';
import { freshStamina } from './stamina';

/** Zoveel seconden sta je achter het hek te wachten. Ruim, want de tuin moet er bij iedereen staan. */
export const PARKOUR_COUNT = 8;
export const PARKOUR_TIME = 3 * 60;
/** Is de eerste binnen, dan heeft de rest nog zoveel seconden. */
export const PARKOUR_LAST = 30;
/** Zo lang lig je naast de baan voordat je weer op je controlepunt staat. */
export const FALL_TIME = 0.5;
/** En zo lang sta je daar dan nog stil. Anders loopt wie de knop nog vasthoudt er meteen weer af. */
export const RECOVER_TIME = 0.4;

/** Hoever een speler op de baan is. */
export interface Climber {
  player: number;
  body: number;
  /** Hoeveel controlepunten hij heeft, met de finish als laatste. */
  had: number;
  /** In tienden van seconden, zodra hij binnen is. */
  time: number | null;
  /** Hij ligt naast de baan en gaat zo terug. */
  fallen: boolean;
}

export interface ParkourInfo extends RoundBasics {
  mode: 'parkour';
  /** Hele seconden tot het hek zakt. */
  countdown: number;
  /** Hele seconden dat de ronde bezig is. */
  time: number;
  /** Hele seconden die er nog over zijn. */
  timeLeft: number;
  /** De eerste is binnen, dus de laatste seconden lopen. */
  lastCall: boolean;
  /** Alle spelers, met de voorste bovenaan. */
  climbers: Climber[];
}

export interface ParkourPlayer {
  id: number;
  animal: AnimalKind;
}

interface Actor {
  body: Body;
  player: number;
  had: number;
  time: number | null;
  /** Bij welke stap hij elk controlepunt had. */
  steps: number[];
  /** Hij stond al op de baan, dus nu is ook de vlonder een val. */
  started: boolean;
  /** Seconden dat hij al naast de baan ligt, of null. */
  down: number | null;
}

const seconds = (time: number) => Math.max(0, Math.ceil(time - 1e-6));

/** De plaats van een speler. Wie nog geen controlepunt heeft, deelt de laatste. */
export const climberPlace = (climbers: readonly Climber[], climber: Climber): number =>
  climber.had > 0 ? climbers.indexOf(climber) + 1 : climbers.filter(({ had }) => had > 0).length + 1;

/** De regels van Parkour. Er zijn alleen spelers, en die botsen niet met elkaar. Alleen de host gebruikt dit. */
export class ParkourRound {
  phase: RoundPhase = 'counting';
  /** Wordt hoger als de spelers iets nieuws moeten horen. */
  version = 0;

  private readonly actors: Actor[];
  private readonly open: GameMap & { bare: GameMap };
  private countLeft = PARKOUR_COUNT;
  /** Hele stappen sinds het hek zakte. */
  private steps = 0;
  /** Bij welke stap de eerste binnenkwam. */
  private firstAt: number | null = null;
  /** De eindstand. Die verandert niet meer als er daarna iemand weggaat. */
  private final: Climber[] | null = null;
  private told = '';

  constructor(private readonly place: ParkourMap, players: readonly ParkourPlayer[], random: () => number = Math.random) {
    const { slots, yaw, y } = place.start;
    const spots = shuffled(slots, random);
    this.open = { ...place.start.open, bare: place.bare };
    this.actors = openRoles(players, [], random).map(({ kind, player }, i) => {
      const { x, z } = spots[i]!;
      const state: PigeonState = {
        x, z, y: y ?? place.terrain(x, z), yaw, head: 0, vx: 0, vz: 0, vy: 0, peckLeft: 0, pecks: 0, slowLeft: 0, carries: false, life: 0, stamina: freshStamina(), ...NO_EMOTE,
      };
      return { body: { id: FIRST_BODY + i, kind, state, attacks: 0, angry: false, dead: false }, player: player!, had: 0, time: null, steps: [], started: false, down: null };
    });
  }

  /** Tot de start staat het hek er nog. */
  get map(): GameMap {
    return this.phase === 'counting' ? this.place : this.place.start.open;
  }

  get bodies(): Body[] {
    return this.actors.map(({ body }) => body);
  }

  bodyOf(player: number): Body | null {
    return this.actorOf(player)?.body ?? null;
  }

  info(player: number): ParkourInfo {
    return {
      mode: 'parkour',
      phase: this.phase,
      bodyId: this.bodyOf(player)?.id ?? NO_BODY,
      animals: this.actors.map(({ body: { id, kind } }) => ({ id, kind })),
      countdown: seconds(this.countLeft),
      time: Math.floor(this.steps * STEP + 1e-6),
      timeLeft: this.timeLeft,
      lastCall: this.firstAt !== null,
      climbers: this.final ?? this.ranking(),
    };
  }

  controls(player: number): boolean {
    return this.phase === 'playing' && this.actorOf(player) !== undefined;
  }

  control(player: number, input: PigeonInput): void {
    const actor = this.actorOf(player);
    if (!actor || !this.controls(player)) return;
    this.move(actor, input);
    if (actor.time === null && actor.down === null) this.judge(actor);
  }

  /** Iemand vertrekt. Zijn dier verdwijnt, en de ronde gaat door. */
  leave(player: number): void {
    const actor = this.actorOf(player);
    if (!actor) return;
    this.actors.splice(this.actors.indexOf(actor), 1);
    this.version++;
  }

  tick(): void {
    if (this.phase === 'counting') {
      this.standStill();
      this.countLeft -= STEP;
      if (seconds(this.countLeft) === 0) this.enter('playing');
    } else if (this.phase === 'over') this.standStill();
    else this.play();
    const news = `${seconds(this.countLeft)} ${this.timeLeft}`;
    if (news !== this.told) this.version++;
    this.told = news;
  }

  private play(): void {
    this.steps++;
    for (const actor of this.actors) {
      if (actor.down === null) continue;
      actor.down += STEP;
      if (seconds(FALL_TIME - actor.down) === 0) this.putBack(actor);
    }
    if (this.timeLeft === 0 || this.actors.every(({ time }) => time !== null)) {
      this.final = this.ranking();
      this.enter('over');
    }
  }

  private move(actor: Actor, input: PigeonInput): void {
    const { body } = actor;
    body.state = stepPigeon(body.state, input, actor.time === null ? this.map : this.place.home);
  }

  /** Staat dit dier op een controlepunt, of is het van de baan gevallen? */
  private judge(actor: Actor): void {
    const { body: { state } } = actor;
    const { bare, course } = this.place;
    const stands = footing(this.open, state);
    if (stands === 'beside' && (actor.started || !isOnFloor(course, state))) {
      actor.down = 0;
      this.version++;
    }
    if (stands !== 'course') return;
    actor.started = true;
    const had = reached(bare, course, actor.had, state);
    if (had === actor.had) return;
    actor.had = had;
    actor.steps.push(this.steps);
    if (had > course.checkpoints.length) {
      actor.time = Math.round(this.steps * STEP * 10);
      this.firstAt ??= this.steps;
    }
    this.version++;
  }

  /** Terug op het laatste controlepunt, of bij de start. Aan het nieuwe levensgetal ziet iedereen dat dit dier niet gelopen heeft. */
  private putBack(actor: Actor): void {
    const { body, had } = actor;
    body.state = {
      ...body.state, ...respawnAt(this.place.bare, this.place.course, had), head: 0, vx: 0, vz: 0, vy: 0, emote: 0,
      // Wie pikt, kan niet lopen of springen. Een gast weet dat ook, dus die hoeft hier niets extra's voor te weten.
      peckLeft: RECOVER_TIME, life: body.state.life + 1,
    };
    actor.down = null;
    actor.started = had > 0;
    this.version++;
  }

  /** Iedereen remt af en komt neer. */
  private standStill(): void {
    for (const actor of this.actors) this.move(actor, idle(actor.body.state));
  }

  private enter(phase: RoundPhase): void {
    this.phase = phase;
    this.version++;
  }

  private get timeLeft(): number {
    const sinceFirst = this.firstAt === null ? 0 : this.steps - this.firstAt;
    return seconds(Math.min(PARKOUR_TIME - this.steps * STEP, this.firstAt === null ? Infinity : PARKOUR_LAST - sinceFirst * STEP));
  }

  /** Het verst eerst. Wie even ver is, staat voor als hij daar eerder was. */
  private ranking(): Climber[] {
    const order = (a: Actor, b: Actor) => {
      if (a.had !== b.had) return b.had - a.had;
      for (let i = a.had - 1; i >= 0; i--) if (a.steps[i] !== b.steps[i]) return a.steps[i]! - b.steps[i]!;
      return a.body.id - b.body.id;
    };
    return [...this.actors].sort(order).map(({ player, body, had, time, down }) => ({ player, body: body.id, had, time, fallen: down !== null }));
  }

  private actorOf(player: number): Actor | undefined {
    return this.actors.find((actor) => actor.player === player);
  }
}
