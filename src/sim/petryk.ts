import type { PetrykMap } from '../maps/types';
import type { AnimalKind } from './animals';
import type { Spot } from './bot';
import { walkTime, type ChildWalk } from './petrykWalk';
import { PIGEON_HEIGHT, STEP, groundHeight, type PigeonState } from './pigeon';
import { ROUND_ANIMALS, Round, aim, crowdKinds, openRoles, type Actor, type RoundBasics } from './round';
import { RUN_TIME, refill, withRunTime } from './stamina';

/** Zoveel seconden duurt de ronde, vanaf het moment dat de spelers zelf lopen. */
export const ROUND_TIME = 5 * 60;
export const POINTS_PER_SECOND = 1;
/** Extra punten als je met het blaadje bij het roepende kindje komt. */
export const CHILD_POINTS = 10;
/** Zo dichtbij het kindje moet je komen, van midden tot midden. */
export const CHILD_REACH = 0.9;
/** Zoveel seconden zit er tussen het begin van twee keer roepen. */
export const CALL_EVERY = { min: 20, max: 30 };
/** Zo lang wacht het kindje op het blaadje. */
export const CALL_TIME = 10;
/** Zo lang kan niemand het blaadje van een nieuwe drager afpakken. */
export const SAFE_TIME = 1;
/** Zo dicht moet je bij een los blaadje komen om het te pakken. */
export const LEAF_REACH = 0.4;
/** Zo lang zwaait het kindje nog na een beloning. Daarna loopt het ergens anders heen. */
export const GOODBYE_TIME = 2;
/** Zo ver verderop gaat het kindje staan, als dat kan. */
export const MOVE_FAR = 4;
/** Zoveel ruimte houdt het daarbij tot het losse blaadje, van midden tot midden. */
export const MOVE_ROOM = 0.9;
/** Zo ver moeten alle dieren en het losse blaadje van hem af zijn voordat hij op zijn nieuwe plek weer solide wordt. Dan wordt er niemand weggeduwd. */
export const SOLID_ROOM = 0.6;
/** Zo lang staat hij minstens stil voordat hij weer roept. */
export const CATCH_BREATH = 2;

/** Zoveel seconden rennen zitten er in een vol balkje als je het blaadje hebt. */
export const CARRY_RUN_TIME = 4;
/** Zoveel van een vol balkje krijgt wie het blaadje afpakt erbij. */
export const THIEF_REFILL = 0.5;

/** Een plek op de grond of boven op een voorwerp. */
export type LeafSpot = Spot & { y: number };

export interface PetrykScore {
  player: number;
  body: number;
  points: number;
  /** Hoe vaak deze speler het kindje op tijd bereikte. */
  visits: number;
}

export interface PetrykInfo extends RoundBasics {
  mode: 'petryk';
  /** Hele seconden die de ronde nog duurt. */
  timeLeft: number;
  /** Alle spelers die nog meedoen. */
  scores: PetrykScore[];
  /** De speler met het slablaadje. */
  holder: number | null;
  /** Waar het blaadje ligt als niemand het heeft. */
  leaf: LeafSpot | null;
  /** Hele seconden dat het kindje nog wacht. Nul als het niet roept. */
  callLeft: number;
  /** Op welke plek het kindje staat of waar het heen loopt: het nummer in `places` van de tuin. */
  child: number;
  /** Of het kindje net een beloning gaf en nu gedag zwaait. */
  leaving: boolean;
  /** Vanaf welke plek het loopt en hoelang al, of null als het stilstaat. De route zelf rekent iedereen uit, zie `childAt`. */
  walk: ChildWalk | null;
  /** Of je tegen hem aan botst. Dat is niet zo als hij loopt, en ook niet zolang er iemand op zijn nieuwe plek staat. */
  solid: boolean;
  /** Pas na afloop gevuld. Bij een gelijke stand zijn het er meer. */
  winners: number[];
}

export interface PetrykPlayer {
  id: number;
  animal: AnimalKind;
}

/** Hele seconden om te laten zien. De kleine marge vangt afronding op. */
const seconds = (time: number) => Math.max(0, Math.ceil(time - 1e-6));

const carrying = (state: PigeonState, carries: boolean): PigeonState =>
  ({ ...state, carries, emote: 0, stamina: withRunTime(state.stamina, carries ? CARRY_RUN_TIME : RUN_TIME) });

/** De regels van Petryk: houd het slablaadje zo lang mogelijk vast. Alleen de host gebruikt dit. */
export class PetrykRound extends Round {
  private timeLeft = ROUND_TIME;
  private holder: Actor | null = null;
  private leaf: LeafSpot | null;
  private safeLeft = 0;
  private callLeft = 0;
  private untilCall: number;
  /** Seconden met het blaadje en geslaagde tochten naar het kindje, voor elke speler. */
  private readonly tally = new Map<Actor, { held: number; visits: number }>();
  /** De getallen die de spelers als laatste gehoord hebben. */
  private told = '';
  /** De tuin met het kindje op elke plek, en op welke het nu staat. */
  private readonly places: readonly PetrykMap[];
  private place = 0;
  /** Seconden dat het kindje nog zwaait voor het weggaat. */
  private goodbyeLeft = 0;
  private walk: ChildWalk | null = null;
  private solid = true;
  /** De eindstand. Die verandert niet meer als er daarna iemand weggaat. */
  private final: PetrykScore[] | null = null;

  constructor(map: PetrykMap, players: readonly PetrykPlayer[], random: () => number = Math.random) {
    super(map, openRoles(players, crowdKinds(random).slice(0, ROUND_ANIMALS - players.length), random), random);
    const { x, z } = map.petryk.leaf;
    this.leaf = { x, z, y: map.terrain(x, z) };
    this.places = map.petryk.places;
    this.untilCall = this.nextCall();
    for (const { id } of players) this.tally.set(this.actorOf(id)!, { held: 0, visits: 0 });
  }

  info(player: number): PetrykInfo {
    const scores = this.final ?? this.scores();
    const best = Math.max(0, ...scores.map(({ points }) => points));
    return {
      mode: 'petryk',
      ...this.basics(player),
      timeLeft: seconds(this.timeLeft),
      scores,
      holder: this.holder?.player ?? null,
      leaf: this.leaf && { ...this.leaf },
      callLeft: seconds(this.callLeft),
      child: this.place,
      leaving: this.goodbyeLeft > 0,
      walk: this.walk && { ...this.walk },
      solid: this.solid,
      // Met nul punten heeft niemand gewonnen.
      winners: this.phase === 'over' && best > 0 ? scores.filter(({ points }) => points === best).map((score) => score.player) : [],
    };
  }

  override tick(): void {
    super.tick();
    if (this.phase === 'over') {
      this.standStill();
      // Hij maakt zijn tocht gewoon af.
      this.moveChild();
    }
    if (this.phase !== 'playing') return;
    this.safeLeft = Math.max(0, this.safeLeft - STEP);
    this.pickUp();
    this.call();
    this.moveChild();
    if (this.holder) this.tally.get(this.holder)!.held += STEP;
    this.timeLeft -= STEP;
    if (seconds(this.timeLeft) === 0) {
      this.timeLeft = this.callLeft = 0;
      this.final = this.scores();
      this.enter('over');
    }
    const news = [seconds(this.timeLeft), seconds(this.callLeft), ...this.scores().map(({ points }) => points)].join();
    if (news !== this.told) this.version++;
    this.told = news;
  }

  /** Pikken vlak bij de drager is afpakken. Andere dieren merken er niets van. */
  protected pecked(thief: Actor): void {
    const { holder } = this;
    if (!holder || holder === thief || this.safeLeft > 0) return;
    if (aim(thief.body.state, holder.body.state) === null) return;
    thief.body.attacks++;
    this.give(thief);
    thief.body.state = { ...thief.body.state, stamina: refill(thief.body.state.stamina, THIEF_REFILL) };
    this.safeLeft = SAFE_TIME;
  }

  /** Vertrekt de drager, dan valt het blaadje daar op de grond. */
  protected left(actor: Actor): void {
    if (actor !== this.holder) return;
    const { x, y, z } = actor.body.state;
    this.give(null);
    this.leaf = { x, z, y: groundHeight(x, z, y, this.map) };
  }

  private give(actor: Actor | null): void {
    if (this.holder) this.holder.body.state = carrying(this.holder.body.state, false);
    if (actor) actor.body.state = carrying(actor.body.state, true);
    this.holder = actor;
    this.leaf = null;
    this.version++;
  }

  /** Wie over een los blaadje loopt, pakt het op. */
  private pickUp(): void {
    const { leaf } = this;
    if (!leaf) return;
    let nearest: Actor | null = null;
    let best = LEAF_REACH;
    for (const actor of this.actors) {
      if (!this.isPlayer(actor)) continue;
      const { x, y, z } = actor.body.state;
      const distance = Math.hypot(x - leaf.x, z - leaf.z);
      if (distance < best && Math.abs(y - leaf.y) < PIGEON_HEIGHT) [nearest, best] = [actor, distance];
    }
    if (nearest) this.give(nearest);
  }

  private call(): void {
    this.callLeft = Math.max(0, this.callLeft - STEP);
    this.untilCall -= STEP;
    // Zonder drager heeft roepen geen zin. Dan wacht het kindje tot iemand het blaadje heeft. En eerst moet het er zijn.
    if (this.untilCall <= 0 && this.holder && !this.walk) {
      this.callLeft = CALL_TIME;
      this.untilCall = this.nextCall();
    }
    if (this.callLeft === 0 || !this.holder) return;
    const { x, z } = this.holder.body.state;
    const { child } = this.places[this.place]!.petryk;
    if (Math.hypot(x - child.x, z - child.z) > CHILD_REACH) return;
    this.tally.get(this.holder)!.visits++;
    this.callLeft = 0;
    this.goodbyeLeft = GOODBYE_TIME;
    this.version++;
  }

  /** Na een beloning loopt het kindje ergens anders heen. Onderweg is het niet solide: zo zet het nooit een dier klem. */
  private moveChild(): void {
    if (this.goodbyeLeft > 0) {
      this.goodbyeLeft = Math.max(0, this.goodbyeLeft - STEP);
      if (this.goodbyeLeft > 0) return;
      this.walk = { from: this.place, time: 0 };
      this.place = this.nextPlace();
      this.solid = false;
    } else if (this.walk) {
      this.walk.time += STEP;
      if (this.walk.time < walkTime(this.places, this.walk.from, this.place)) return;
      this.walk = null;
      this.untilCall = Math.max(this.untilCall, CATCH_BREATH);
    } else if (!this.solid && this.isClearOf(this.place, SOLID_ROOM)) this.solid = true;
    else return;
    const place = this.places[this.place]!;
    this.map = this.solid ? place : place.petryk.away;
    this.version++;
  }

  private gapTo(place: number, { x, z }: Spot): number {
    const { child } = this.places[place]!.petryk;
    return Math.hypot(child.x - x, child.z - z);
  }

  /** Of er op een plek geen dier staat en geen los blaadje ligt. Onder hem zou niemand bij het blaadje kunnen. */
  private isClearOf(place: number, room: number): boolean {
    return [...this.actors.map(({ body }) => body.state), ...(this.leaf ? [this.leaf] : [])].every((at) => this.gapTo(place, at) >= room);
  }

  /** Een andere plek dan nu, als het kan een eind verderop. En nooit boven op het losse blaadje. */
  private nextPlace(): number {
    const { leaf, place: now } = this;
    const others = [...this.places.keys()].filter((place) => place !== now && !(leaf && this.gapTo(place, leaf) < MOVE_ROOM));
    const far = others.filter((place) => this.gapTo(place, this.places[now]!.petryk.child) >= MOVE_FAR);
    const choice = far.length > 0 ? far : others;
    return choice[Math.floor(this.random() * choice.length)]!;
  }

  private nextCall(): number {
    return CALL_EVERY.min + this.random() * (CALL_EVERY.max - CALL_EVERY.min);
  }

  private scores(): PetrykScore[] {
    return [...this.tally].filter(([actor]) => this.isPlayer(actor)).map(([{ player, body }, { held, visits }]) => ({
      player: player!, body: body.id, visits,
      points: Math.floor(held * POINTS_PER_SECOND + 1e-6) + visits * CHILD_POINTS,
    }));
  }
}
