import { layout } from '../maps/layout';
import type { GameMap } from '../maps/types';
import { isOver } from './shape';

/** De weg waarlangs de bal vanaf elke plek in de tuin terugrolt naar het midden van het veldje. */

const CELL = 0.1;
/** Zo breed is de bal, met wat ruimte ernaast. */
const ROOM = 0.14;
/** Hier wipt hij overheen: de rand van de zandbak en een voerbak. */
const LOW = 0.16;
/** Wat hoger dan dit hangt, daar rolt hij onderdoor. */
const HEADROOM = 0.24;
/** Zoveel keer liever eromheen dan eroverheen of, als het echt niet anders kan, erdoorheen. */
const COST = { free: 1, low: 4, solid: 60 };
/** Zoveel vakjes kijkt hij vooruit. */
const AHEAD = 16;

interface Field {
  columns: number;
  rows: number;
  /** Hoe ver het vanaf elk vakje nog is. */
  far: Float32Array;
  solid: Uint8Array;
  /** Hoogte van wat er laag staat, of nul. */
  low: Float32Array;
}

const known = new WeakMap<GameMap, Field>();
const NEIGHBOURS = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dz) => ({ dx, dz, long: Math.hypot(dx, dz) }))).filter(({ long }) => long > 0);

function fieldOf(map: GameMap): Field {
  const field = known.get(map) ?? survey(map);
  known.set(map, field);
  return field;
}

function survey(map: GameMap): Field {
  const { minX, maxX, minZ, maxZ } = map.bounds;
  const [columns, rows] = [Math.ceil((maxX - minX) / CELL), Math.ceil((maxZ - minZ) / CELL)];
  const field: Field = { columns, rows, far: new Float32Array(columns * rows).fill(Infinity), solid: new Uint8Array(columns * rows), low: new Float32Array(columns * rows) };
  for (const c of map.colliders) {
    if ((c.base ?? 0) > HEADROOM) continue;
    const reach = (c.kind === 'circle' ? c.r : Math.hypot(c.halfW, c.halfD)) + ROOM;
    for (let i = Math.max(0, Math.floor((c.x - reach - minX) / CELL)); i <= Math.min(columns - 1, (c.x + reach - minX) / CELL); i++) {
      for (let k = Math.max(0, Math.floor((c.z - reach - minZ) / CELL)); k <= Math.min(rows - 1, (c.z + reach - minZ) / CELL); k++) {
        const [x, z] = [minX + (i + 0.5) * CELL, minZ + (k + 0.5) * CELL];
        const isLowThing = c.height - map.terrain(x, z) < LOW;
        if (!isOver(c, x, z, isLowThing ? 0.02 : ROOM)) continue;
        if (isLowThing) field.low[k * columns + i] = Math.max(field.low[k * columns + i]!, c.height);
        else field.solid[k * columns + i] = 1;
      }
    }
  }
  const start = cellOf(map, field, layout.pitch.x, layout.pitch.z);
  field.far[start] = 0;
  // Vakjes op volgorde van afstand, in emmers van een halve cel breed.
  const buckets: number[][] = [[start]];
  for (let b = 0; b < buckets.length; b++) for (const at of buckets[b] ?? []) {
    if (Math.floor(field.far[at]! * 2) !== b) continue;
    const [i, k] = [at % columns, Math.floor(at / columns)];
    for (const { dx, dz, long } of NEIGHBOURS) {
      const [ni, nk] = [i + dx, k + dz];
      if (ni < 0 || nk < 0 || ni >= columns || nk >= rows) continue;
      const next = nk * columns + ni;
      const far = field.far[at]! + long * (field.solid[next] ? COST.solid : field.low[next] ? COST.low : COST.free);
      if (far >= field.far[next]!) continue;
      field.far[next] = far;
      (buckets[Math.floor(far * 2)] ??= []).push(next);
    }
  }
  return field;
}

function cellOf({ bounds }: GameMap, { columns, rows }: Field, x: number, z: number): number {
  const i = Math.min(columns - 1, Math.max(0, Math.floor((x - bounds.minX) / CELL)));
  const k = Math.min(rows - 1, Math.max(0, Math.floor((z - bounds.minZ) / CELL)));
  return k * columns + i;
}

/** Waar de bal nu recht heen kan rollen om dichter bij het midden te komen. */
export function homeward(map: GameMap, from: { x: number; z: number }): { x: number; z: number } {
  const field = fieldOf(map);
  const { columns, rows, far, solid } = field;
  const { minX, minZ } = map.bounds;
  let at = cellOf(map, field, from.x, from.z);
  let target: { x: number; z: number } | null = null;
  for (let n = 0; n < AHEAD && far[at]! > 0; n++) {
    let best = at;
    const [i, k] = [at % columns, Math.floor(at / columns)];
    for (const { dx, dz } of NEIGHBOURS) {
      const [ni, nk] = [i + dx, k + dz];
      if (ni >= 0 && nk >= 0 && ni < columns && nk < rows && far[nk * columns + ni]! < far[best]!) best = nk * columns + ni;
    }
    at = best;
    const spot = { x: minX + ((at % columns) + 0.5) * CELL, z: minZ + (Math.floor(at / columns) + 0.5) * CELL };
    if (target && !isOpen(spot)) return target;
    target = spot;
  }
  return target && far[at]! > 0 ? target : { x: layout.pitch.x, z: layout.pitch.z };

  function isOpen(to: { x: number; z: number }): boolean {
    const long = Math.hypot(to.x - from.x, to.z - from.z);
    // Wie tegen iets aan ligt, begint zelf in een dicht vakje.
    for (let along = 0.15; along < long; along += 0.05) if (solid[cellOf(map, field, from.x + ((to.x - from.x) * along) / long, from.z + ((to.z - from.z) * along) / long)]) return false;
    return true;
  }
}

/** Of hier iets laags ligt waar de bal overheen moet wippen, hoger dan `y`. */
export function isLow(map: GameMap, x: number, z: number, y: number): boolean {
  const field = fieldOf(map);
  return field.low[cellOf(map, field, x, z)]! > y;
}
