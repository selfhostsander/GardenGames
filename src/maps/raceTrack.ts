import { buildTrack } from './track';

/** De plankenbrug ligt over een heuveltje. `z` is het midden van de baan, `wide` hoe ver het bovenop vlak blijft. */
export const bridge = { minX: 0.6, maxX: 6.2, z: -8.8, height: 0.34, wide: 1.75, slope: 1.3 } as const;
export const sandbox = { minX: -20, maxX: -14, minZ: -9, maxZ: -4 } as const;

/** De baan door de Racetuin. Maten in meters; hoe het werkt staat in track.ts. */
export const raceTrack = buildTrack({
  width: 3.2,
  corners: [
    // De finish, op het lange rechte stuk langs de voorkant.
    { x: -0.4, z: 14.4, r: 0 },
    { x: -18.8, z: 14.4, r: 3.2 },
    // Voor de trampoline langs.
    { x: -18.8, z: 6.2, r: 2.8 }, { x: -12.9, z: 3.6, r: 2.8 },
    // Met een bocht door de zandbak.
    { x: -12.9, z: -1.6, r: 3.6 }, { x: -16.6, z: -6.3, r: 2.8 }, { x: -10.9, z: -10.6, r: 2.6, width: 3 },
    // De haarspeldbocht tussen de boompjes.
    { x: -10.9, z: -15.9, r: 2.3, width: 3 }, { x: -6.3, z: -15.9, r: 2.3, width: 3 },
    // De chicane langs de bloempotten.
    { x: -6.3, z: -9.4, r: 2.8, width: 3 }, { x: -9.4, z: -5.4, r: 2.8, width: 3 }, { x: -7.7, z: -1.4, r: 2.8, width: 3 },
    // De tweede haarspeldbocht, midden op het gras.
    { x: -7.7, z: 6.4, r: 2.3, width: 3 }, { x: -3.1, z: 6.4, r: 2.3, width: 3 },
    { x: -3.1, z: -8.8, r: 3, width: 3 },
    // Over de brug, en dan met een boog om de grote boom.
    { x: 14.2, z: -8.8, r: 3 }, { x: 14.2, z: -1.8, r: 3 }, { x: 10, z: 2.6, r: 3 },
    { x: 10, z: 14.4, r: 3 },
  ],
  grounds: [
    { ground: 'zand', ...sandbox },
    { ground: 'hout', minX: bridge.minX, maxX: bridge.maxX, minZ: bridge.z - 1.6, maxZ: bridge.z + 1.6 },
  ],
  // Tussen de grote bomen door.
  shortcut: { width: 2.4, corners: [{ x: 6.6, z: -8.8, r: 0 }, { x: 8.4, z: -8.8, r: 2.6 }, { x: 10, z: -4.6, r: 2.8 }, { x: 10, z: 4.6, r: 0 }] },
  checkpoints: 10,
  items: [22, 50, 80, 97, 134],
});
