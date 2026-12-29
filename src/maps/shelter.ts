import { isOver } from '../sim/shape';
import type { Collider, GameMap } from './types';

/** Een dakje dat smaller is dan dit, houdt niemand droog. */
const LEAST = 0.15;
/** Zo hoog is een dier ongeveer. Het dak moet daarboven zitten. */
const TALL = 0.25;
/** Een blad van een boom of een doek met gaten telt niet, maar elk dak in de spelregels wel: dat heeft een onderkant. */
const isBig = (c: Collider): boolean => (c.kind === 'circle' ? c.r : Math.min(c.halfW, c.halfD)) >= LEAST;

/** Staat een dier op deze plek droog, dus onder een dak, een parasol of een tafel? `y` is de hoogte van zijn poten. */
export const isSheltered = ({ colliders }: Pick<GameMap, 'colliders'>, x: number, y: number, z: number): boolean =>
  colliders.some((c) => c.base !== undefined && c.base >= y + TALL && isBig(c) && isOver(c, x, z, 0));

/** Hoe hoog een regendruppel hier neerkomt: op de grond, of op het hoogste ding dat er staat. */
export function rainLands({ colliders, terrain }: Pick<GameMap, 'colliders' | 'terrain'>, x: number, z: number): number {
  let top = terrain(x, z);
  for (const c of colliders) if (c.height > top && isBig(c) && isOver(c, x, z, 0)) top = c.height;
  return top;
}
