import type { Course } from './course';
import type { GameMode } from '../sim/modes';
import type { Terrain } from './terrain';
import type { RaceTrack } from './track';

/** Een obstakel waar duiven en de camera tegenaan botsen. Maten in meters. */
export type Collider = {
  x: number;
  z: number;
  /** Hoogte van de bovenkant, gemeten vanaf nul en dus met de heuvel erbij. Daar kun je op staan. */
  height: number;
  /** Hoogte van de onderkant, voor iets waar je onderdoor kunt. Zonder is dat de grond. */
  base?: number;
  /** Zacht doek dat meegeeft: daar stap je makkelijker op dan op iets hards. */
  cloth?: true;
} & ({ kind: 'box'; halfW: number; halfD: number; /** Gedraaid om zijn as, in radialen. */ turn?: number } | { kind: 'circle'; r: number });

/** Doek waar je op kunt veren. `turn` is de richting van de lange kant, en `low` de hoogte van het laagste punt. */
export interface Trampoline {
  x: number;
  z: number;
  turn?: number;
  low: number;
  cloth: readonly Collider[];
}

/** Elke gamemode en het toernooi hebben een eigen kooi met dezelfde naam. De rest zijn voerbakken en het bord. */
export type InteractableId = 'sign' | GameMode | 'tournament' | 'animal' | 'settings' | 'start' | 'tap';

/** Iets waar je naartoe loopt om het te gebruiken. */
export interface Interactable {
  id: InteractableId;
  x: number;
  z: number;
  /** Hoe dichtbij je moet staan. */
  reach: number;
}

/**
 * Alles wat de spelregels van een map moeten weten. Het 3D-beeld staat hier los
 * van, zodat een nieuwe map erbij kan zonder de regels aan te passen.
 *
 * Assen: x loopt naar rechts, z loopt naar de kijker toe.
 */
export interface GameMap {
  id: string;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Hoogte van het gras. Nergens lager dan nul, anders komt er een kier onder de muren. */
  terrain: Terrain;
  colliders: readonly Collider[];
  /** Hoe dik de nevel is: 1 is gewoon, 0 is geen. */
  haze?: number;
  /** Hoe dik de mist hier kan worden, als deel van gewoon. Alleen waar je iets ver weg goed moet zien. */
  mist?: number;
  interactables: readonly Interactable[];
  /** Spelers komen in een kring rond dit punt binnen. */
  spawn: { x: number; z: number; radius: number; yaw: number };
  /** Alleen in de lobbytuin. In een ronde is de hangmat gewoon een hangmat. */
  trampoline?: Trampoline;
  /** De parkourbaan die er nu in staat. Zijn botsvormen zitten al bij `colliders`. */
  course?: Course;
  /** Dezelfde tuin zonder die baan. Daar staat ook het podium, want dan is er plek. */
  bare?: GameMap;
  /** Waar na een toernooi het erepodium staat. Elke tuin waar je een ronde speelt heeft er een, zie src/maps/rounds.ts. */
  podium?: PodiumSpot;
  /** Alleen als er Petryk gespeeld wordt: waar het slablaadje begint en waar het kindje nu staat. */
  petryk?: {
    leaf: { x: number; z: number };
    child: { x: number; z: number; yaw: number };
    /** Deze tuin met het kindje op elke plek waar het kan staan. De eerste is waar het begint. */
    places: readonly PetrykMap[];
    /** Dezelfde plek zonder zijn botsvorm: zo lang hij erheen loopt, en tot er niemand meer in de weg staat. */
    away: PetrykMap;
  };
  /** Alleen als er Hide & seek gespeeld wordt. */
  hide?: {
    /** Wie binnen dit vlak staat, is in het huis. */
    inside: { minX: number; maxX: number; minZ: number; maxZ: number };
    spots: readonly HidingSpot[];
  };
}

/**
 * Een vlakke, vrije plek in de open lucht. `yaw` is waar het podium naartoe kijkt, net als bij een dier. Aan die kant staat
 * de camera, tot 5,5 meter ver. Eromheen past publiek. De tests controleren dat allemaal.
 */
export interface PodiumSpot {
  x: number;
  z: number;
  yaw: number;
}

/** Een plek waar een dier zich helemaal kan verstoppen. */
export interface HidingSpot {
  name: string;
  room: string;
  x: number;
  z: number;
  /** Hoogte van de poten, bijvoorbeeld boven op een kast. */
  y: number;
}

/** Een map waarop een ronde gespeeld kan worden. Iedereen begint in een dichte schuur. */
export interface RoundMap extends GameMap {
  podium: PodiumSpot;
  start: {
    /** Eén plek in de schuur voor elk dier. */
    slots: readonly { x: number; z: number }[];
    /** Hoogte van die plekken, als ze niet op de grond zijn maar bijvoorbeeld op een vlonder. */
    y?: number;
    yaw: number;
    /** Punten waar iedereen langs loopt om buiten te komen. */
    exit: readonly { x: number; z: number }[];
    /** Dezelfde map, maar met de schuurdeur open. */
    open: GameMap;
  };
}

/** Een baan met een finish. `home` is dezelfde tuin voor wie al binnen is: die kan de baan niet meer op. */
export interface LightMap extends RoundMap {
  race: { finish: number; home: GameMap };
}

/** Een tuin met een parkourbaan. `home` is dezelfde tuin voor wie al binnen is: die kan niet meer van de finish af vallen. */
export interface ParkourMap extends RoundMap {
  course: Course;
  bare: GameMap;
  home: GameMap;
}

/** Een tuin met een racebaan voor RC-autootjes. */
export interface RaceMap extends RoundMap {
  track: RaceTrack;
}

export type HideMap = GameMap & Required<Pick<GameMap, 'hide' | 'podium'>>;
export type PetrykMap = RoundMap & Required<Pick<GameMap, 'petryk'>>;
