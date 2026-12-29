import type { GameMap } from '../maps/types';
import type { FreeForAllInfo } from './freeForAll';
import type { HideInfo } from './hide';
import type { ImpostorInfo } from './impostor';
import type { LightInfo } from './light';
import type { ParkourInfo } from './parkour';
import type { PetrykInfo } from './petryk';
import type { PigeonInput } from './pigeon';
import type { RaceInfo } from './race';
import type { Body } from './round';
import type { TagInfo } from './tag';

/** Alle gamemodes die de host kan kiezen. */
export const MODES = [
  { mode: 'impostor', name: 'Impostor Finder' },
  { mode: 'petryk', name: 'Petryk' },
  { mode: 'hide', name: 'Hide & seek' },
  { mode: 'ffa', name: 'Free for All' },
  { mode: 'tag', name: 'Tikkertje' },
  { mode: 'light', name: 'Red light, green light' },
  { mode: 'race', name: 'RC-race' },
  { mode: 'parkour', name: 'Parkour' },
] as const;

export type GameMode = (typeof MODES)[number]['mode'];

export const DEFAULT_MODE: GameMode = 'impostor';

export const isGameMode = (value: unknown): value is GameMode => MODES.some(({ mode }) => mode === value);

export const modeName = (mode: GameMode): string => MODES.find((entry) => entry.mode === mode)!.name;

/** Wat de host bij de rij kooien kan kiezen: één spel, of een toernooi. */
export type GameChoice = GameMode | 'tournament';

/** De kooien van links naar rechts, gezien vanaf het kleed. */
export const CHOICES: readonly GameChoice[] = [...MODES.map(({ mode }) => mode), 'tournament'];

/** Wat er nu gekozen is. */
export const choiceOf = ({ mode, tournament }: { mode: GameMode; tournament: readonly GameMode[] | null }): GameChoice => (tournament ? 'tournament' : mode);

export const choiceName = (choice: GameChoice): string => (choice === 'tournament' ? 'Toernooi' : modeName(choice));

/** Met minder spelers begint deze gamemode niet. Tikkertje heeft geen AI-dieren, dus alleen oefenen kan daar niet. */
export const minPlayers = (mode: GameMode): number => (mode === 'tag' ? 2 : 1);

/** Wat één speler over de ronde mag weten. */
export type RoundInfo = ImpostorInfo | PetrykInfo | HideInfo | FreeForAllInfo | TagInfo | LightInfo | RaceInfo | ParkourInfo;

/** Wat de host van de regels van elke gamemode nodig heeft. */
export interface RoundGame {
  readonly map: GameMap;
  readonly bodies: Body[];
  /** Wordt hoger als de spelers iets nieuws moeten horen. */
  readonly version: number;
  bodyOf(player: number): Body | null;
  /** Alleen als niet iedereen alles mag zien: de dieren waarvan deze speler de plek mag weten. */
  visibleTo?(player: number): Body[];
  info(player: number): RoundInfo;
  control(player: number, input: PigeonInput): void;
  leave(player: number): void;
  tick(): void;
}
