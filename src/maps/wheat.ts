import type { Collider, LightMap } from './types';
import { PIGEON_RADIUS } from '../sim/pigeon';
import { createTerrain } from './terrain';
import { wheatLayout } from './wheatLayout';

const { bounds, corner, gate, girl, tree, slots, startLine, finishLine } = wheatLayout;

const colliders: Collider[] = [
  { kind: 'circle', x: girl.x, z: girl.z, r: girl.r, height: girl.height },
  { kind: 'circle', x: tree.x, z: tree.z, r: tree.r, height: tree.height },
  ...[-1, 1].map((side): Collider => ({
    kind: 'box', x: (corner.minX + bounds.maxX) / 2, z: (side * (corner.inside + bounds.maxZ)) / 2,
    halfW: (bounds.maxX - corner.minX) / 2, halfD: (bounds.maxZ - corner.inside) / 2, height: corner.height,
  })),
];

const base = {
  id: 'wheat', bounds, terrain: createTerrain([]), interactables: [], spawn: { x: 33, z: 0, radius: 1, yaw: Math.PI / 2 },
  haze: 0.2,
  // Vanaf de start moet je nog zien of het meisje omkijkt, en hoe laat het is.
  mist: 0.6,
  // Met het meisje en de boom op de achtergrond.
  podium: { x: -26.4, z: 0, yaw: -Math.PI / 2 },
};

/** De Tarwetuin. Iedereen begint naast elkaar achter het hek bij de startlijn. */
export const wheat: LightMap = {
  ...base,
  colliders: [...colliders, { kind: 'box', x: gate.x, z: 0, halfW: gate.thick / 2, halfD: bounds.maxZ, height: gate.height }],
  start: {
    slots: Array.from({ length: 15 }, (_, i) => ({ x: slots.x, z: (i - 7) * slots.apart })),
    // Met de kop naar het meisje.
    yaw: Math.PI / 2,
    exit: [{ x: gate.x, z: 0 }, { x: startLine - 1.5, z: 0 }],
    open: { ...base, colliders },
  },
  race: {
    finish: finishLine,
    // Net achter wie over de streep staat, en hoger dan je kunt springen.
    home: { ...base, colliders: [...colliders, { kind: 'box', x: finishLine + PIGEON_RADIUS + 0.06, z: 0, halfW: 0.05, halfD: bounds.maxZ, height: 9 }] },
  },
};
