import { CHOICES, type GameChoice } from '../sim/modes';
import { house } from './house';

/** Buitenmaat van een kooi: breed, diep en hoog, en hoe hoog de bak met stro is waar de kip op staat. */
export const CAGE = { width: 0.68, depth: 0.8, height: 0.8, tray: 0.08 } as const;

/**
 * Het naambord dat achter op het dak van een kooi staat: buitenmaat, hoogte van de onderkant, en hoever achter het midden.
 * Zo hoog kijk je er vanaf het kleed ook langs het bordje van Start naartoe; de tests controleren dat.
 */
export const NAME_BOARD = { width: 0.74, height: 0.3, thick: 0.03, base: 0.95, back: 0.385 } as const;

/**
 * De kooien staan in een flauwe bocht voor de schuur, links van het bordje van Start. Achter de middelste blijft ruim een halve
 * meter vrij: je kunt erlangs, en het kindje van Petryk zit er achter de kooi van zijn kip.
 */
const ROW = { x: -1.2, z: -4.05, radius: 9, gap: 0.02 };

export interface CageSpot { x: number; z: number; turn: number }

function cageAt(i: number): CageSpot {
  const angle = ((i - (CHOICES.length - 1) / 2) * (CAGE.width + ROW.gap)) / (ROW.radius - CAGE.depth / 2);
  return { x: ROW.x + Math.sin(angle) * ROW.radius, z: ROW.z + ROW.radius * (1 - Math.cos(angle)), turn: -angle };
}

/** Een plek voor (positief) of achter het midden van een kooi. */
export const beforeCage = ({ x, z, turn }: CageSpot, away: number): { x: number; z: number } => ({ x: x + Math.sin(turn) * away, z: z + Math.cos(turn) * away });

/** Zover voor de kooi sta je bij het slotje, en zo dichtbij moet je zijn. Buren overlappen iets: de dichtstbijzijnde wint. */
export const LOCK = { away: CAGE.depth / 2 + 0.3, reach: 0.5 } as const;

/** Plekken van alle voorwerpen. Botsingen en 3D-beeld gebruiken dezelfde getallen. */
export const layout = {
  /** Alleen de tuin zelf, zonder het huis. */
  bounds: { minX: -6, maxX: 6, minZ: -5, maxZ: 5 },
  /** Hangt langs de schutting. `turn` draait de lange kant van links-rechts naar voor-achter. */
  hammock: { x: -5.1, z: -1.5, turn: Math.PI / 2, length: 3.2 },
  plants: [
    { x: -5.35, z: -4.35 },
    { x: 2.75, z: -4.3 },
  ],
  /** Naast de statafel, met de zitting naar het kleed. */
  chair: { x: 3, z: -2.7, turn: -0.48 },
  table: { x: 4.3, z: -2.4, radius: 0.46, top: 1.13 },
  /** Staat op de tafel en is een stuk kleiner dan die op het gras. */
  tableLantern: { x: 4.4, z: -2.4, size: 0.75 },
  lanterns: [
    { x: 3.5, z: -1.7 },
    { x: 5, z: -1.6 },
  ],
  flowerPot: { x: 5.1, z: 1 },
  bench: { x: -5.4, z: 3.75 },
  /** Vastgeschroefd op een paal van de schutting; `x` is de voorkant van die paal. */
  sign: { x: -5.92, z: 1 },
  /**
   * De rij kooien: één voor elk spel en één voor het toernooi. `turn` draait de kooi met zijn deurtje naar het kleed.
   */
  cages: Object.fromEntries(CHOICES.map((choice, i) => [choice, cageAt(i)])) as Record<GameChoice, CageSpot>,
  /** Hier blijft de losse kip staan: op het gras naast Start, vanaf het kleed goed te zien. `yaw` kijkt naar het kleed. */
  henSpot: { x: 0.62, z: 0.32, yaw: Math.PI + 0.2 },
  /**
   * `reach` is hoe dichtbij je moet staan. Die cirkels overlappen niet, dus je pikt altijd in de goede bak.
   * `turn` draait een bak met zijn bordje, zodat je het vanaf het kleed goed leest.
   * Vanaf het kleed staat geen bordje voor een ander; de tests controleren dat.
   */
  bowls: {
    // Langs de schutting, tussen het bord met de kamercode en het bankje. Je kunt er aan alle kanten langs.
    settings: { x: -5.15, z: 2.25, turn: 1.3, reach: 0.55 },
    // Pal naast de zandbak en een vijfde groter dan de rest, met ruimte voor iedereen eromheen.
    start: { x: 1.65, z: 0.78, turn: -0.37, size: 1.2, reach: 1 },
    // Links voor het voetbalveldje, een paar passen van het kleed. Verder naar links staat hij voor het krijtbord. De racekip
    // rijdt er in haar acht precies omheen.
    animal: { x: -1.95, z: 0.85, turn: 0.62, reach: 0.65 },
  },
  /** Voor de kippen. De open kant wijst naar het kleed; Start staat er pal naast. */
  sandbox: { x: 2.9, z: 1.6, turn: -0.58, width: 1.6, depth: 1.15 },
  /**
   * Het voetbalveldje op het open gras. De potten liggen links en rechts buiten `length`, zie src/maps/football.ts. Links blijft
   * er ruimte om in de hangmat te springen.
   */
  pitch: { x: -0.85, z: -1.15, length: 4.5, width: 2.4 },
  /** Het krijtbord met de stand, schuin voor de linkerpot. Zo blijven de stoel en de hangmat vrij. */
  scoreboard: { x: -3.75, z: -0.15, turn: 0.75 },
  rug: { x: 0, z: 3.1, width: 3.2, depth: 2 },
  /** Aan de muur van de schuur, tussen het rek en de regenpijp. Je pikt erop vanaf een plek `away` meter ervoor. */
  tap: { x: 3.38, z: -5, height: 0.34, away: 0.42, reach: 0.45 },
  /**
   * De slang loopt tussen de plant en de stoel door. `end` is waar het uiteinde ligt: voor de stoel, zodat je hem vanaf het
   * kleed ziet zwiepen. Hij spuit over het hele gazon, `lawn`, dus ook bij de kooien en bij Start.
   */
  hose: { by: [[3.42, -4.45], [3.38, -4], [3.05, -3.6], [2.6, -3.5], [2.3, -3.1], [2.22, -2.5], [2.45, -1.9]], end: { x: 3.3, z: -0.75 }, lawn: { x: -0.3, z: -0.3, halfW: 4.6, halfD: 2.9 } },
  /**
   * De palen van de waslijn, vlak achter de zandbak. Schuin, zodat je de was vanaf het kleed recht van voren ziet. Verder naar
   * links hangt hij achter het bordje van Start, en verder naar achteren zwiept de slang erdoorheen.
   */
  washline: { left: { x: 2.8, z: -0.15 }, right: { x: 4.31, z: 0.79 } },
  /** Langs de rechterkant, met de keuken erin. */
  house,
} as const;
