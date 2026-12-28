import { house } from './house';

/** Plekken van alle voorwerpen. Botsingen en 3D-beeld gebruiken dezelfde getallen. */
export const layout = {
  /** Alleen de tuin zelf, zonder het huis. */
  bounds: { minX: -6, maxX: 6, minZ: -5, maxZ: 5 },
  hammock: { x: -1, z: -3.7, length: 3.2 },
  plants: [
    { x: -3.7, z: -4.2 },
    { x: 1.9, z: -4.3 },
  ],
  chair: { x: -4.9, z: -2.2 },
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
   * `reach` is hoe dichtbij je moet staan. Die cirkels overlappen niet, dus je pikt altijd in de goede bak.
   * `lift` is hoeveel hoger een bordje staat dan de rest. `turn` draait een bak met zijn bordje, zodat je het vanaf het kleed goed leest.
   * Vanaf het kleed staat geen bordje voor een ander; de tests controleren dat.
   */
  bowls: {
    // De gamemodes staan ruim over de tuin verspreid, met minstens 1,8 meter ertussen.
    tag: { x: -4.88, z: -0.88, turn: 0.65, reach: 0.55 },
    ffa: { x: -2.96, z: 0.04, turn: 0.52, reach: 0.55 },
    tournament: { x: -0.88, z: 0.43, turn: 0.19, reach: 0.55 },
    parkour: { x: 0.2, z: -1.83, turn: -0.03, reach: 0.55 },
    hide: { x: 3.62, z: -0.33, turn: -0.57, reach: 0.55 },
    // Achteraan, met een bordje op hoge palen: zo lees je het over de andere heen.
    light: { x: -3.7, z: -2.47, turn: 0.43, reach: 0.55, lift: 0.62 },
    petryk: { x: -1.79, z: -1.54, turn: 0.26, reach: 0.55, lift: 0.5 },
    race: { x: 1.55, z: -3.2, turn: -0.18, reach: 0.55, lift: 0.62 },
    impostor: { x: 2.15, z: -1.39, turn: -0.31, reach: 0.55, lift: 0.62 },
    // Langs de schutting, tussen het bord met de kamercode en het bankje. Je kunt er aan alle kanten langs.
    settings: { x: -5.15, z: 2.25, turn: 1.3, reach: 0.55 },
    // Pal naast de zandbak en een vijfde groter dan de rest, met ruimte voor iedereen eromheen.
    start: { x: 1.65, z: 0.78, turn: -0.37, size: 1.2, reach: 1 },
    // Achter de zandbak tegen de muur van het huis, tussen de lantaarn en de bloempot.
    animal: { x: 5.3, z: -0.3, turn: -0.95, reach: 0.65 },
  },
  /** Voor de kippen. De open kant wijst naar het kleed; Start staat er pal naast. */
  sandbox: { x: 2.9, z: 1.6, turn: -0.58, width: 1.6, depth: 1.15 },
  rug: { x: 0, z: 3.1, width: 3.2, depth: 2 },
  /** Langs de rechterkant, met de keuken erin. */
  house,
} as const;
