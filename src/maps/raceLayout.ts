import { bridge, sandbox } from './raceTrack';

/**
 * Plattegrond van de Racetuin. Maten in meters; x loopt naar rechts en z naar voren. De baan zelf staat in raceTrack.ts.
 * Alles wat je hier verplaatst, verhuist in het beeld en in de botsingen mee.
 */
export const raceLayout = {
  bounds: { minX: -22, maxX: 22, minZ: -18, maxZ: 18 },
  /** Het water zelf. `rim` ligt eromheen: hoog genoeg voor een autootje, en een dier springt er zo overheen. Het water is ondiep, dus iedereen komt er weer uit. */
  pool: { minX: -20.4, maxX: -14.4, minZ: -17.2, maxZ: -11.8, rim: { wide: 0.38, height: 0.2 }, level: 0.1 },
  /** Boven `low` is hij dicht, met het net erbij. Eronder kun je lopen. */
  trampoline: { x: -17, z: 0, r: 2, low: 0.5, mat: 0.64, net: 2.5 },
  sandbox: { ...sandbox, plank: 0.07, height: 0.24 },
  bridge,
  /** De schuur waar iedereen begint. Buitenmaten. */
  shed: { minX: 0, maxX: 6, minZ: 0, maxZ: 7, wall: 0.2, height: 2.4, eaves: 0.25, door: { x: 3, width: 2.2, height: 2 } },
  /** Het lichte pad voor de schuur. */
  drive: { minX: 0.7, maxX: 5.3, minZ: 6.9, maxZ: 18 },
  house: { minX: 12.5, maxX: 21.5, minZ: -17.9, maxZ: -11.4, eaves: 4.8, rise: 3, step: { x: 17, halfW: 0.66, deep: 0.62, height: 0.12 } },
  /** De boompjes naast het zwembad. */
  saplings: [
    { x: -8.6, z: -13.3, size: 0.62, kind: 'appel' }, { x: -13.2, z: -13.4, size: 0.5, kind: 'berk' }, { x: -12.7, z: -17.2, size: 0.55, kind: 'appel' },
    { x: -4.1, z: -17.2, size: 0.6, kind: 'berk' }, { x: -3.2, z: -13.4, size: 0.66, kind: 'appel' }, { x: -1.6, z: -16, size: 0.6, kind: 'berk' },
  ],
  trees: [
    { x: 11.9, z: -5.2, size: 1.4, kind: 'linde' }, { x: 7.5, z: -4.4, size: 1.35, kind: 'esdoorn' }, { x: 17.4, z: -5.6, size: 1.5, kind: 'esdoorn' },
    { x: 18.6, z: 1.6, size: 1.4, kind: 'linde' }, { x: 13.6, z: 4.7, size: 1.25, kind: 'linde' },
  ],
  hedge: { x: 4.4, z: -13, width: 7, depth: 0.7, height: 0.95 },
  /** Het grote, lichte struikgewas rechts voorin. */
  thicket: [
    { x: 14.6, z: 9.2, r: 1.3 }, { x: 17.3, z: 8.3, r: 1.5 }, { x: 20.2, z: 9.3, r: 1.5 }, { x: 14.8, z: 12.2, r: 1.4 }, { x: 17.6, z: 11.6, r: 1.7 },
    { x: 20.4, z: 12.9, r: 1.5 }, { x: 14.6, z: 15.6, r: 1.3 }, { x: 17.6, z: 15.3, r: 1.6 }, { x: 20.5, z: 16.2, r: 1.4 },
  ],
  thicketHeight: 2.6,
  hills: [
    { x: -10.2, z: 2, height: 0.12, radius: 2.4 }, { x: 5.2, z: -5, height: 0.2, radius: 2.6 }, { x: 17.5, z: 4.6, height: 0.24, radius: 3 },
    { x: -0.2, z: 10.2, height: 0.12, radius: 2.4 }, { x: 1.2, z: -15.6, height: 0.16, radius: 2 },
  ],
  podium: { x: -9.4, z: 11, yaw: (-3 * Math.PI) / 4 },
  /** Hoger dan dit kom je nergens. */
  highest: 1,
} as const;
