/**
 * Plattegrond van de Tarwetuin. Maten in meters. De baan loopt langs de x-as: je start rechts en rent naar links, naar de
 * boom. Zo schijnt de zon van opzij en valt de hele tuin in de schaduwkaart. Wat je hier verplaatst, verhuist in het beeld en
 * in de botsingen mee.
 */
export const wheatLayout = {
  bounds: { minX: -36.5, maxX: 37.2, minZ: -9, maxZ: 9 },
  /** De geschilderde muren staan achter het graan, waar je niet kunt komen. */
  hall: { minX: -40, maxX: 37.4, minZ: -12.2, maxZ: 12.2, height: 9.6 },
  /**
   * Met een vol balkje steeds rennen en dan weer lopen haal je gemiddeld ongeveer 2 meter per seconde. Van start naar finish
   * is dus een halve minuut bewegen, en met het wachten bij rood erbij 60 tot 90 seconden.
   */
  startLine: 30,
  finishLine: -30,
  /** Het hek achter de startlijn. Hoger dan je kunt springen. Hij zakt in de grond als de ronde begint. */
  gate: { x: 30.5, height: 0.9, thick: 0.08 },
  /** Waar iedereen klaarstaat, naast elkaar. */
  slots: { x: 31.4, apart: 1.12 },
  /** Twee stukken graan naast het pad naar de staldeuren, achter de start. */
  corner: { minX: 34.8, inside: 2.4, height: 0.95 },
  doors: { width: 3.6, height: 3.1 },
  /** Het meisje. `yaw` is waar ze heen kijkt als ze telt: naar de boom. */
  girl: { x: -33.2, z: 0, yaw: Math.PI / 2, size: 0.95, r: 0.88, height: 4 },
  tree: { x: -34.56, z: 0, r: 0.56, height: 7 },
  /** Buiten bereik, tussen het graan. */
  house: { x: -38.15, z: -6.7, wide: 3.2, deep: 2.3, tall: 2.3 },
  towers: [22, 7.5, -7, -21.5].flatMap((x) => [{ x, z: -9.75 }, { x, z: 9.75 }]),
  tower: { wide: 1.05, tall: 2.05 },
  clock: { y: 7.75, wide: 5.4, tall: 1.85 },
} as const;
