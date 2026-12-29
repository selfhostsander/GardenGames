import * as THREE from 'three';
import type { HenSound } from '../../audio/henSounds';
import type { GameMap, RoundMap } from '../../maps/types';
import { CHOICES, type GameChoice, type GameMode, type RoundInfo } from '../../sim/modes';
import { groundHeight } from '../../sim/pigeon';
import { allHens } from '../animals/chicken';
import { quality } from '../quality';
import { BoxerHen } from './ffa';
import type { GameHen } from './hen';
import { HideHen } from './hide';
import { ImpostorHen } from './impostor';
import { LightHen } from './light';
import { gapTo } from '../../sim/walker';
import { ParkourHen } from './parkour';
import { Party } from './party';
import { PetrykHen } from './petryk';
import { RaceHen } from './race';
import { RunAhead } from './runAhead';
import { TagHen } from './tag';
import { TournamentHen } from './tournament';
import { Uproar } from './uproar';
import type { CageDoor, HenGuest, HenWorld } from './world';

/** Welke kip er bij welk spel hoort. */
export const HENS: Record<GameChoice, new (door: CageDoor) => GameHen> = {
  impostor: ImpostorHen, petryk: PetrykHen, hide: HideHen, ffa: BoxerHen, tag: TagHen, light: LightHen, race: RaceHen, parkour: ParkourHen, tournament: TournamentHen,
};

/** Wat de kippen van het spel moeten weten. */
export interface CoopState {
  choice: GameChoice;
  /** De spellen van het toernooi, als dat gekozen is. Zonder volgorde, zie `Party`. */
  games: readonly GameMode[];
  /** Zoveel spelers zijn er klaar, en zoveel seconden is het nog tot de start. */
  ready: number;
  count: number | null;
  /** De ronde die bezig is, of null in de lobby. */
  round: RoundInfo | null;
  guests: readonly HenGuest[];
}

/** Hoe het beeld er nu bij staat. */
export interface CoopView {
  map: GameMap;
  dt: number;
  calm: boolean;
  camera: { x: number; y: number; z: number };
  /** Of je deze plek ziet, met zoveel meter eromheen. */
  sees(x: number, y: number, z: number, around?: number): boolean;
}

export interface CoopEars {
  play(sound: HenSound, at: { x: number; y: number; z: number }, strength?: number, later?: number): void;
  motor(speed: number | null, at: { x: number; y: number; z: number }): void;
}

/** Zo dichtbij moet je staan om de losse kip te raken, en zo ver mag je ernaast kijken. */
const PECK_REACH = 0.6;
const PECK_AIM = 0.9;
/** Kippen in een kooi verder weg dan dit bewegen om het andere beeld, op een telefoon om de drie. */
const FAR = 3.2;
/** En een kooi die je niet ziet, om de zoveel beelden. Stilstaan mag niet: je hoort ze nog, en je ziet hun schaduw. */
const UNSEEN = [6, 10] as const;
/** In grotere stappen dan dit rekent ze niet, anders loopt ze na een hapering door een kooi. */
const LONGEST_STEP = 0.05;
/** Zoveel seconden na het binnenkomen staat een andere keuze nog meteen goed: die hoort bij de tuin waar je net landt. */
const LANDING = 1;
/** Zo hard is wie rondrent bij een toernooi, naast de kip bij Start. Zo blijft te horen wat er gekozen is. */
const SOFTER = 0.55;
const NONE: readonly GameMode[] = [];

/** Alle tuinen waar de kooien staan: de lobby, en dezelfde tuin met het hele huis erbij. */
export const hasCages = ({ id }: GameMap): boolean => id === 'garden' || id === 'house';

/**
 * Stuurt de negen kippen aan. Iedereen rekent dit voor zijn eigen beeld uit: over het netwerk gaat alleen welk spel er
 * gekozen is, en dat was er al.
 */
export class Coop {
  readonly root = new THREE.Group();
  readonly hens = new Map<GameChoice, GameHen>();
  /** Het kabaal als iemand langs de tralies rent. Een voetbal kan het ook: `uproar.wave('tag')`. */
  readonly uproar = new Uproar();
  /** Wie er los mag, en wat ze samen doen als er een toernooi gekozen is. */
  private readonly party = new Party();
  private readonly ahead = new RunAhead();
  /** Kippen waarvan de browser de shaders vertaald heeft. Eerder tekenen zou het beeld even stilzetten. */
  private readonly drawable = new Set<GameHen>();
  /** Van elke kip wat er een schaduw geeft, zolang die uit staat. */
  private readonly unlit = new Map<GameHen, THREE.Object3D[]>();
  private readonly waited = new Map<GameChoice, number>();
  private readonly pecks = new Map<number, number>();
  private time = 0;
  private frames = 0;
  /** Seconden sinds je in deze tuin kwam, en wat er toen gekozen was: null als er een ronde bezig is. */
  private landed = 0;
  private out: GameChoice | null = null;
  private games = NONE;
  private isNew = true;

  /** `prepare` maakt een nieuwe kip klaar om te tekenen. */
  constructor(
    private readonly doors: Readonly<Record<GameChoice, CageDoor>>,
    private readonly make: Record<GameChoice, new (door: CageDoor) => GameHen> = HENS,
    private readonly prepare?: (hen: THREE.Object3D) => Promise<unknown>,
  ) {
    this.root.name = 'kippen';
    this.root.add(this.uproar.straw.mesh);
  }

  /** De kippen die nu te zien zijn, voor hun schaduw, hun botten en het gras. */
  get visible(): GameHen[] {
    return this.root.visible ? [...this.hens.values()].filter(({ rig }) => rig.stand.visible) : [];
  }

  /** Zijn alle kippen er al, en klaar om te tekenen? */
  get isComplete(): boolean {
    return this.drawable.size === CHOICES.length;
  }

  /** Een andere tuin, of dezelfde tuin bij iemand anders: bij het volgende beeld staat iedereen meteen waar hij hoort. */
  arrive(): void {
    this.isNew = true;
    this.root.visible = false;
  }

  update(state: CoopState, view: CoopView, ears: CoopEars): void {
    const { map, dt } = view;
    const { choice, round } = state;
    this.time += dt;
    this.frames++;
    this.landed += dt;
    const world = this.worldOf(state, view, ears);
    const atHome = hasCages(map);
    // Tijdens een ronde zit iedereen in zijn kooi, ook de gekozen kip. Buiten de lobbytuin zie je alleen haar, en alleen aan het begin.
    const out = round ? null : choice;
    const games = out === 'tournament' ? state.games : NONE;
    const isOther = out !== this.out || games.length !== this.games.length || games.some((id) => !this.games.includes(id));
    const { party } = this;
    if (this.isNew) this.landed = 0;
    if (this.isNew || (out === null) !== (this.out === null) || (isOther && this.landed < LANDING)) {
      party.reset(this.hens, out, games, world.count);
      if (atHome) for (const [id, hen] of this.hens) hen.settle(world, party.out.has(id));
    } else if (atHome) party.update({ ...world, dt }, this.hens, out, games);
    this.isNew = false;
    this.out = out;
    this.games = games;
    this.hatch(choice, world);

    let shows = false;
    for (const [id, hen] of this.hens) {
      const isAhead: boolean = !atHome && round !== null && id === choice && this.ahead.inRound(round, { ...world, dt, guests: [] }, hen);
      hen.rig.stand.visible = (atHome || isAhead) && this.drawable.has(hen);
      // Een snor op het gras of een plankje voor de kooi hoort alleen in de lobbytuin.
      hen.props.visible = atHome && this.drawable.has(hen);
      shows ||= isAhead;
    }
    this.root.visible = atHome || shows;
    for (const hen of this.hens.values()) this.shade(hen, world.simple && hen.where === 'kooi');
    if (!atHome || round) this.uproar.clear(this.hens);
    else this.uproar.update({ ...world, dt }, this.hens, this.doors, ears);
    if (!atHome) return;
    const loose = [...this.hens.values()].filter(({ where }) => where !== 'kooi');
    const extras = loose.filter(({ isExtra }) => isExtra).map((hen) => ({ hen, guest: party.asGuest(world, hen) }));
    const { guests, play } = world;
    const softly: HenWorld['play'] = (sound, at, strength = 1) => play(sound, at, strength * SOFTER);
    for (const [id, hen] of this.hens) {
      // In haar kooi hoeft ze na een hapering niets in te halen.
      const waited = Math.min((this.waited.get(id) ?? 0) + dt, hen.where === 'kooi' ? 2 * LONGEST_STEP : Infinity);
      const isOut = party.out.has(id);
      if (hen.where === 'kooi' && !isOut && (this.frames + CHOICES.indexOf(id)) % this.pauseOf(hen, view, world.simple) !== 0) {
        this.waited.set(id, waited);
        continue;
      }
      this.waited.set(id, 0);
      const steps = Math.ceil(waited / LONGEST_STEP);
      world.dt = waited / Math.max(1, steps);
      world.guests = hen.isExtra ? [...guests, ...extras.filter((other) => other.hen !== hen).map(({ guest }) => guest)] : guests;
      world.play = hen.isExtra ? softly : play;
      if (loose.length > 0) world.others = loose.filter((other) => other !== hen).map(({ walker }) => walker);
      for (let i = 0; i < steps; i++) {
        for (const other of loose) if (other !== hen) hen.meet(world, other);
        hen.update(world, isOut);
      }
    }
    Object.assign(world, { dt, guests, play });
    if (!round) this.ahead.inLobby(world, [...party.out].flatMap((id) => this.hens.get(id) ?? []));
    this.scare(state.guests, world);
  }

  /** Onder het dak van haar kooi zie je haar eigen schaduw bijna niet. Op een telefoon scheelt dat een derde van wat de kippen kosten. */
  private shade(hen: GameHen, isUnlit: boolean): void {
    const parts = this.unlit.get(hen);
    if (isUnlit === (parts !== undefined)) return;
    if (parts) {
      for (const part of parts) part.castShadow = true;
      this.unlit.delete(hen);
      return;
    }
    const lit: THREE.Object3D[] = [];
    hen.rig.stand.traverse((part) => {
      if (part.castShadow) lit.push(part);
    });
    for (const part of lit) part.castShadow = false;
    this.unlit.set(hen, lit);
  }

  /** Om de hoeveel beelden een kip in haar kooi beweegt. */
  private pauseOf({ walker: { x, z } }: GameHen, { sees, camera }: CoopView, simple: boolean): number {
    if (!sees(x, 0.4, z, 0.5)) return UNSEEN[Number(simple)]!;
    return gapTo({ x, z }, camera) > FAR ? (simple ? 3 : 2) : 1;
  }

  private worldOf({ guests, ready, count }: CoopState, { map, calm, camera, sees }: CoopView, ears: CoopEars): HenWorld {
    // Op een vlonder begint de ronde hoger dan de grond.
    const deck = 'start' in map ? (map as RoundMap).start.y ?? 0 : 0;
    return {
      dt: 0, time: this.time, simple: quality().tier === 'laag', calm, map, camera, guests, ready, count, others: [],
      floor: (x, z) => groundHeight(x, z, map.terrain(x, z) + deck + 0.12, map),
      sees: (x, y, z) => sees(x, y, z),
      play: (sound, at, strength) => {
        // Het kindje roept in de stilte onhoorbaar door, zodat hij daarna niet opnieuw begint.
        if (!this.uproar.hushes(sound, strength)) ears.play(sound, at, strength);
        else if (sound === 'roep') ears.play(sound, at, 0);
      },
      motor: (speed, at) => ears.motor(this.uproar.isSilent ? null : speed, at),
    };
  }

  /** Maakt per beeld één kip, zodra hun veren berekend zijn. Zo hapert er niets. */
  private hatch(choice: GameChoice, world: HenWorld): void {
    if (this.hens.size === CHOICES.length) return;
    const { party: { out } } = this;
    // Is ze er nog niet, dan staat haar deurtje wel alvast goed.
    for (const id of CHOICES) {
      const door = this.doors[id];
      if (this.hens.has(id) || door.wants === out.has(id)) continue;
      door.wants = out.has(id);
      door.snap?.();
    }
    if (!allHens.every(({ isMade }) => isMade)) return;
    // Wie bij Start hoort, is er het eerst.
    const next = [choice, ...out, ...CHOICES].find((id) => !this.hens.has(id))!;
    const hen = new this.make[next](this.doors[next]);
    this.hens.set(next, hen);
    this.party.seat(hen);
    hen.settle(world, out.has(next));
    const both = new THREE.Group().add(hen.rig.stand, hen.props);
    this.root.add(both);
    if (this.prepare) void this.prepare(both).then(() => this.drawable.add(hen));
    else this.drawable.add(hen);
  }

  /** Er gebeurde iets leuks: elke kip die los is, juicht even. */
  cheer(): void {
    for (const hen of this.visible) if (hen.where !== 'kooi') hen.rejoice();
  }

  /** Wie naar een losse kip pikt, laat haar schrikken. */
  private scare(guests: readonly HenGuest[], world: HenWorld): void {
    for (const guest of guests) {
      const before = this.pecks.get(guest.id);
      this.pecks.set(guest.id, guest.pecks);
      if (before === undefined || guest.pecks <= before) continue;
      for (const hen of this.visible) {
        if (hen.where === 'kooi') continue;
        const { x, z } = hen.walker;
        const off = Math.atan2(guest.x - x, guest.z - z) - guest.yaw;
        if (gapTo(guest, hen.walker) < PECK_REACH && Math.cos(off) > Math.cos(PECK_AIM)) hen.startle(world, guest);
      }
    }
    for (const id of this.pecks.keys()) if (!guests.some((guest) => guest.id === id)) this.pecks.delete(id);
  }
}
