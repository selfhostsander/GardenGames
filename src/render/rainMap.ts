import * as THREE from 'three';
import { rainLands } from '../maps/shelter';
import type { GameMap } from '../maps/types';
import { allOf, Slowly, type Work } from './slowly';
import { WEATHER } from './weatherShade';

/** Zoveel meter buiten de tuin weten we ook nog hoe hoog alles is. */
const AROUND = 2;
/** Zo klein is een vakje, en zoveel zijn er hoogstens naast elkaar. */
const [CELL, MOST] = [0.09, 384];

/** Hoe hoog een druppel in elk vakje neerkomt. Los van de videokaart, zodat een test het kan nakijken. */
interface Landing { heights: Float32Array; columns: number; rows: number; minX: number; minZ: number; width: number; depth: number }
export const measureRain = (map: Pick<GameMap, 'bounds' | 'colliders' | 'terrain'>): Landing => allOf(measure(map));

function* measure(map: Pick<GameMap, 'bounds' | 'colliders' | 'terrain'>): Work<Landing> {
  const { bounds } = map;
  const [minX, minZ] = [bounds.minX - AROUND, bounds.minZ - AROUND];
  const [width, depth] = [bounds.maxX + AROUND - minX, bounds.maxZ + AROUND - minZ];
  const cell = Math.max(CELL, width / MOST, depth / MOST);
  const [columns, rows] = [Math.ceil(width / cell), Math.ceil(depth / cell)];
  const heights = new Float32Array(columns * rows);
  // Eerst de grond, dan elk ding alleen waar het staat. Dat scheelt heel veel rekenen.
  const ground = { colliders: [], terrain: map.terrain };
  for (let i = 0; i < heights.length; i++) {
    if (i % 512 === 0) yield;
    heights[i] = rainLands(ground, minX + (((i % columns) + 0.5) / columns) * width, minZ + ((Math.floor(i / columns) + 0.5) / rows) * depth);
  }
  for (const c of map.colliders) {
    yield;
    const reach = c.kind === 'circle' ? c.r : Math.hypot(c.halfW, c.halfD);
    const one = { colliders: [c], terrain: map.terrain };
    for (let j = Math.max(0, Math.floor(((c.z - reach - minZ) / depth) * rows)); j < Math.min(rows, ((c.z + reach - minZ) / depth) * rows); j++) {
      for (let i = Math.max(0, Math.floor(((c.x - reach - minX) / width) * columns)); i < Math.min(columns, ((c.x + reach - minX) / width) * columns); i++) {
        const at = j * columns + i;
        if (heights[at]! >= c.height) continue;
        heights[at] = Math.max(heights[at]!, rainLands(one, minX + ((i + 0.5) / columns) * width, minZ + ((j + 0.5) / rows) * depth));
      }
    }
  }
  return { heights, columns, rows, minX, minZ, width, depth };
}

const known = new Slowly<{ texture: THREE.DataTexture; place: THREE.Vector4 }>();

function* draw(map: GameMap): Work<{ texture: THREE.DataTexture; place: THREE.Vector4 }> {
  const { heights, columns, rows, minX, minZ, width, depth } = yield* measure(map);
  const texture = new THREE.DataTexture(Uint16Array.from(heights, (height) => THREE.DataUtils.toHalfFloat(height)), columns, rows, THREE.RedFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return { texture, place: new THREE.Vector4(-minX, -minZ, 1 / width, 1 / depth) };
}

/** Zet de kaart van deze tuin klaar voor de regen, en geeft terug of hij af is. Hij wordt één keer gemaakt, en pas als het er regent. */
export function useRainMap(map: GameMap, hurry: boolean): boolean {
  const found = known.get(`${map.id} ${map.course !== undefined}`, () => draw(map), hurry);
  if (!found) return false;
  WEATHER.rainMap.value = found.texture;
  WEATHER.rainPlace.value.copy(found.place);
  return true;
}
