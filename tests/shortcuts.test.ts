import { describe, expect, it } from 'vitest';
import { garden } from '../src/maps/garden';
import { roundMaps } from '../src/maps/rounds';
import { topOf } from '../src/maps/terrain';
import type { GameMap } from '../src/maps/types';
import { WALK_ROOM, isClear, type Spot } from '../src/sim/bot';
import { cameraDistance, outside } from '../src/sim/camera';
import { nextStep } from '../src/sim/path';
import { resolveCollisions } from '../src/sim/pigeon';
import { seeded } from './seeded';

/** Rekenwerk dat iets overslaat, moet op de bit hetzelfde geven als het hele werk. Anders lopen host en gast uit elkaar. */
const maps: [string, GameMap][] = [['lobby', garden], ...Object.entries(roundMaps)];

const spotIn = ({ bounds: { minX, maxX, minZ, maxZ } }: GameMap, random: () => number): Spot => ({ x: minX + random() * (maxX - minX), z: minZ + random() * (maxZ - minZ) });

describe.each(maps)('kortere wegen in het rekenwerk: %s', (_, map) => {
  it('is de grond nergens hoger dan de camera denkt', () => {
    const random = seeded(3);
    const top = topOf(map.terrain);
    expect(top).toBeLessThan(1.5);
    for (let i = 0; i < 5000; i++) {
      const { x, z } = spotIn(map, random);
      expect(map.terrain(x, z)).toBeLessThanOrEqual(top);
    }
  });

  it('komt de camera precies even ver als wanneer hij de grond overal meet', () => {
    const random = seeded(4);
    // Van een onbekende grond weet hij niet hoe hoog die wordt, dus dan meet hij alles.
    const measured: GameMap = { ...map, terrain: (x, z) => map.terrain(x, z) };
    for (let i = 0; i < 2000; i++) {
      const { x, z } = spotIn(map, random);
      const [yaw, pitch] = [random() * Math.PI * 2, random() * 1.8 - 0.6];
      const from = { x, y: map.terrain(x, z) + 0.2 + random(), z };
      const direction = { x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) };
      expect(cameraDistance(map, from, direction, 3)).toBe(cameraDistance(measured, from, direction, 3));
      expect(outside(map, from, direction, 3)).toBe(outside(measured, from, direction, 3));
    }
  });
});

const CELL = 0.2;

/** Dezelfde zoektocht als `nextStep`, maar zonder iets te onthouden. */
function slowStep(map: GameMap, from: Spot, to: Spot): Spot | null {
  if (isClear(map, from, to)) return to;
  const { minX, maxX, minZ, maxZ } = map.bounds;
  const [columns, rows] = [Math.ceil((maxX - minX) / CELL), Math.ceil((maxZ - minZ) / CELL)];
  const middle = (cell: number): Spot => ({ x: minX + ((cell % columns) + 0.5) * CELL, z: minZ + (Math.floor(cell / columns) + 0.5) * CELL });
  const free = Array.from({ length: columns * rows }, (_, cell) => {
    const { x, z } = middle(cell);
    const pushed = resolveCollisions(x, z, WALK_ROOM, map, map.terrain(x, z));
    return Math.hypot(pushed.x - x, pushed.z - z) < 1e-6;
  });
  const isFree = (c: number, r: number) => c >= 0 && c < columns && r >= 0 && r < rows && free[r * columns + c]!;
  const nearest = ({ x, z }: Spot): number | undefined => {
    const [column, row] = [Math.floor((x - minX) / CELL), Math.floor((z - minZ) / CELL)];
    const near = free.flatMap((isOpen, cell) => (isOpen && Math.abs((cell % columns) - column) <= 8 && Math.abs(Math.floor(cell / columns) - row) <= 8 ? [cell] : []));
    const gap = (cell: number) => Math.hypot(middle(cell).x - x, middle(cell).z - z);
    return near.sort((a, b) => gap(a) - gap(b) || a - b)[0];
  };
  const [start, goal] = [nearest(from), nearest(to)];
  if (start === undefined || goal === undefined) return null;
  const next = new Map([[goal, goal]]);
  for (const cell of next.keys()) {
    const [c, r] = [cell % columns, Math.floor(cell / columns)];
    for (const [dc, dr] of [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const other = (r + dr) * columns + c + dc;
      if (isFree(c + dc, r + dr) && isFree(c + dc, r) && isFree(c, r + dr) && !next.has(other)) next.set(other, cell);
    }
  }
  if (!next.has(start)) return null;
  let step = start;
  for (let cell = start; cell !== goal;) {
    cell = next.get(cell)!;
    if (!isClear(map, from, middle(cell))) break;
    step = cell;
  }
  return middle(step);
}

it.each([['lobby', garden], ['schuurtjestuin', roundMaps.ffa], ['huis', roundMaps.hide]] as const)('een AI-dier vindt dezelfde weg als zonder iets te onthouden: %s', (_, map) => {
  const random = seeded(5);
  for (let i = 0; i < 60; i++) {
    const [from, to] = [spotIn(map, random), spotIn(map, random)];
    expect(nextStep(map, from, to)).toEqual(slowStep(map, from, to));
  }
});
