import * as THREE from 'three';
import { CAGE, beforeCage, layout } from '../../maps/layout';
import { CHOICES, isGameMode, type GameChoice, type GameMode } from '../../sim/modes';
import { gapTo, type Spot } from '../../sim/walker';
import { seededRandom } from '../textures';
import type { GameHen } from './hen';
import { TournamentHen } from './tournament';
import type { HenGuest, HenWorld } from './world';

type Stand = Spot & { yaw: number };
type Hens = ReadonlyMap<GameChoice, GameHen>;

/**
 * Hier doet elke kip bij een toernooi haar kunstjes. Zo ver uit elkaar dat ze elkaar niet in de weg staan, en vrij van Start, de
 * voerbakken en de slotjes. De racekip rijdt vanaf haar plek rondjes naar links.
 */
export const PLACES: Readonly<Record<GameMode, Stand>> = {
  impostor: { x: -2.1, z: -0.35, yaw: Math.PI },
  petryk: { x: -0.7, z: 0.8, yaw: Math.PI },
  hide: { x: -3.3, z: 1.6, yaw: Math.PI + 0.5 },
  ffa: { x: -1.8, z: -1.45, yaw: Math.PI + 0.2 },
  tag: { x: -1.1, z: 1.3, yaw: Math.PI },
  light: { x: -1.2, z: -0.3, yaw: Math.PI },
  race: { x: 0.75, z: -1.25, yaw: Math.PI },
  parkour: { x: -0.9, z: -2.45, yaw: Math.PI },
};

/** Het rondje over het gras, van boven gezien tegen de klok in: voor het kleed langs, tussen de doelen door en voor de kooien terug. */
export const LAP: readonly Spot[] = (() => {
  const dots = [[-2.6, -1.9], [-2.7, -0.9], [-3, 0.1], [-3, 1.1], [-2.35, 1.72], [-1.3, 1.78], [-0.35, 1.7], [0.15, 1.3], [0.05, 0.55], [0.05, -0.4], [0.1, -1.4], [-0.1, -2.2], [-0.8, -2.75], [-1.8, -2.7]] as const;
  return new THREE.CatmullRomCurve3(dots.map(([x, z]) => new THREE.Vector3(x, 0, z)), true).getSpacedPoints(16).slice(0, -1).map(({ x, z }) => ({ x, z }));
})();

/** Wie rondjes rent. De tikker en de racekip hebben genoeg aan zichzelf, en die van Petryk aan het kindje. */
const RUNNERS: readonly GameMode[] = ['impostor', 'hide', 'ffa', 'light', 'parkour'];
/** Zo hard rent ze zo'n rondje, en zo hard gaat wie haar op de hielen zit. Die vertrekt zoveel seconden later. */
const PACE = { runs: 1.95, chases: 2.25, lines: 2.5, later: 0.55 } as const;
/** Zoveel seconden doet ze tussendoor haar kunstjes. */
const RESTS = [4, 9] as const;

/** Zover staan ze bij het aftellen uit elkaar, links van de kip op het kistje. */
const LINE = { gap: 0.48, back: 0.05 } as const;
/** Die van Petryk staat achteraan, want naast haar staat het kindje. */
const byLast = (a: GameChoice, b: GameChoice): number => Number(a === 'petryk') - Number(b === 'petryk');
export const lineSpot = (i: number): Stand => ({ x: layout.henSpot.x - LINE.gap * (i + 1), z: layout.henSpot.z - LINE.back * (i + 1), yaw: Math.PI });

/**
 * De opstopping voor de kooien: zo lang dringen ze als iedereen er is, zo lang duurt het hoogstens, en om de zoveel seconden kan er
 * een door. Zo ver voor de kooien, en zover van de kooi die nu open moet.
 */
const CRUSH = { lasts: 1.1, most: 4, next: 0.16, away: CAGE.depth / 2 + 0.75, clear: 1.3 } as const;

/**
 * Een toernooi in de tuin. De gouden kip tikt de kooien van alle gekozen spellen open, en die kippen rennen dan rond tot het begint.
 *
 * Opentikken gaat altijd van links naar rechts. De volgorde van de spellen is geheim: hier komt alleen binnen wélke het zijn, en dat
 * staat in de vaste volgorde van het menu. Ook hier wordt hij nooit gebruikt.
 */
export class Party {
  /** Welke kippen er los mogen. */
  readonly out = new Set<GameChoice>();
  private isOn = false;
  private isLined = false;
  /** Hoelang elke renner nog met haar kunstjes bezig is, en wie er zo achter een ander aan gaat. */
  private readonly rests = new Map<GameChoice, number>();
  private readonly chasers = new Set<GameChoice>();
  /** Net los: die begint met een rondje. */
  private readonly fresh = new Set<GameChoice>();
  /** Wie er nog staat te dringen, en hoelang het nog duurt tot de volgende door kan. */
  private crowd: GameHen[] = [];
  private crowdFor = 0;
  private readonly random = seededRandom(4711);

  /** Zonder toneelstukje: wie er los hoort te zijn, en waar. Voor wie net binnenkomt. Zet daarna elke kip neer met `settle`. */
  reset(hens: Hens, choice: GameChoice | null, games: readonly GameMode[], count: number | null): void {
    this.out.clear();
    if (choice) for (const id of [choice, ...games]) this.out.add(id);
    [this.isOn, this.isLined] = [games.length > 0, count !== null];
    this.crowd = [];
    for (const all of [this.rests, this.chasers, this.fresh]) all.clear();
    for (const hen of hens.values()) this.seat(hen);
  }

  /** Vertelt een kip wat haar rol is en waar ze hoort. */
  seat(hen: GameHen): void {
    hen.isExtra = this.isOn && hen.id !== 'tournament' && this.out.has(hen.id);
    const at = CHOICES.filter((id) => id !== 'tournament' && this.out.has(id)).sort(byLast).indexOf(hen.id);
    hen.seat(hen.isExtra && isGameMode(hen.id) ? (this.isLined ? lineSpot(at) : PLACES[hen.id]) : layout.henSpot);
  }

  update(w: HenWorld, hens: Hens, choice: GameChoice | null, games: readonly GameMode[]): void {
    this.push(w);
    if (games.length === 0) return this.isOn ? this.breakUp(w, hens, choice) : this.only(choice);
    const wanted = CHOICES.filter((id) => isGameMode(id) && games.includes(id));
    if (!this.isOn) {
      this.isOn = true;
      this.isLined = false;
      // Wie er al bij Start stond en ook meedoet, maakt daar plaats en blijft los.
      for (const id of this.out) if (wanted.includes(id)) this.release(w, id, hens.get(id));
    }
    this.out.add('tournament');
    for (const id of this.out) if (id !== 'tournament' && !wanted.includes(id)) this.dismiss(w, id, hens.get(id));
    // Bij het aftellen blijft een kooi die nog dicht is dicht, en gaat de rest in de rij staan.
    const isCounting = w.count !== null;
    if (isCounting) for (const id of wanted) if (this.out.has(id) && hens.get(id)?.where === 'kooi') this.dismiss(w, id, hens.get(id));
    for (const id of wanted) {
      const hen = hens.get(id);
      if (!this.out.has(id) && (!hen || hen.where !== 'kooi')) this.release(w, id, hen);
    }
    const gold = hens.get('tournament');
    if (gold instanceof TournamentHen) gold.makeRounds(isCounting ? [] : wanted.filter((id) => !this.out.has(id)), (id) => this.release(w, id, hens.get(id)));
    if (isCounting !== this.isLined) this.line(w, hens, isCounting);
    if (!isCounting && !w.calm) this.chase(w, hens);
  }

  /** Een gewoon spel: alleen die kip. */
  private only(choice: GameChoice | null): void {
    if (choice && this.out.size === 1 && this.out.has(choice)) return;
    this.out.clear();
    if (choice) this.out.add(choice);
  }

  private release(w: HenWorld, id: GameChoice, hen?: GameHen): void {
    this.out.add(id);
    this.fresh.add(id);
    if (!hen) return;
    this.seat(hen);
    hen.sendTo(w, hen.spot);
    if (this.isLined) this.line(w, new Map([[id, hen]]), true);
  }

  /** Haar spel doet niet meer mee. */
  private dismiss(w: HenWorld, id: GameChoice, hen?: GameHen): void {
    this.out.delete(id);
    if (!hen) return;
    hen.isExtra = false;
    if (hen.where === 'start' || hen.where === 'heen') hen.leave(w, 'sluipt');
  }

  /** Er is een gewoon spel gekozen: iedereen tegelijk naar huis, en dat past niet. */
  private breakUp(w: HenWorld, hens: Hens, choice: GameChoice | null): void {
    this.isOn = false;
    const home = [...this.out].filter((id) => id !== choice).map((id) => hens.get(id)!).filter((hen) => hen && (hen.where === 'start' || hen.where === 'heen'));
    this.only(choice);
    for (const hen of hens.values()) hen.isExtra = false;
    const chosen = choice && hens.get(choice);
    if (chosen) chosen.sendTo(w, layout.henSpot);
    const pushers = home.filter(({ id }) => id !== 'race');
    const at = this.crowdSpot(pushers, choice);
    this.crowd = w.calm || w.count !== null || pushers.length < 2 ? [] : pushers;
    this.crowdFor = CRUSH.most;
    for (const hen of home) {
      const i = this.crowd.indexOf(hen);
      hen.leave(w, w.calm ? 'gewoon' : 'holt', i < 0 ? null : at(i));
      hen.seat(layout.henSpot);
    }
  }

  /** De opstopping: pas als iedereen er staat te dringen, schiet de een na de ander erdoor. */
  private push(w: HenWorld): void {
    const { crowd } = this;
    if (crowd.length === 0) return;
    if (this.crowdFor > CRUSH.lasts && crowd.every((hen) => hen.isPushing)) this.crowdFor = CRUSH.lasts;
    this.crowdFor -= w.dt;
    while (crowd.length > 0 && (this.crowdFor <= 0 || w.count !== null)) {
      crowd.shift()!.letIn(w);
      this.crowdFor += CRUSH.next;
    }
  }

  /** Waar ze staan te dringen: dicht op elkaar, en niet voor de kooi die nu open moet. */
  private crowdSpot(hens: readonly GameHen[], choice: GameChoice | null): (i: number) => Spot {
    const middle = hens.reduce((sum, { id }) => sum + layout.cages[id].x, 0) / Math.max(1, hens.length);
    const taken = choice ? layout.cages[choice].x : Infinity;
    const spots = CHOICES.map((id) => layout.cages[id]).filter(({ x }) => Math.abs(x - taken) > CRUSH.clear);
    const { x, z } = beforeCage(spots.reduce((a, b) => (Math.abs(a.x - middle) < Math.abs(b.x - middle) ? a : b)), CRUSH.away);
    const sorted = [...hens].sort((a, b) => a.walker.x - b.walker.x);
    // Om en om in twee rijtjes.
    return (i) => {
      const k = sorted.indexOf(hens[i]!);
      return { x: x + (k - (hens.length - 1) / 2) * 0.29, z: z + (k % 2) * 0.3 };
    };
  }

  /** In de rij naast de gouden kip, of weer uit elkaar. Wie het dichtstbij is, staat naast haar. */
  private line(w: HenWorld, hens: Hens, isLined: boolean): void {
    this.isLined = isLined;
    this.chasers.clear();
    const extras = [...hens.values()].filter(({ isExtra }) => isExtra).sort((a, b) => byLast(a.id, b.id) || b.walker.x - a.walker.x);
    for (const [i, hen] of extras.entries()) hen.sendTo(w, isLined ? lineSpot(i) : PLACES[hen.id as GameMode], [], isLined ? PACE.lines : null);
  }

  // --- Achter elkaar aan ---

  /** Om de beurt rennen ze een rondje, en meestal gaat er een achteraan. */
  private chase(w: HenWorld, hens: Hens): void {
    for (const id of RUNNERS) {
      const hen = hens.get(id);
      if (!hen?.isExtra) continue;
      if (hen.where === 'heen' && this.fresh.has(id) && hen.isLoose) this.run(w, hen, PACE.runs);
      if (hen.where !== 'start') {
        this.rests.set(id, RESTS[0] + this.random() * (RESTS[1] - RESTS[0]));
        continue;
      }
      const left = (this.rests.get(id) ?? RESTS[0]) - w.dt;
      this.rests.set(id, left);
      if (left > 0) continue;
      const follows = this.chasers.has(id);
      this.run(w, hen, follows ? PACE.chases : PACE.runs);
      if (follows) continue;
      const free = RUNNERS.filter((other) => other !== id && hens.get(other)?.isExtra && hens.get(other)!.where === 'start');
      const next = free[Math.floor(this.random() * free.length)];
      if (!next) continue;
      this.chasers.add(next);
      this.rests.set(next, PACE.later);
    }
  }

  /** Eén keer rond, en dan terug naar haar eigen plek. */
  private run(w: HenWorld, hen: GameHen, pace: number): void {
    this.fresh.delete(hen.id);
    this.chasers.delete(hen.id);
    const from = LAP.reduce((best, spot, i) => (gapTo(spot, hen.walker) < gapTo(LAP[best]!, hen.walker) ? i : best), 0);
    hen.sendTo(w, hen.spot, LAP.map((_, i) => LAP[(from + i) % LAP.length]!), pace);
  }

  /** Zo zien de losse kippen elkaar: als bezoek. Een tik jaagt haar het gras over. */
  asGuest(w: HenWorld, hen: GameHen): HenGuest {
    const { x, z, yaw, speed } = hen.walker;
    return {
      id: -10 - CHOICES.indexOf(hen.id), x, z, y: hen.rig.floor, yaw, speed, pecks: 0, ready: false,
      poke: (from) => {
        hen.startle(w, from);
        if (this.rests.has(hen.id)) this.rests.set(hen.id, 0.8);
      },
    };
  }
}
