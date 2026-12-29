import { callsWithin } from '../audio/petrykCall';
import type { GameMap, PetrykMap } from '../maps/types';
import type { PetrykInfo } from '../sim/petryk';
import { childAt, walkTime } from '../sim/petrykWalk';
import { clamp } from './animals/flesh';
import { Baby } from './baby';
import { ELBOW, SHOULDER, WRIST } from './childClothes';

/** Wat de ronde over hem vertelt. */
export type ChildNews = Pick<PetrykInfo, 'child' | 'walk' | 'leaving' | 'callLeft'>;
const NOTHING: ChildNews = { child: 0, walk: null, leaving: false, callLeft: 0 };

/** Loopt zijn klok zoveel seconden uit de pas met die van de host, dan staat hij meteen goed. Een kleiner verschil haalt hij ongemerkt in. */
const OUT_OF_STEP = 0.3;
/** Hoe ver zijn bovenarm omhoog gaat bij het zwaaien, in radialen vanaf recht naar beneden. */
const WAVE = 2.45;
const [UPPER, FORE] = [Math.hypot(...ELBOW), Math.hypot(WRIST[0] - ELBOW[0], WRIST[1] - ELBOW[1], WRIST[2] - ELBOW[2])];

/** Het kindje in een ronde Petryk: het staat, roept om het slablaadje, zwaait gedag en loopt naar zijn volgende plek. */
export class PetrykChild {
  private readonly baby = new Baby(false);
  readonly root = this.baby.root;
  private places: readonly PetrykMap[] = [];
  private news = NOTHING;
  /** Hoelang hij al loopt, en hoelang volgens de host. */
  private walked = 0;
  private heard = 0;
  /** Hoelang hij al roept, en wanneer de opname daarin begint. Null is stil. */
  private called: { since: number; starts: number[] } | null = null;
  private time = 0;
  private excited = 0;
  private waving = 0;

  constructor() {
    this.baby.dress();
  }

  /** Zet hem in een tuin, of haalt hem weg als er geen Petryk gespeeld wordt. */
  enter({ petryk }: GameMap): void {
    this.root.visible = petryk !== undefined;
    if (!petryk || petryk.places === this.places) return;
    this.places = petryk.places;
    // De eerste route verdeelt de tuin in vakjes. Dat gebeurt nu, achter het laadscherm, want tijdens het spelen zou het haperen.
    walkTime(this.places, 0, 1);
  }

  /** Nieuws uit de ronde. Null is op zijn eerste plek, zonder te roepen. */
  tell(told: ChildNews | null): void {
    const news = told ?? NOTHING;
    const { child, walk } = this.news;
    // Is de host al klaar met lopen, dan zet hij zijn laatste stapjes nog.
    const goesOn = walk !== null && child === news.child && (news.walk ? walk.from === news.walk.from : true);
    this.news = { ...news, walk: news.walk ?? (goesOn ? walk : null) };
    if (news.walk) {
      this.heard = news.walk.time;
      if (!goesOn || Math.abs(this.heard - this.walked) > OUT_OF_STEP) this.walked = this.heard;
    }
    if (news.callLeft === 0) this.called = null;
    else this.called ??= { since: 0, starts: callsWithin(news.callLeft) };
  }

  update(dt: number): void {
    const { baby, places, news, called } = this;
    this.time += dt;
    if (news.walk) {
      this.heard += dt;
      this.walked += dt + (this.heard - this.walked - dt) * Math.min(1, dt * 3);
      if (this.walked >= walkTime(places, news.walk.from, news.child)) news.walk = null;
    }
    if (called) called.since += dt;
    const quick = Math.min(1, dt * 8);
    this.waving += (Number(called !== null || news.leaving) - this.waving) * quick;
    this.excited += (Number(called !== null) - this.excited) * quick;

    const { x, z, yaw } = childAt(places, news.child, news.walk && { from: news.walk.from, time: this.walked });
    Object.assign(baby, { x, z, yaw, floor: places[0]!.terrain(x, z), air: Math.abs(Math.sin(this.time * 7)) * 0.045 * this.excited });
    this.stand();
    baby.show(dt);
  }

  /** Vult zijn houding in. */
  private stand(): void {
    const { baby, time, excited, waving, called } = this;
    const pose = baby.rest();
    // Onderweg gaan zijn armen omhoog, voor het evenwicht.
    const moves = clamp(baby.speed / 0.25);
    const wobble = Math.sin(time * 5.3) * 0.02;
    baby.hand(0, 0.275, 0.8 + wobble, -0.05, moves);
    baby.hand(1, 0.275, 0.8 - wobble, -0.05, moves);
    pose.tip = 0.03 * moves;
    pose.look = Math.sin(time * 0.7) * 0.25 * (1 - excited) * (1 - moves);
    pose.cock = -Math.sin(time * 1.3) * 0.05 - Math.sin(time * 7) * 0.06 * excited;
    const upper = WAVE + Math.sin(time * 11) * 0.06;
    const fore = upper + 0.3 + Math.sin(time * 11 + 0.4) * 0.38;
    baby.hand(1, SHOULDER.x + Math.sin(upper) * UPPER + Math.sin(fore) * FORE, SHOULDER.y - Math.cos(upper) * UPPER - Math.cos(fore) * FORE, -0.03, waving);
    baby.palm = waving;
    if (!called) return;
    const start = called.starts.findLast((at) => at <= called.since);
    if (start !== undefined) baby.shout(called.since - start);
  }
}
