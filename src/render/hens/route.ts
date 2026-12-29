import { CHOICES } from '../../sim/modes';
import { CAGE, beforeCage, layout } from '../../maps/layout';
import type { GameMap } from '../../maps/types';
import { resolveCollisions } from '../../sim/pigeon';
import { gapTo, type Spot } from '../../sim/walker';

/** Zo breed is een kip. */
export const HEN_RADIUS = 0.15;
/** Zover voor haar kooi staat ze net buiten. */
export const OUTSIDE = CAGE.depth / 2 + 0.34;

/** Past ze hier? */
export const isFree = ({ x, z }: Spot, map: GameMap, radius = HEN_RADIUS): boolean => {
  const at = resolveCollisions(x, z, radius, map, map.terrain(x, z));
  return Math.hypot(at.x - x, at.z - z) < 1e-6;
};

/** Kan ze hier recht doorlopen zonder ergens tegenaan te komen? */
export function isClear(from: Spot, to: Spot, map: GameMap, radius = HEN_RADIUS): boolean {
  const steps = Math.ceil(gapTo(from, to) / 0.05);
  for (let i = 1; i <= steps; i++) if (!isFree({ x: from.x + ((to.x - from.x) * i) / steps, z: from.z + ((to.z - from.z) * i) / steps }, map, radius)) return false;
  return true;
}

let corners: readonly Spot[] | null = null;
/** Plekken om via te lopen als het niet recht kan: voor elke kooi, rond Start, rond de voerbak van je dier, en rechts langs de rij, tussen de stoel en de plant door, naar de schuur. */
const via = (): readonly Spot[] => (corners ??= [
  ...CHOICES.map((id) => beforeCage(layout.cages[id], OUTSIDE)),
  ...Array.from({ length: 12 }, (_, i) => ({ x: layout.bowls.start.x + Math.sin((i * Math.PI) / 6) * 0.72, z: layout.bowls.start.z + Math.cos((i * Math.PI) / 6) * 0.72 })),
  ...Array.from({ length: 8 }, (_, i) => ({ x: layout.bowls.animal.x + Math.sin(((i + 0.5) * Math.PI) / 4) * 0.92, z: layout.bowls.animal.z + Math.cos(((i + 0.5) * Math.PI) / 4) * 0.92 })),
  layout.henSpot, { x: -1, z: 0.6 }, { x: 3.4, z: 0.2 }, { x: 1.45, z: -0.12 }, { x: 2.35, z: -0.75 }, { x: 2.18, z: -2.75 }, { x: 2.35, z: -3.45 }, { x: 3, z: -3.62 },
]);

/** Per tuin de plekken waar ze past, en van elk tweetal of ze er recht tussendoor kan. Dat verandert nooit, dus dat hoeft maar één keer. */
const known = new WeakMap<GameMap, { spots: readonly Spot[]; clear: Map<number, boolean> }>();

/** De kortste weg van hier naar daar, zonder het beginpunt. Is er geen, dan recht erop af. */
export function route(from: Spot, to: Spot, map: GameMap): Spot[] {
  if (isClear(from, to, map)) return [{ ...to }];
  let around = known.get(map);
  if (!around) known.set(map, (around = { spots: via().filter((spot) => isFree(spot, map)), clear: new Map() }));
  const { spots, clear } = around;
  const nodes = [from, ...spots, to];
  const canGo = (a: number, b: number): boolean => {
    if (a === 0 || b === nodes.length - 1) return isClear(nodes[a]!, nodes[b]!, map);
    const pair = a * 1000 + b;
    if (!clear.has(pair)) clear.set(pair, isClear(nodes[a]!, nodes[b]!, map));
    return clear.get(pair)!;
  };
  const [best, before] = [nodes.map((_, i) => (i ? Infinity : 0)), nodes.map(() => -1)];
  const open = new Set(nodes.keys());
  while (open.size > 0) {
    const at = [...open].reduce((a, b) => (best[a]! <= best[b]! ? a : b));
    open.delete(at);
    if (at === nodes.length - 1 || best[at] === Infinity) break;
    for (const next of open) {
      const far = best[at]! + gapTo(nodes[at]!, nodes[next]!);
      if (far < best[next]! && canGo(at, next)) [best[next], before[next]] = [far, at];
    }
  }
  const path: Spot[] = [];
  for (let at = nodes.length - 1; at > 0; at = before[at]!) path.unshift({ ...nodes[at]! });
  return best.at(-1) === Infinity ? [{ ...to }] : path;
}
