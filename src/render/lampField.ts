import * as THREE from 'three';
import { toLocal } from '../sim/shape';
import type { Collider, GameMap } from '../maps/types';
import { quality } from './quality';
import { allOf, Slowly, type Work } from './slowly';
import { WEATHER } from './weatherShade';

/**
 * Het licht van alle lampen in een tuin, één keer uitgerekend op een raster in de lucht. Een echte lamp kost bij elk
 * beeldpunt tijd, en een tuin heeft er tientallen. Zo is het altijd één keer opzoeken, hoeveel lampen er ook hangen.
 */
export interface Glow {
  at: THREE.Vector3;
  /** Licht op een vlak op één meter afstand. */
  strength: number;
  /** Schijnt alleen deze kant op, zoals een raam. */
  facing?: THREE.Vector3;
}

/** Zoveel meter ver komt het licht van een lamp hoogstens, en zo hoog kijken we. */
const [REACH, HEIGHT] = [6.5, 3.4];
const AROUND = 1.2;
/** Zoveel vakjes hoogstens naast elkaar. */
const MOST = 128;
/** Lager dan dit houdt een ding geen licht tegen dat je zou missen. */
const TALL = 1.3;

/** Houdt een muur, schuur of schutting het licht tussen deze twee plekken tegen? */
function isBlocked(walls: readonly Collider[], from: THREE.Vector3, to: THREE.Vector3): boolean {
  return walls.some((c) => {
    const [a, b] = [toLocal(c, from.x, from.z), toLocal(c, to.x, to.z)];
    const [halfW, halfD] = c.kind === 'circle' ? [c.r * 0.8, c.r * 0.8] : [c.halfW - 0.03, c.halfD - 0.03];
    let [enter, leave] = [0.02, 0.98];
    for (const [start, end, low, high] of [[a.dx, b.dx, -halfW, halfW], [from.y, to.y, c.base ?? -1, c.height - 0.03], [a.dz, b.dz, -halfD, halfD]] as const) {
      const step = end - start;
      if (Math.abs(step) < 1e-6) {
        if (start < low || start > high) return false;
        continue;
      }
      const [p, q] = [(low - start) / step, (high - start) / step];
      enter = Math.max(enter, Math.min(p, q));
      leave = Math.min(leave, Math.max(p, q));
      if (enter >= leave) return false;
    }
    return true;
  });
}

export interface Field { data: Float32Array; cells: readonly [x: number, y: number, z: number]; from: THREE.Vector3; size: THREE.Vector3 }

export const measureLamps = (map: Pick<GameMap, 'bounds' | 'colliders'>, lamps: readonly Glow[], finest = 0.24): Field => allOf(measure(map, lamps, finest));

function* measure({ bounds: { minX, maxX, minZ, maxZ }, colliders }: Pick<GameMap, 'bounds' | 'colliders'>, lamps: readonly Glow[], finest: number): Work<Field> {
  const from = new THREE.Vector3(minX - AROUND, -0.1, minZ - AROUND);
  const size = new THREE.Vector3(maxX + AROUND, HEIGHT, maxZ + AROUND).sub(from);
  const cell = Math.max(finest, size.x / MOST, size.z / MOST);
  const cells = [Math.ceil(size.x / cell), Math.ceil(size.y / Math.max(0.24, cell * 0.8)), Math.ceil(size.z / cell)] as const;
  const data = new Float32Array(cells[0] * cells[1] * cells[2] * 4);
  const walls = colliders.filter((c) => c.height >= TALL && (c.kind === 'circle' ? c.r > 0.25 : Math.max(c.halfW, c.halfD) > 0.3));
  const [spot, way] = [new THREE.Vector3(), new THREE.Vector3()];
  const range = (middle: number, axis: 'x' | 'y' | 'z', count: number) =>
    [Math.max(0, Math.floor(((middle - REACH - from[axis]) / size[axis]) * count)), Math.min(count, Math.ceil(((middle + REACH - from[axis]) / size[axis]) * count))] as const;
  for (const { at, strength, facing } of lamps) {
    const near = walls.filter((c) => Math.hypot(c.x - at.x, c.z - at.z) < REACH + (c.kind === 'circle' ? c.r : Math.hypot(c.halfW, c.halfD)));
    const [x, y, z] = [range(at.x, 'x', cells[0]), range(at.y, 'y', cells[1]), range(at.z, 'z', cells[2])];
    for (let k = z[0]; k < z[1]; k++) {
      yield;
      for (let j = y[0]; j < y[1]; j++) for (let i = x[0]; i < x[1]; i++) {
      spot.set((i + 0.5) / cells[0], (j + 0.5) / cells[1], (k + 0.5) / cells[2]).multiply(size).add(from);
      const far = way.subVectors(at, spot).length();
      if (far >= REACH) continue;
      way.divideScalar(Math.max(far, 0.001));
      // Loopt naar de rand toe uit, zodat je nergens ziet waar het licht ophoudt.
      let light = (strength / (far * far + 0.12)) * (1 - (far / REACH) ** 2) ** 2;
      if (facing) light *= Math.max(0, -way.dot(facing)) ** 1.5;
      if (light < 0.002 || isBlocked(near, at, spot)) continue;
      const cellAt = ((k * cells[1] + j) * cells[0] + i) * 4;
      data[cellAt] = data[cellAt]! + way.x * light;
      data[cellAt + 1] = data[cellAt + 1]! + way.y * light;
      data[cellAt + 2] = data[cellAt + 2]! + way.z * light;
      data[cellAt + 3] = data[cellAt + 3]! + light;
      }
    }
  }
  return { data, cells, from, size };
}

interface Shine { texture: THREE.Data3DTexture; from: THREE.Vector3; size: THREE.Vector3 }
const known = new Slowly<Shine>();

function* light(map: GameMap, lamps: readonly Glow[]): Work<Shine> {
  const { data, cells: [x, y, z], from, size } = yield* measure(map, lamps, quality().tier === 'laag' ? 0.32 : 0.24);
  const texture = new THREE.Data3DTexture(Uint16Array.from(data, (value) => THREE.DataUtils.toHalfFloat(value)) as unknown as Uint8Array, x, y, z);
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.HalfFloatType;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return { texture, from, size };
}

/** Zet het lamplicht van deze tuin klaar, en geeft terug of het af is. Dat rekenen gebeurt één keer, en pas als het er donker wordt. */
export function useLamps(map: GameMap, lamps: () => readonly Glow[], hurry: boolean): boolean {
  const found = known.get(map.id, () => light(map, lamps()), hurry);
  if (!found) return false;
  WEATHER.lampMap.value = found.texture;
  WEATHER.lampFrom.value.copy(found.from);
  WEATHER.lampSize.value.copy(found.size);
  return true;
}
