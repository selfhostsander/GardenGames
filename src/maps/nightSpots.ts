import { isOver, toWorld } from '../sim/shape';
import { isSheltered } from './shelter';
import { nearestOn, type RaceTrack } from './track';
import type { Collider, GameMap } from './types';

export interface NightSpot { x: number; z: number }

/** Zover staat een prikspotje van een muur of pot, en zoveel ruimte is er minstens omheen. */
const [AWAY, ROOM] = [0.16, 0.09];
/** Zoveel meter zit er minstens tussen twee lampen. In een grote tuin staan ze verder uit elkaar, dan blijven het er een stuk of twintig. */
const GAP = 2.4;
const SHARE = 0.105;
/** Zo dicht bij iets dat je gebruikt, of waar het podium komt, staat er geen. */
const [NEAR_USE, NEAR_PODIUM] = [0.35, 2.6];

const isOnTrack = ({ line, shortcut }: RaceTrack, x: number, z: number): boolean => [line, ...(shortcut ? [shortcut.line] : [])].some((path) => {
  const { away, width } = nearestOn(path, x, z);
  return away < width / 2 + 0.2;
});

/** Plekken langs de rand van een ding, van links naar rechts om en om. */
function* along(c: Collider): Generator<NightSpot> {
  const [w, d] = c.kind === 'circle' ? [c.r + AWAY, c.r + AWAY] : [c.halfW + AWAY, c.halfD + AWAY];
  if (c.kind === 'circle') {
    for (let i = 0; i < 8; i++) yield { x: c.x + Math.cos(i * 2.4) * w, z: c.z + Math.sin(i * 2.4) * w };
    return;
  }
  for (const [half, across] of [[w, d], [d, w]] as const) {
    const steps = Math.max(1, Math.round((half * 2) / 0.8));
    for (let i = 0; i <= steps; i++) for (const side of [-1, 1]) {
      const at = (i / steps) * 2 * half - half;
      yield half === w && across === d ? toWorld(c, at, side * across) : toWorld(c, side * across, at);
    }
  }
}

/**
 * Waar 's nachts een lampje in het gras geprikt wordt: tegen iets aan waar je toch al omheen loopt, en nooit in de weg. `lit` zijn
 * de lampen die er al hangen; daar is er geen nodig. Ze botsen met niemand, dus aan het spel verandert niets.
 */
export function nightSpots(map: GameMap, lit: readonly NightSpot[] = []): NightSpot[] {
  const { bounds: { minX, maxX, minZ, maxZ }, colliders, interactables, podium, track, start, spawn } = map as GameMap & { start?: { slots: readonly NightSpot[] }; track?: RaceTrack };
  const gap = Math.max(GAP, Math.hypot(maxX - minX, maxZ - minZ) * SHARE);
  const [midX, midZ, halfW, halfD] = [(minX + maxX) / 2, (minZ + maxZ) / 2, (maxX - minX) / 2, (maxZ - minZ) / 2];
  // De rand van de tuin telt als een muur waar je binnen staat.
  const fence: Collider = { kind: 'box', x: midX, z: midZ, halfW: halfW - 2 * AWAY, halfD: halfD - 2 * AWAY, height: 1 };
  const things = colliders.filter((c) => c.base === undefined && c.height - map.terrain(c.x, c.z) > 0.12 && (c.kind === 'circle' ? c.r : Math.max(c.halfW, c.halfD)) > 0.2);
  const taken: NightSpot[] = [...lit];
  const found: NightSpot[] = [];
  const isFree = ({ x, z }: NightSpot): boolean =>
    Math.abs(x - midX) <= halfW - AWAY + 1e-6 && Math.abs(z - midZ) <= halfD - AWAY + 1e-6
    && taken.every((other) => Math.hypot(other.x - x, other.z - z) >= gap)
    && !(podium && Math.hypot(podium.x - x, podium.z - z) < NEAR_PODIUM)
    && Math.hypot(spawn.x - x, spawn.z - z) > spawn.radius
    && !start?.slots.some((slot) => Math.hypot(slot.x - x, slot.z - z) < 0.5)
    && interactables.every((use) => Math.hypot(use.x - x, use.z - z) >= NEAR_USE)
    && !(track && isOnTrack(track, x, z))
    && !(map.hide && x > map.hide.inside.minX && x < map.hide.inside.maxX && z > map.hide.inside.minZ && z < map.hide.inside.maxZ)
    && !colliders.some((c) => isOver(c, x, z, c.base === undefined ? ROOM : 0)) && !isSheltered(map, x, map.terrain(x, z), z);
  for (const thing of [fence, ...things]) for (const spot of along(thing)) {
    if (!isFree(spot)) continue;
    taken.push(spot);
    found.push(spot);
  }
  return found;
}
