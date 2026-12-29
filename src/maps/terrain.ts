/** Een zachte, ronde heuvel. Buiten de straal is hij helemaal weg. */
export interface Hill {
  x: number;
  z: number;
  height: number;
  radius: number;
}

/** Geeft de hoogte van de grond op elke plek, in meters. */
export type Terrain = (x: number, z: number) => number;

/** Hoger dan dit is de grond nergens. Zo hoeft de camera hem hoog in de lucht niet te meten. */
const tops = new WeakMap<Terrain, number>();
export const topOf = (terrain: Terrain): number => tops.get(terrain) ?? Infinity;

/** Onthoudt hoe hoog de grond hooguit is, ruim geschat. */
export function withTop(terrain: Terrain, top: number): Terrain {
  tops.set(terrain, top);
  return terrain;
}

export function createTerrain(hills: readonly Hill[]): Terrain {
  const touches = (a: Hill, b: Hill) => Math.hypot(a.x - b.x, a.z - b.z) < a.radius + b.radius;
  // Op elke plek tellen hooguit de heuvels mee die elkaar daar raken.
  const top = Math.max(0, ...hills.map((hill) => hills.filter((other) => touches(hill, other)).reduce((sum, { height }) => sum + Math.max(0, height), 0)));
  return withTop((x, z) => {
    let height = 0;
    for (const hill of hills) {
      const inside = 1 - ((x - hill.x) ** 2 + (z - hill.z) ** 2) / hill.radius ** 2;
      if (inside > 0) height += hill.height * inside * inside;
    }
    return height;
  }, top);
}
