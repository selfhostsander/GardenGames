/**
 * Plattegrond van de Zeiltuin. Maten in meters. Het huis staat aan de kant van -z, de tuin loopt van daar naar +z: eerst de
 * vlonder, dan het gras en achterin het terras met het schaduwdoek. Wat je hier verplaatst, verhuist in het beeld en in de
 * botsingen mee.
 */
export const sailLayout = {
  bounds: { minX: -6, maxX: 6, minZ: -10, maxZ: 10 },
  /** De achtergevel staat op de rand van de tuin. Links en rechts loopt het huis buiten de tuin door. Rechts van `split` staat de aanbouw. */
  house: {
    minX: -9.5, split: 3.95, maxX: 9, front: -10, depth: 8, eaves: 2.9, ridge: 6.5, overhang: 0.35, annex: 3,
    /** De schuifpui komt op de vlonder uit. */
    doors: { x: 0.4, width: 3.2, top: 2.38 },
    lamp: { x: 2.32, y: 2.02 },
  },
  deck: { minX: -3, maxX: 4, minZ: -10, maxZ: -6.5, height: 0.15 },
  terrace: { minX: -6, maxX: 6, minZ: 6, maxZ: 10 },
  /** Een paar tegels naast de vlonder, langs de aanbouw. */
  side: { minX: 4.05, maxX: 6, minZ: -10, maxZ: -6.5 },
  /** Negen loopstenen op een rij van de vlonder naar het terras. Ze liggen vlak in het gras. */
  stones: Array.from({ length: 9 }, (_, i) => ({ x: 3 + 0.05 * Math.sin(i * 2.6), z: -6 + i * 1.4375 })),
  stone: { wide: 0.56, deep: 0.44 },
  /** Samen nergens hoger dan 0,35 meter, en vlak bij de vlonder, het terras en de randen. */
  hills: [
    { x: -2, z: 2.1, height: 0.31, radius: 3.6 },
    { x: 2, z: -2.2, height: 0.26, radius: 3.4 },
    { x: -2.9, z: -3.3, height: 0.12, radius: 2.5 },
    { x: 3, z: 3.2, height: 0.2, radius: 2.4 },
  ],
  /** De hoeken van het doek, met daarbuiten de palen. Het doek is strak gespannen en hangt in het midden `sag` meter door. */
  sail: {
    corners: [{ x: 0.2, y: 2.3, z: 9.72 }, { x: 5.68, y: 2.72, z: 5.2 }, { x: 5.68, y: 2.48, z: 9.72 }],
    poles: [{ x: -0.06, z: 9.88 }, { x: 5.88, z: 4.95 }, { x: 5.88, z: 9.9 }],
    pole: 0.045,
    /** Zo hol zijn de randen, als deel van hun lengte. */
    hollow: 0.055,
    sag: 0.07,
  },
  /** De haag rechts. */
  hedge: { x: 5.72, depth: 0.62, minZ: -6.2, maxZ: 4.7, height: 1.5 },
  /** De struiken links. */
  shrubs: [
    { x: -5.65, z: -9.4, r: 0.62, height: 1.5 }, { x: -4.5, z: -9.55, r: 0.42, height: 0.85 }, { x: -5.7, z: -8, r: 0.7, height: 1.35 },
    { x: -5.85, z: -6.6, r: 0.55, height: 1.15 }, { x: -5.95, z: -5.2, r: 0.66, height: 1.6 }, { x: -5.95, z: -3.9, r: 0.52, height: 1 },
    { x: -5.95, z: -2.5, r: 0.68, height: 1.45 }, { x: -5.95, z: -1.1, r: 0.55, height: 1.1 }, { x: -5.95, z: 0.4, r: 0.68, height: 1.7 },
    { x: -5.95, z: 1.8, r: 0.52, height: 1.05 }, { x: -5.95, z: 3.2, r: 0.67, height: 1.4 }, { x: -5.95, z: 4.7, r: 0.6, height: 1.25 },
  ],
  /** Potten langs de aanbouw. */
  pots: [{ x: 5.55, z: -9.6, r: 0.2, height: 0.36 }, { x: 5.62, z: -9.05, r: 0.15, height: 0.27 }],
  /** Het hek om de start, links op de vlonder. Hoger dan je kunt springen. Hij zakt in de grond als de ronde begint. */
  gate: { minX: -2.94, maxX: -0.32, minZ: -9.96, maxZ: -6.56, height: 1.1, thick: 0.08 },
} as const;
