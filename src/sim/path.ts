import type { GameMap } from '../maps/types';
import { WALK_ROOM, isClear, type Spot } from './bot';
import { resolveCollisions } from './pigeon';

/** Zijde van een vakje in meters. Klein genoeg voor een gangetje waar één dier door past. */
const CELL = 0.2;
/** Zoveel vakjes verderop zoekt hij nog naar vrij gras, voor wie ergens bovenop of tegenaan staat. */
const NEARBY = 8;

/** Een map in vakjes. Per vakje staat vast of je er op de grond kunt staan. */
interface Grid {
  columns: number;
  rows: number;
  free: Uint8Array;
  /** Per vakje naar welke van de acht vakjes eromheen je kunt lopen: voor elke kant uit `AROUND` één bit. */
  ways: Uint8Array;
  /** Kladruimte voor het zoeken, want steeds een nieuwe maken kost meer tijd dan het zoeken zelf. */
  next: Int32Array;
  queue: Int32Array;
}

const AROUND = [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const;

/** Wie er een weg zoekt: waar hij past, en waar hij recht doorheen kan lopen. */
export interface Hiker {
  fits(map: GameMap, x: number, z: number): boolean;
  isClear(map: GameMap, from: Spot & { y?: number }, to: Spot): boolean;
  /** De vakjes van elke map waar hij al eens liep. */
  grids: WeakMap<GameMap, Grid>;
}

const ANIMAL: Hiker = {
  fits(map, x, z) {
    const pushed = resolveCollisions(x, z, WALK_ROOM, map, map.terrain(x, z));
    return Math.hypot(pushed.x - x, pushed.z - z) < 1e-6;
  },
  isClear,
  grids: new WeakMap(),
};

/** Verdeelt een map alvast in vakjes. Anders gebeurt dat bij de eerste stap, en dan hapert het spel even. */
export function prepareSteps(map: GameMap): void {
  gridOf(map, ANIMAL);
}

function gridOf(map: GameMap, { fits, grids }: Hiker): Grid {
  const known = grids.get(map);
  if (known) return known;
  const { minX, maxX, minZ, maxZ } = map.bounds;
  const columns = Math.ceil((maxX - minX) / CELL);
  const rows = Math.ceil((maxZ - minZ) / CELL);
  const free = Uint8Array.from({ length: columns * rows }, (_, i) => {
    const { x, z } = middleOf(map, columns, i);
    return fits(map, x, z) ? 1 : 0;
  });
  const isFree = (c: number, r: number) => c >= 0 && c < columns && r >= 0 && r < rows && free[r * columns + c] === 1;
  const ways = free.map((_, i) => {
    const [column, row] = [i % columns, Math.floor(i / columns)];
    // Schuin alleen als er geen hoek afgesneden wordt.
    return AROUND.reduce((all, [dc, dr], way) => (isFree(column + dc, row + dr) && isFree(column + dc, row) && isFree(column, row + dr) ? all | (1 << way) : all), 0);
  });
  const grid = { columns, rows, free, ways, next: new Int32Array(free.length), queue: new Int32Array(free.length) };
  grids.set(map, grid);
  return grid;
}

function middleOf({ bounds }: GameMap, columns: number, cell: number): Spot {
  return { x: bounds.minX + ((cell % columns) + 0.5) * CELL, z: bounds.minZ + (Math.floor(cell / columns) + 0.5) * CELL };
}

/** Het dichtstbijzijnde vrije vakje bij een plek, of null als alles eromheen bezet is. */
function cellAt(map: GameMap, { columns, rows, free }: Grid, { x, z }: Spot): number | null {
  const column = Math.floor((x - map.bounds.minX) / CELL);
  const row = Math.floor((z - map.bounds.minZ) / CELL);
  let found: number | null = null;
  let best = Infinity;
  for (let r = Math.max(0, row - NEARBY); r <= Math.min(rows - 1, row + NEARBY); r++) {
    for (let c = Math.max(0, column - NEARBY); c <= Math.min(columns - 1, column + NEARBY); c++) {
      const cell = r * columns + c;
      if (!free[cell]) continue;
      const middle = middleOf(map, columns, cell);
      const distance = Math.hypot(middle.x - x, middle.z - z);
      if (distance < best) [found, best] = [cell, distance];
    }
  }
  return found;
}

/**
 * Waar een dier nu recht op af moet lopen om bij zijn doel te komen: het doel zelf als de weg vrij is,
 * en anders het verste punt van de route eromheen. Null als er geen route is. Werkt op elke map.
 */
export function nextStep(map: GameMap, from: Spot & { y?: number }, to: Spot, hiker = ANIMAL): Spot | null {
  if (hiker.isClear(map, from, to)) return to;
  const grid = gridOf(map, hiker);
  const { columns, ways, next, queue } = grid;
  const start = cellAt(map, grid, from);
  const goal = cellAt(map, grid, to);
  if (start === null || goal === null) return null;

  // Vanaf het doel terugzoeken. Dan wijst elk vakje naar het volgende op weg naar het doel.
  next.fill(-1);
  next[goal] = goal;
  queue[0] = goal;
  let found = 1;
  for (let i = 0; i < found && next[start] === -1; i++) {
    const cell = queue[i]!;
    for (let way = 0; way < AROUND.length; way++) {
      if (!(ways[cell]! & (1 << way))) continue;
      const other = cell + AROUND[way]![0] + AROUND[way]![1] * columns;
      if (next[other] !== -1) continue;
      next[other] = cell;
      queue[found++] = other;
    }
  }
  if (next[start] === -1) return null;

  let step = middleOf(map, columns, start);
  for (let cell = start; cell !== goal;) {
    cell = next[cell]!;
    const further = middleOf(map, columns, cell);
    if (!hiker.isClear(map, from, further)) break;
    step = further;
  }
  return step;
}
