import * as THREE from 'three';
import type { HenSound } from '../../audio/henSounds';
import { CAGE, layout } from '../../maps/layout';
import { CHOICES, type GameChoice } from '../../sim/modes';
import { WALK_SPEED } from '../../sim/pigeon';
import { gapTo } from '../../sim/walker';
import { SLIP_TIME, WET_TIME } from '../../sim/wet';
import { clamp } from '../animals/flesh';
import { quality } from '../quality';
import type { CoopEars } from './coop';
import type { GameHen } from './hen';
import { Flakes } from './tournamentGear';
import type { CageDoor, HenGuest, HenWorld } from './world';

interface Point { x: number; y: number; z: number }

/** Waar een kip in haar kooi naar kijkt, hoe bol ze staat, en of ze stokstijf stil moet zijn. */
export interface Heed {
  at: Point;
  puff: number;
  still: boolean;
}

/**
 * Hoe het er in de rij aan toe gaat. `rustig`: wie langskomt laat elke kip één keer gillen. `kabaal`: allemaal door elkaar.
 * `stil`: ineens niets meer. `tok`: één kip zegt nog iets. `rust`: ze zijn er even klaar mee, en kijken alleen.
 */
export type Mood = 'rustig' | 'kabaal' | 'stil' | 'tok' | 'rust';

// --- Wat telt als ratelen ---

/** Zo ver van de tralies mag het midden van je dier hooguit zijn. Je lijf is er dan nog dertig centimeter vandaan: een vleugel ver. */
export const REACH = 0.48;
/** Vanaf deze snelheid ren je. Lopen is 1,7, en wie rennend schuin tegen de tralies schuurt haalt net iets meer dan dat. */
export const RUNS = WALK_SPEED + 0.25;
/** Langzamer dan dit raakt er niets. */
const STROLLS = 0.6;
/** Waar je vleugel iets raakt, van links naar rechts in een kooi: eerst de paal, en dan om de veertien centimeter een spijl. */
const POST = -0.35;
const RODS = [-0.21, -0.07, 0.07, 0.21] as const;
/** Verder dan dit in één beeld is niet gelopen: dan staat iemand ineens ergens anders. */
const LEAP = 1.6;
/** Loopt een ander met horten en stoten, dan tikken de spijlen toch in dit tempo na elkaar, in meters per seconde. */
const FASTEST = 3.5;

// --- Hoe het oploopt ---

/** Elke kooi die iemand voorbijrent telt voor één, en zoveel zakt er per seconde weer af. Eén keer langs de rij is dus negen. */
const COOLS = 0.7;
/** Vanaf hier steekt een kip ook haar buren aan, en hier barst het los. Dat is halverwege de tweede keer, of met z'n tweeën al eerder. */
const CATCHING = 8.5;
export const BURST = 12;
/** Zo lang duurt het kabaal minstens en hoogstens. Het stopt zoveel seconden nadat de laatste is uitgeraasd. */
const NOISE = { least: 2.6, most: 4.5, after: 0.9 } as const;
/** En dan: zo lang stil, de tok met nog wat stilte erachteraan, en zo lang rust. */
export const SILENCE = 1.5;
const AFTER_TOK = 1.3;
export const REST = 10;
/** Zo snel na haar vorige gil kan dezelfde kip nog een keer. */
const AGAIN = 0.55;
/** Zo lang blijft ze je nakijken, en zo snel gaan haar veren weer liggen. */
const WATCHES = 2.2;
/** Zo snel trekt een golf door de rij die bij één kooi begint, in meters per seconde. */
const WAVE = 5.5;

/** Dit hoor je ook in de stilte: het volgt op een speler, of het hoort bij het spel. */
const HEARD = new Set<HenSound>(['slot', 'deur-open', 'deur-dicht', 'kakel', 'schrik', 'tel']);

interface Runner { x: number; z: number; reach: number }
interface Watch { guest: number | null; at: Point; left: number; puff: number }
interface Due { id: GameChoice; left: number; strength: number; guest: number | null }

/** Een plek gezien vanuit een kooi: naar rechts en naar voren. */
function seenFrom(id: GameChoice, { x, z }: { x: number; z: number }): { right: number; front: number } {
  const { x: cx, z: cz, turn } = layout.cages[id];
  const [dx, dz] = [x - cx, z - cz];
  return { right: dx * Math.cos(turn) - dz * Math.sin(turn), front: dx * Math.sin(turn) + dz * Math.cos(turn) };
}

/**
 * Ren langs de kooien, en elke kip gilt op het moment dat je haar voorbijgaat. Dit kijkt alleen naar waar iedereen loopt, en dat
 * weet elke computer al. Er gaat dus niets extra over het netwerk, en toch maakt iedereen hetzelfde mee.
 */
export class Uproar {
  mood: Mood = 'rustig';
  /** Zoveel kooien kwamen er de laatste tijd voorbij. */
  heat = 0;
  /** Wat er uit een kooi stuift: stro, en een enkel veertje. */
  readonly straw = new Flakes({ count: quality().tier === 'laag' ? 16 : 48, colors: ['#d9bd77', '#c8a75a', '#e5d29a', '#f4efe4'], size: [0.007, 0.05], falls: 0.75, sways: 0.12, lasts: 2.6 }, Math.random);
  /** Seconden in deze stemming, en sinds er voor het laatst iemand langsrende. */
  private clock = 0;
  private quiet = Infinity;
  private readonly runners = new Map<number, Runner>();
  private readonly watches = new Map<GameChoice, Watch>();
  private readonly cried = new Map<GameChoice, number>();
  private due: Due[] = [];
  /** De laatste kooi waar iemand langskwam, en wie dat was: daar kijkt straks iedereen naar. */
  private last: { id: GameChoice; guest: number | null; at: Point } | null = null;
  private speaker: GameChoice | null = null;
  private times = 0;
  private time = 0;
  private readonly from = new THREE.Vector3();

  /** Hoe ver dit dier naar de tralies reikt, van -1 (links) tot 1 (rechts). */
  reachOf(guest: number): number {
    const reach = this.runners.get(guest)?.reach ?? 0;
    return Math.abs(reach) < 0.01 ? 0 : reach;
  }

  /** Is het nu die ene stilte? */
  get isSilent(): boolean {
    return this.mood === 'stil' || this.mood === 'tok';
  }

  /** Zwijgt dit geluid nu? In de stilte mag er ook niemand zachtjes voer pikken. Een halve schrik is er een om niets, en geen pik. */
  hushes(sound: HenSound, strength = 1): boolean {
    return this.isSilent && (!HEARD.has(sound) || (sound === 'schrik' && strength < 1));
  }

  /** Alles weer gewoon, bijvoorbeeld omdat er een ronde begint. */
  clear(hens: ReadonlyMap<GameChoice, GameHen>): void {
    if (this.runners.size > 0) this.runners.clear();
    if (this.mood === 'rustig' && this.heat === 0 && this.watches.size === 0 && !this.straw.mesh.visible) return;
    this.calmDown('rustig');
    this.watches.clear();
    this.straw.clear();
    for (const hen of hens.values()) hen.heeds = null;
  }

  /** Laat een golf door de rij gaan vanaf deze kooi, alsof er iets tegenaan knalde. `strength` is van 0 tot 1. */
  wave(from: GameChoice, strength = 1): void {
    const { x, z } = layout.cages[from];
    this.last = { id: from, guest: null, at: { x, y: 0.3, z } };
    this.quiet = 0;
    if (this.mood !== 'rustig') return;
    for (const id of CHOICES) this.due.push({ id, left: gapTo(layout.cages[id], { x, z }) / WAVE, strength, guest: null });
    this.heat += CHOICES.length * 0.8 * strength;
  }

  update(w: HenWorld, hens: ReadonlyMap<GameChoice, GameHen>, doors: Readonly<Record<GameChoice, CageDoor>>, ears: CoopEars): void {
    const { dt } = w;
    this.time += dt;
    this.clock += dt;
    this.quiet += dt;
    this.heat = Math.max(0, this.heat - COOLS * dt);
    // Bij het aftellen luistert iedereen naar de kip bij Start. De spijlen tikken dan nog wel.
    if (w.count !== null && this.mood !== 'rust') {
      if (this.mood === 'kabaal') ears.play('stilte', { x: 0, y: 0, z: 0 });
      this.calmDown('rust');
    }
    for (const guest of w.guests) this.follow(w, guest, doors, ears);
    for (const id of this.runners.keys()) if (!w.guests.some((guest) => guest.id === id)) this.runners.delete(id);
    this.advance(w, hens, ears);
    for (const one of this.due) one.left -= dt;
    const now = this.due.filter(({ left }) => left <= 0);
    if (now.length > 0) this.due = this.due.filter(({ left }) => left > 0);
    for (const one of now) this.cry(w, one, hens, ears);
    this.show(w, hens);
    this.straw.update(w);
  }

  // --- Wie er langs de tralies gaat ---

  private follow(w: HenWorld, guest: HenGuest, doors: Readonly<Record<GameChoice, CageDoor>>, ears: CoopEars): void {
    const { id, x, z, yaw } = guest;
    const before = this.runners.get(id);
    const runner: Runner = before ? { ...before, x, z } : { x, z, reach: 0 };
    this.runners.set(id, runner);
    const far = before ? Math.hypot(x - before.x, z - before.z) : 0;
    // Wie net door de tuinslang geraakt is, glijdt weg. Dat gaat hard, maar het is geen rennen.
    const slides = (guest.wet ?? 0) > WET_TIME - SLIP_TIME;
    const speed = slides ? 0 : Math.abs(guest.speed ?? 0);
    let wanted = 0;
    if (before && far > 0 && far < LEAP && speed > STROLLS) {
      const runs = speed > RUNS;
      // Alles wat er sinds het vorige beeld voorbijkwam, op volgorde. Bij een haperende verbinding is dat soms een hele kooi.
      const hits: { share: number; run(later: number): void }[] = [];
      for (const cage of CHOICES) {
        const [from, to] = [seenFrom(cage, before), seenFrom(cage, { x, z })];
        const [along, across] = [to.right - from.right, to.front - from.front];
        const spot = layout.cages[cage];
        // Recht op een kooi af lopen is niet erlangs, en wie op het dak zit of overvliegt raakt niets.
        if (Math.abs(along) <= Math.abs(across) || guest.y - w.map.terrain(spot.x, spot.z) > CAGE.height) continue;
        const gapAt = (share: number) => Math.abs(from.front + across * share) - CAGE.depth / 2;
        const passes = (right: number, run: (gap: number, later: number) => void) => {
          const share = (right - from.right) / along;
          if (share <= 0 || share > 1) return;
          const gap = gapAt(share);
          if (gap > 0 && gap < REACH) hits.push({ share, run: (later) => run(gap, later) });
        };
        if (runs && Math.abs(to.right) < CAGE.width / 2 + 0.05 && gapAt(1) > 0 && gapAt(1) < REACH) {
          // Welke kant de tralies op zijn, gezien vanuit het dier.
          const inward = -Math.sign(to.front);
          wanted = Math.sign((Math.sin(spot.turn) * Math.cos(yaw) - Math.cos(spot.turn) * Math.sin(yaw)) * inward) || 1;
        }
        const side = Math.sign(to.front || 1);
        const tick = (sound: HenSound, right: number, strength: number, later: number) =>
          ears.play(sound, { x: spot.x + Math.cos(spot.turn) * right + (Math.sin(spot.turn) * side * CAGE.depth) / 2, y: 0.3, z: spot.z - Math.sin(spot.turn) * right + (Math.cos(spot.turn) * side * CAGE.depth) / 2 }, strength, later);
        // Wie loopt, tikt hooguit even zacht tegen de paal.
        passes(POST, (gap, later) => tick('paal', POST, (runs ? 1 : 0.25) * (1 - gap), later));
        if (!runs) continue;
        for (const right of RODS) passes(right, (gap, later) => tick('spijl', right, 1 - gap, later));
        passes(0, () => {
          if (!w.calm) doors[cage].rattle?.(1);
          this.pass(cage, guest);
        });
      }
      const span = Math.max(w.dt, far / FASTEST);
      for (const { share, run } of hits.sort((a, b) => a.share - b.share)) run(share * span);
    }
    runner.reach += (wanted - runner.reach) * (1 - Math.exp(-w.dt * 16));
  }

  /** Er rent iemand precies langs het midden van deze kooi. */
  private pass(id: GameChoice, guest: HenGuest): void {
    const at = { x: guest.x, y: guest.y + 0.3, z: guest.z };
    this.last = { id, guest: guest.id, at };
    this.quiet = 0;
    if (this.mood === 'rust') this.watch(id, guest.id, at, 1.1, 0);
    if (this.mood !== 'rustig') return;
    this.heat++;
    this.due.push({ id, left: 0, strength: 1, guest: guest.id });
    if (this.heat <= CATCHING) return;
    for (const other of CHOICES) {
      const gap = gapTo(layout.cages[other], layout.cages[id]);
      if (other !== id && gap < CAGE.width * 1.5) this.due.push({ id: other, left: 0.09 + 0.08 * Math.random(), strength: 0.75, guest: guest.id });
    }
  }

  // --- De stemming in de rij ---

  private become(mood: Mood): void {
    [this.mood, this.clock] = [mood, 0];
  }

  private calmDown(mood: Mood): void {
    this.become(mood);
    this.heat = 0;
    this.due = [];
    this.speaker = null;
  }

  private advance(w: HenWorld, hens: ReadonlyMap<GameChoice, GameHen>, ears: CoopEars): void {
    const { mood, clock } = this;
    if (mood === 'rustig' && this.heat >= BURST) {
      this.become('kabaal');
      // Iedereen tegelijk, en daarna roept elke kip in haar eigen tempo door, zie `cry`.
      this.due = CHOICES.map((id) => ({ id, left: 0.22 * Math.random(), strength: 1, guest: this.last?.guest ?? null }));
    } else if (mood === 'kabaal' && (clock > NOISE.most || (clock > NOISE.least && this.quiet > NOISE.after))) {
      this.calmDown('stil');
      ears.play('stilte', { x: 0, y: 0, z: 0 });
    } else if (mood === 'stil' && clock > SILENCE) {
      this.speaker = this.pick(hens);
      this.become('tok');
      const hen = this.speaker && hens.get(this.speaker);
      if (!hen) return;
      hen.rig.kick('nod', 5);
      hen.rig.kick('push', 0.5);
      ears.play('natok', this.beakOf(hen), 1);
    } else if (mood === 'tok' && clock > AFTER_TOK) this.calmDown('rust');
    else if (mood === 'rust' && clock > REST && w.count === null) this.calmDown('rustig');
  }

  /** Wie er na de stilte nog iets zegt. Hangt af van waar het eindigde, zodat het bij iedereen dezelfde kip is die het mee zag beginnen. */
  private pick(hens: ReadonlyMap<GameChoice, GameHen>): GameChoice | null {
    const home = CHOICES.filter((id) => hens.get(id)?.where === 'kooi');
    const at = Math.max(0, CHOICES.indexOf(this.last?.id ?? CHOICES[0]!));
    return home.length > 0 ? home[(at * 2 + 3 + 5 * this.times++) % home.length]! : null;
  }

  // --- De kippen ---

  private beakOf({ walker: { x, z }, rig }: GameHen): Point {
    return { x, y: rig.floor + 0.35, z };
  }

  private cry(w: HenWorld, { id, strength, guest }: Due, hens: ReadonlyMap<GameChoice, GameHen>, ears: CoopEars): void {
    const hen = hens.get(id);
    const wild = this.mood === 'kabaal';
    if (wild) this.due.push({ id, left: AGAIN * (0.75 + 0.75 * Math.random()), strength: 0.7 + 0.3 * Math.random(), guest });
    if (!hen || (this.mood !== 'rustig' && !wild)) return;
    if (hen.where !== 'kooi') {
      // Haar kooi is leeg. Pas als iedereen gilt, roept ze vanaf Start mee, en bij een toernooi ook als ze rondrent.
      if (!wild || (hen.where !== 'start' && !hen.isExtra)) return;
      hen.rig.kick('nod', 4);
      return ears.play(`gil-${id}`, this.beakOf(hen), strength * 0.8);
    }
    if (this.time - (this.cried.get(id) ?? -Infinity) < AGAIN * 0.7) return;
    this.cried.set(id, this.time);
    hen.rattled(w, strength);
    ears.play(`gil-${id}`, this.beakOf(hen), strength);
    this.watch(id, guest, this.last?.at ?? this.beakOf(hen), WATCHES, 1);
    if (w.calm) return;
    // Er stuift wat stro tussen de tralies door.
    const { x, z, turn } = layout.cages[id];
    const front = CAGE.depth / 2 - 0.05;
    this.from.set(x + Math.sin(turn) * front, w.map.terrain(x, z) + CAGE.tray + 0.08, z + Math.cos(turn) * front);
    this.straw.toss(w.simple ? 1 : 3, this.from, [Math.sin(turn) * 0.7, 1.1, Math.cos(turn) * 0.7], 0.4);
  }

  private watch(id: GameChoice, guest: number | null, at: Point, left: number, puff: number): void {
    this.watches.set(id, { guest, at, left, puff });
  }

  /** Vertelt elke kip waar ze naar moet kijken. */
  private show(w: HenWorld, hens: ReadonlyMap<GameChoice, GameHen>): void {
    const spotOf = (guest: number | null, at: Point): Point => {
      const found = w.guests.find(({ id }) => id === guest);
      return found ? { x: found.x, y: found.y + 0.3, z: found.z } : at;
    };
    const speaker = this.speaker && hens.get(this.speaker);
    for (const [id, hen] of hens) {
      const watch = this.watches.get(id);
      if (this.isSilent) {
        // Eerst staart iedereen naar de dader, en dan naar wie er zo nodig nog iets moest zeggen.
        const culprit = spotOf(this.last?.guest ?? null, this.last?.at ?? this.beakOf(hen));
        const at = speaker && speaker !== hen && this.clock > 0.25 ? this.beakOf(speaker) : culprit;
        hen.heeds = { at, puff: this.mood === 'stil' ? clamp(1 - this.clock / 1.2) : 0, still: true };
        this.watches.delete(id);
      } else if (watch && watch.left > 0) {
        watch.left -= w.dt;
        hen.heeds = { at: spotOf(watch.guest, watch.at), puff: watch.puff * clamp(watch.left / WATCHES), still: false };
      } else {
        hen.heeds = null;
        this.watches.delete(id);
      }
    }
  }
}
