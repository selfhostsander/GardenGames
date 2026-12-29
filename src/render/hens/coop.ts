import * as THREE from 'three';
import type { HenSound } from '../../audio/henSounds';
import type { GameMap } from '../../maps/types';
import { CHOICES, type GameChoice, type RoundInfo } from '../../sim/modes';
import { groundHeight } from '../../sim/pigeon';
import { allHens } from '../animals/chicken';
import { quality } from '../quality';
import { BoxerHen } from './ffa';
import type { GameHen } from './hen';
import { HideHen } from './hide';
import { ImpostorHen } from './impostor';
import { LightHen } from './light';
import { gapTo } from './mover';
import { ParkourHen } from './parkour';
import { PetrykHen } from './petryk';
import { RaceHen } from './race';
import { TagHen } from './tag';
import { TournamentHen } from './tournament';
import type { CageDoor, HenGuest, HenWorld } from './world';

/** Welke kip er bij welk spel hoort. */
export const HENS: Record<GameChoice, new (door: CageDoor) => GameHen> = {
  impostor: ImpostorHen, petryk: PetrykHen, hide: HideHen, ffa: BoxerHen, tag: TagHen, light: LightHen, race: RaceHen, parkour: ParkourHen, tournament: TournamentHen,
};

/** Wat de kippen van het spel moeten weten. */
export interface CoopState {
  choice: GameChoice;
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
  sees(x: number, y: number, z: number): boolean;
}

export interface CoopEars {
  play(sound: HenSound, at: { x: number; y: number; z: number }, strength?: number): void;
  motor(speed: number | null, at: { x: number; y: number; z: number }): void;
}

/** Zo dichtbij moet je staan om de losse kip te raken, en zo ver mag je ernaast kijken. */
const PECK_REACH = 0.6;
const PECK_AIM = 0.9;
/** Kippen in een kooi verder weg dan dit bewegen om het andere beeld, op een telefoon om de drie. */
const FAR = 3.2;

/**
 * Stuurt de negen kippen aan. Iedereen rekent dit voor zijn eigen beeld uit: over het netwerk gaat alleen welk spel er
 * gekozen is, en dat was er al.
 */
export class Coop {
  readonly root = new THREE.Group();
  readonly hens = new Map<GameChoice, GameHen>();
  private readonly waited = new Map<GameChoice, number>();
  private readonly pecks = new Map<number, number>();
  private time = 0;
  private frames = 0;
  private wasRound = false;

  constructor(private readonly doors: Readonly<Record<GameChoice, CageDoor>>, private readonly make: Record<GameChoice, new (door: CageDoor) => GameHen> = HENS) {
    this.root.name = 'kippen';
  }

  /** De kippen die nu te zien zijn, voor hun schaduw, hun botten en het gras. */
  get visible(): GameHen[] {
    return [...this.hens.values()].filter(({ rig }) => rig.stand.visible);
  }

  update(state: CoopState, view: CoopView, ears: CoopEars): void {
    const { map, dt } = view;
    this.time += dt;
    this.frames++;
    const simple = quality().tier === 'laag';
    const hasGarden = map.id === 'garden' || map.hide !== undefined;
    const loose = [...this.hens.values()].filter(({ where }) => where !== 'kooi');
    const { guests, ready, count } = state;
    const { calm, camera } = view;
    const world = (step: number, self: GameHen | null): HenWorld => ({
      dt: step, time: this.time, simple, calm, map, camera, guests, ready, count,
      others: loose.filter((hen) => hen !== self).map(({ walker }) => walker),
      floor: (x, z) => groundHeight(x, z, map.terrain(x, z) + 0.12, map),
      sees: (x, y, z) => view.sees(x, y, z),
      play: (sound, at, strength) => ears.play(sound, at, strength),
      motor: (speed, at) => ears.motor(speed, at),
    });

    this.hatch(state.choice, world(0, null));
    const inRound = state.round !== null;
    for (const [id, hen] of this.hens) {
      const chosen = id === state.choice;
      // Na een ronde staat de gekozen kip meteen weer bij Start.
      if (this.wasRound && !inRound) hen.settle(world(0, null), chosen);
      hen.rig.stand.visible = hen.props.visible = hasGarden && !(inRound && chosen);
      if (!hen.rig.stand.visible) continue;
      const waited = (this.waited.get(id) ?? 0) + dt;
      const isFar = hen.where === 'kooi' && !chosen && gapTo(hen.walker, view.camera) > FAR;
      if (isFar && (this.frames + CHOICES.indexOf(id)) % (simple ? 3 : 2) !== 0) {
        this.waited.set(id, waited);
        continue;
      }
      this.waited.set(id, 0);
      hen.update(world(waited, hen), chosen && !inRound);
    }
    this.wasRound = inRound;
    this.scare(state.guests, world(0, null));
  }

  /** Maakt per beeld één kip, zodra hun veren berekend zijn. Zo hapert er niets. */
  private hatch(choice: GameChoice, world: HenWorld): void {
    for (const id of CHOICES) this.doors[id].wants ||= id === choice && !this.hens.has(id);
    if (this.hens.size === CHOICES.length || !allHens.every(({ isMade }) => isMade)) return;
    // Wie bij Start hoort, is er het eerst.
    const next = [choice, ...CHOICES].find((id) => !this.hens.has(id))!;
    const hen = new this.make[next](this.doors[next]);
    this.hens.set(next, hen);
    hen.settle(world, next === choice && !this.wasRound);
    this.root.add(hen.rig.stand, hen.props);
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
