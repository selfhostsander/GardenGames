import { DEFAULT_ANIMAL, type AnimalKind } from './animals';
import { DEFAULT_MODE, minPlayers, type GameMode } from './modes';
import { TOURNAMENT_PLAYERS, isSelection } from './tournament';
import { Washing, type WashState } from './washing';

export const MAX_PLAYERS = 8;
export const COUNTDOWN_SECONDS = 5;
export const MAX_NAME_LENGTH = 16;
export const DEFAULT_NAME = 'Player';

export type Phase = 'garden' | 'countdown' | 'started';

export interface LobbyPlayer {
  id: number;
  name: string;
  ready: boolean;
  /** Hoe deze speler eruitziet, in de tuin en in de ronde. */
  animal: AnimalKind;
  /** Kwam binnen tijdens een ronde, en doet pas de volgende ronde mee. */
  watching: boolean;
}

export interface LobbyState extends WashState {
  hostId: number;
  phase: Phase;
  /** De gamemode die de host gekozen heeft. */
  mode: GameMode;
  /** De spellen van het toernooi dat de host gekozen heeft, of null zonder toernooi. In vaste volgorde: de geloote volgorde blijft geheim. */
  tournament: GameMode[] | null;
  /** Hele seconden die nog te gaan zijn tijdens het aftellen. */
  countdown: number;
  players: LobbyPlayer[];
}

/** Maakt een naam veilig en kort. Lege namen worden "Player". */
export function cleanName(name: string): string {
  const visible = name.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/gu, ' ').trim();
  return Array.from(visible).slice(0, MAX_NAME_LENGTH).join('').trim() || DEFAULT_NAME;
}

/** Of deze speler nog naar de voerbak Start moet, omdat een ander al klaar is. */
export const shouldRush = ({ phase, players }: LobbyState, selfId: number): boolean =>
  phase === 'garden' && players.some(({ ready }) => ready) && players.some(({ id, ready }) => id === selfId && !ready);

/** Wie er in deze ronde meedoet, dus niet wie alleen meekijkt. */
export const participants = ({ players }: LobbyState): LobbyPlayer[] => players.filter(({ watching }) => !watching);

/** Of er nog iemand bij moet voordat de gekozen gamemode of het toernooi kan beginnen. */
export const needsPlayers = ({ mode, tournament, players }: LobbyState): boolean => players.length < (tournament ? TOURNAMENT_PLAYERS : minPlayers(mode));

/** De regels van de lobby: wie is er, wie is klaar en wanneer begint het. Alleen de host gebruikt dit. */
export class Lobby {
  private readonly players: LobbyPlayer[] = [];
  private phase: Phase = 'garden';
  private mode: GameMode = DEFAULT_MODE;
  private tournament: GameMode[] | null = null;
  private timeLeft = 0;
  /** Het weer hoort bij de tuin, en blijft dus door elke ronde heen zo. */
  readonly washing = new Washing();

  constructor(private readonly hostId: number, hostName: string, hostAnimal: AnimalKind = DEFAULT_ANIMAL) {
    this.add(hostId, hostName, hostAnimal);
  }

  get isFull(): boolean {
    return this.players.length >= MAX_PLAYERS;
  }

  get hasStarted(): boolean {
    return this.phase === 'started';
  }

  add(id: number, name: string, animal: AnimalKind = DEFAULT_ANIMAL): void {
    this.players.push({ id, name: this.uniqueName(name, id), ready: false, animal, watching: this.hasStarted });
    this.check();
  }

  remove(id: number): void {
    const index = this.players.findIndex((p) => p.id === id);
    if (index >= 0) this.players.splice(index, 1);
    this.washing.drop(id);
    // Blijf je alleen over, dan begint er niet vanzelf een oefenronde.
    if (this.players.length === 1) this.players[0]!.ready = false;
    this.check();
  }

  rename(id: number, name: string): void {
    const player = this.players.find((p) => p.id === id);
    if (player) player.name = this.uniqueName(name, id);
  }

  setAnimal(id: number, animal: AnimalKind): void {
    if (this.phase === 'started') return;
    const player = this.players.find((p) => p.id === id);
    if (player) player.animal = animal;
  }

  /** Bij een andere gamemode moet iedereen opnieuw klaar zijn. Een toernooi gaat daarmee uit. */
  setMode(mode: GameMode): void {
    if (this.phase === 'started' || (mode === this.mode && !this.tournament)) return;
    this.mode = mode;
    this.tournament = null;
    this.reset();
  }

  /** Kies een toernooi met deze 3 of 5 spellen. Ook dan moet iedereen opnieuw klaar zijn. */
  setTournament(games: readonly GameMode[]): void {
    if (this.phase === 'started' || !isSelection(games) || games.join() === this.tournament?.join()) return;
    this.tournament = [...games];
    this.reset();
  }

  setReady(id: number, ready: boolean): void {
    if (this.phase === 'started' || (ready && needsPlayers(this.state()))) return;
    const player = this.players.find((p) => p.id === id);
    if (player) player.ready = ready;
    this.check();
  }

  /** Terug naar de tuin. Iedereen moet opnieuw klaar zijn. De gekozen gamemode blijft staan. */
  reset(): void {
    this.phase = 'garden';
    for (const player of this.players) player.ready = player.watching = false;
  }

  /** Het volgende spel van een toernooi begint. Wie meekeek, speelt nu mee. */
  letIn(): void {
    for (const player of this.players) player.watching = false;
  }

  /** Geeft true terug als er iets veranderd is dat de spelers moeten zien. */
  tick(seconds: number): boolean {
    if (this.phase !== 'countdown') return false;
    const before = Math.ceil(this.timeLeft);
    this.timeLeft -= seconds;
    if (this.timeLeft <= 1e-9) this.phase = 'started';
    return this.phase === 'started' || Math.ceil(this.timeLeft) !== before;
  }

  state(): LobbyState {
    return {
      hostId: this.hostId,
      phase: this.phase,
      mode: this.mode,
      tournament: this.tournament && [...this.tournament],
      countdown: this.phase === 'countdown' ? Math.ceil(this.timeLeft) : 0,
      players: this.players.map((p) => ({ ...p })),
      weather: this.washing.weather,
      wearer: this.washing.wearer,
    };
  }

  private check(): void {
    if (this.phase === 'started') return;
    const everyoneReady = this.players.every((p) => p.ready);
    if (everyoneReady && this.phase === 'garden') {
      this.phase = 'countdown';
      this.timeLeft = COUNTDOWN_SECONDS;
    } else if (!everyoneReady) {
      this.phase = 'garden';
    }
  }

  private uniqueName(wanted: string, id: number): string {
    const name = cleanName(wanted);
    const taken = (candidate: string) =>
      this.players.some((p) => p.id !== id && p.name.toLowerCase() === candidate.toLowerCase());
    if (!taken(name)) return name;
    for (let number = 2; ; number++) {
      const suffix = ` ${number}`;
      const candidate = Array.from(name).slice(0, MAX_NAME_LENGTH - suffix.length).join('').trim() + suffix;
      if (!taken(candidate)) return candidate;
    }
  }
}
