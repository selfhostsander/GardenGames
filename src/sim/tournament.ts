import { MODES, isGameMode, type GameMode, type RoundInfo } from './modes';
import { climberPlace } from './parkour';
import { STEP } from './pigeon';
import { shuffled } from './round';

/** Zoveel spellen heeft een kort en een lang toernooi. Ook als er meer gamemodes bij komen. */
export const SHORT = 3;
export const LONG = 5;
/** Met minder spelers valt er niets te winnen. */
export const TOURNAMENT_PLAYERS = 2;

/** Punten voor de 1e, 2e en 3e plaats. Wie lager staat, krijgt er nog altijd een. */
export const PLACE_POINTS = [5, 3, 2] as const;
export const OTHER_POINTS = 1;
/** Vond de zoeker niet iedereen, dan krijgt hij een punt per gevonden speler, tot dit maximum. */
export const SEEKER_LIMIT = 3;
/** Zo lang duurt Impostor Finder hooguit. Buiten een toernooi is er geen limiet. */
export const IMPOSTOR_LIMIT = 5 * 60;

/** Zoveel seconden zie je de uitslag van het spel zelf. */
export const RESULT_TIME = 7;
export const STANDINGS_TIME = 12;
/** Daarna gaat iedereen vanzelf terug naar de tuin. */
export const PODIUM_TIME = 30;

// --- Kiezen ---

export const ALL_GAMES: readonly GameMode[] = MODES.map(({ mode }) => mode);

/** Of de host zelf spellen moet kiezen. Zijn er precies genoeg, dan doen ze allemaal mee. */
export const mustChoose = (size: number, all: readonly GameMode[] = ALL_GAMES): boolean => all.length > size;

/** De spellen van een toernooi, in de vaste volgorde van het menu. Null zolang er niet precies genoeg gekozen zijn. */
export function pickGames(size: number, chosen: readonly GameMode[], all: readonly GameMode[] = ALL_GAMES): GameMode[] | null {
  const games = mustChoose(size, all) ? all.filter((mode) => chosen.includes(mode)) : [...all];
  return games.length === size ? games : null;
}

/** Of dit een geldige keuze is: 3 of 5 verschillende spellen. */
export const isSelection = (value: unknown): value is GameMode[] =>
  Array.isArray(value) && (value.length === SHORT || value.length === LONG) && value.every(isGameMode) && new Set(value).size === value.length;

// --- Punten van één spel ---

/** Wie er samen op dezelfde plaats staan, met de beste bovenaan. */
type Places = readonly (readonly number[])[];

/** Punten per speler. Na een gedeelde plaats schuiven de volgende plaatsen op. */
export function pointsFor(places: Places): Map<number, number> {
  const points = new Map<number, number>();
  for (const group of places) {
    const worth = PLACE_POINTS[points.size] ?? OTHER_POINTS;
    for (const player of group) points.set(player, worth);
  }
  return points;
}

/** Zet spelers op volgorde. Wie evenveel heeft, deelt een plaats. */
function byScore(players: readonly number[], scoreOf: (player: number) => number): number[][] {
  const groups = new Map<number, number[]>();
  for (const player of players) groups.set(scoreOf(player), [...(groups.get(scoreOf(player)) ?? []), player]);
  return [...groups].sort(([a], [b]) => b - a).map(([, group]) => group);
}

/** Wie er nog is, deelt de 1e plaats. Daarna komt wie er als laatste uit ging. */
const bySurvival = (players: readonly number[], out: readonly number[]) => byScore(players, (player) => (out.includes(player) ? out.indexOf(player) : out.length));

/**
 * Wat elke speler met dit spel verdient. `players` deden mee en zijn er nog. Een winnaar hoeft er niet te zijn: ook als
 * de AI-dieren winnen of het spel eerder stopt, worden de spelers onderling gerangschikt.
 */
export function gamePoints(round: RoundInfo, players: readonly number[]): Map<number, number> {
  switch (round.mode) {
    case 'tag': {
      const seconds = new Map(round.scores.map((score) => [score.player, score.seconds]));
      return pointsFor(byScore(players, (player) => -(seconds.get(player) ?? Infinity)));
    }
    case 'petryk': {
      const points = new Map(round.scores.map((score) => [score.player, score.points]));
      return pointsFor(byScore(players, (player) => points.get(player) ?? 0));
    }
    case 'ffa': {
      // De vechters staan al op volgorde. Alleen wie er nog is, kan precies gelijk staan.
      const scoreOf = (player: number) => {
        const at = round.fighters.findIndex((fighter) => fighter.player === player);
        const fighter = round.fighters[at];
        if (!fighter) return -Infinity;
        return -(fighter.hearts === 0 ? at : round.fighters.findIndex(({ hearts, hits }) => hearts === fighter.hearts && hits === fighter.hits));
      };
      return pointsFor(byScore(players, scoreOf));
    }
    case 'light': {
      // Eerst de volgorde over de finish, daarna wie het verst kwam.
      const scoreOf = (player: number) => {
        const at = round.runners.findIndex((runner) => runner.player === player);
        const runner = round.runners[at];
        return !runner ? -Infinity : runner.state === 'safe' ? round.runners.length - at : -runner.left;
      };
      return pointsFor(byScore(players, scoreOf));
    }
    case 'race':
      // De lijst staat al op volgorde: eerst wie binnen is, daarna wie het verst kwam.
      return pointsFor(byScore(players, (player) => {
        const at = round.racers.findIndex((racer) => racer.player === player);
        return at < 0 ? -Infinity : -at;
      }));
    case 'parkour':
      // Eerst wie binnen is, daarna wie de meeste controlepunten heeft. Zonder controlepunt sta je gelijk.
      return pointsFor(byScore(players, (player) => {
        const climber = round.climbers.find((other) => other.player === player);
        return climber ? -climberPlace(round.climbers, climber) : -Infinity;
      }));
    case 'impostor':
      return pointsFor(bySurvival(players, round.out));
    case 'hide': {
      const { seeker, found, result } = round;
      const points = pointsFor(bySurvival(players.filter((player) => player !== seeker), found));
      if (players.includes(seeker)) points.set(seeker, result === 'found' ? PLACE_POINTS[0] : Math.min(SEEKER_LIMIT, found.length));
      return points;
    }
  }
}

// --- De stand ---

export interface TournamentScore {
  player: number;
  points: number;
  /** Punten van het laatste spel. */
  gained: number;
  /** Hoeveel spellen deze speler won. Dat beslist bij gelijke punten. */
  wins: number;
  /** Plaats in de stand. Wie helemaal gelijk staat, deelt een plaats. */
  place: number;
  /** Zoveel plaatsen gestegen sinds het vorige spel. Onder nul is gedaald. */
  moved: number;
}

/** 'result': je ziet de uitslag van het spel zelf. 'podium': alle spellen zijn gespeeld. */
export type TournamentPhase = 'playing' | 'result' | 'standings' | 'podium';

/** Wat iedereen over het toernooi weet. De volgorde van de spellen staat hier nooit in. */
export interface TournamentInfo {
  phase: TournamentPhase;
  /** Hoeveel spellen het er zijn, en bij het hoeveelste je nu bent. Het eerste is 1. */
  size: number;
  game: number;
  /** Hele seconden tot het vanzelf verdergaat. Nul tijdens een spel. */
  left: number;
  /** Alleen bij de tussenstand: het eerstvolgende spel. */
  next: GameMode | null;
  /** Met de beste bovenaan. */
  scores: TournamentScore[];
}

type Entry = Pick<TournamentScore, 'player' | 'points' | 'gained' | 'wins' | 'moved'>;

const beats = (a: Entry, b: Entry) => b.points - a.points || b.wins - a.wins;

/** Zet de stand op volgorde en geeft iedereen zijn plaats. */
function ranked(entries: readonly Entry[]): TournamentScore[] {
  const sorted = [...entries].sort((a, b) => beats(a, b) || a.player - b.player);
  return sorted.map((entry) => ({ ...entry, place: sorted.findIndex((other) => beats(other, entry) === 0) + 1 }));
}

/** Houdt de volgorde, de punten en de pauzes bij. Alleen de host gebruikt dit. */
export class Tournament {
  phase: TournamentPhase = 'playing';
  /** Wordt hoger als de spelers iets nieuws moeten horen. */
  version = 0;

  private readonly order: readonly GameMode[];
  private readonly entries = new Map<number, Entry>();
  private index = 0;
  private timeLeft = 0;

  constructor(games: readonly GameMode[], players: readonly number[], random: () => number = Math.random) {
    this.order = shuffled(games, random);
    for (const player of players) this.join(player);
  }

  /** Het spel dat nu bezig is, of net klaar is. */
  get mode(): GameMode {
    return this.order[this.index]!;
  }

  /** Een toernooi heeft tegenstanders nodig. Op het erepodium maakt het niet meer uit wie er weggaat. */
  get isAbandoned(): boolean {
    return this.phase !== 'podium' && this.entries.size < TOURNAMENT_PLAYERS;
  }

  /** Wie later binnenkomt, staat er met 0 punten bij, tenzij er geen spel meer komt. */
  join(player: number): void {
    if (this.index > 0 && this.isLast) return;
    this.entries.set(player, { player, points: 0, gained: 0, wins: 0, moved: 0 });
    this.version++;
  }

  leave(player: number): void {
    // De einduitslag staat vast.
    if (this.phase !== 'podium' && this.entries.delete(player)) this.version++;
  }

  /** Een spel is klaar: tel de punten op. */
  finish(gained: ReadonlyMap<number, number>): void {
    const placeOf = (player: number) => ranked([...this.entries.values()]).find((score) => score.player === player)!.place;
    const before = new Map([...this.entries.keys()].map((player) => [player, placeOf(player)]));
    for (const entry of this.entries.values()) {
      entry.gained = gained.get(entry.player) ?? 0;
      entry.points += entry.gained;
      if (entry.gained === PLACE_POINTS[0]) entry.wins++;
    }
    // Vóór het eerste spel stond iedereen gelijk, dus dan is er nog niemand gestegen of gedaald.
    for (const entry of this.entries.values()) entry.moved = this.index === 0 ? 0 : before.get(entry.player)! - placeOf(entry.player);
    this.enter('result', RESULT_TIME);
  }

  /** Telt de pauzes af. Zegt wanneer het volgende spel begint, of dat het toernooi klaar is. */
  tick(): 'next' | 'done' | null {
    if (this.phase === 'playing') return null;
    const before = this.seconds;
    this.timeLeft -= STEP;
    if (this.seconds !== before) this.version++;
    if (this.seconds > 0) return null;
    if (this.phase === 'podium') return 'done';
    if (this.phase === 'result') {
      if (this.isLast) this.enter('podium', PODIUM_TIME);
      else this.enter('standings', STANDINGS_TIME);
      return null;
    }
    this.index++;
    this.enter('playing', 0);
    return 'next';
  }

  info(): TournamentInfo {
    return {
      phase: this.phase, size: this.order.length, game: this.index + 1, left: this.seconds,
      next: this.phase === 'standings' ? this.order[this.index + 1]! : null, scores: ranked([...this.entries.values()]),
    };
  }

  private get isLast(): boolean {
    return this.index === this.order.length - 1;
  }

  private get seconds(): number {
    return Math.max(0, Math.ceil(this.timeLeft - 1e-6));
  }

  private enter(phase: TournamentPhase, time: number): void {
    this.phase = phase;
    this.timeLeft = time;
    this.version++;
  }
}
