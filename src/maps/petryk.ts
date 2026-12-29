import type { Collider, PetrykMap, RoundMap } from './types';

interface Spot {
  x: number;
  z: number;
}

/** Wat een tuin voor Petryk nodig heeft. */
interface PetrykLayout {
  leaf: Spot;
  /** Waar het kindje begint, en hoeveel ruimte het inneemt. Hoog genoeg voor de zwaaiende arm. */
  child: Spot & { yaw: number; r: number; height: number };
  /** Waar het later nog naartoe kan. Rondom vrij, zodat geen dier er klem raakt. */
  childSpots: readonly Spot[];
}

/**
 * Dezelfde tuin, met het slablaadje en het kindje erbij. Het kindje is solide, dus voor elke plek waar het kan staan is
 * er een eigen tuin. Zo kloppen de botsingen, de camera en de looproutes altijd met waar het staat. Loopt het, dan is het
 * nergens solide: `away`.
 */
export function withPetryk(garden: RoundMap, { leaf, child, childSpots }: PetrykLayout): PetrykMap {
  const { start } = garden;
  const places: PetrykMap[] = [];
  // Op een nieuwe plek kijkt het naar het midden, waar het blaadje begon.
  for (const { x, z, yaw } of [child, ...childSpots.map((spot) => ({ ...spot, yaw: Math.atan2(spot.x - leaf.x, spot.z - leaf.z) }))]) {
    const body: Collider = { kind: 'circle', x, z, r: child.r, height: garden.terrain(x, z) + child.height };
    const petryk = { leaf, child: { x, z, yaw }, places, get away() { return away; } };
    const away: PetrykMap = { ...garden, petryk };
    places.push({
      ...garden,
      colliders: [...garden.colliders, body],
      start: { ...start, open: { ...start.open, colliders: [...start.open.colliders, body] } },
      petryk,
    });
  }
  return places[0]!;
}
