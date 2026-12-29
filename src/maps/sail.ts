import { sailLayout } from './sailLayout';
import { seatingColliders } from './sailSeating';
import { createTerrain } from './terrain';
import { parkourMap } from './course';
import { parkourCourse } from './parkourCourse';
import type { Collider, ParkourMap, RoundMap } from './types';

const { bounds, house, deck, hedge, shrubs, pots, gate, sail: cloth } = sailLayout;
/** Hier spring je nooit overheen, en ook de camera kijkt er niet overheen. */
const TALL = 4;

const terrain = createTerrain(sailLayout.hills);

const between = (minX: number, maxX: number, minZ: number, maxZ: number, height: number, base?: number): Collider => ({
  kind: 'box', x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, halfW: (maxX - minX) / 2, halfD: (maxZ - minZ) / 2, height, ...(base === undefined ? {} : { base }),
});

// --- Het schaduwdoek ---

export type Weights = [number, number, number];
const [a, b, c] = cloth.corners;
const area = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
const OTHERS = [[1, 2], [2, 0], [0, 1]] as const;
/** Hoe diep elke rand naar binnen buigt, als deel van de afstand tot de hoek ertegenover. */
const HOLLOW = OTHERS.map(([i, j]) => (cloth.hollow * Math.hypot(cloth.corners[i].x - cloth.corners[j].x, cloth.corners[i].z - cloth.corners[j].z) ** 2) / Math.abs(area)) as Weights;

/** Hoeveel elke hoek meetelt op deze plek. Samen is dat 1; buiten de driehoek is er een kleiner dan nul. */
function weightsAt(x: number, z: number): Weights {
  const second = ((x - a.x) * (c.z - a.z) - (c.x - a.x) * (z - a.z)) / area;
  const third = ((b.x - a.x) * (z - a.z) - (x - a.x) * (b.z - a.z)) / area;
  return [1 - second - third, second, third];
}

/** Een plek op het doek. Voor een rechte driehoek is `w` de verdeling over de hoeken; de randen buigen hier naar binnen. */
export function onCloth(w: Weights): { x: number; y: number; z: number } {
  const own: Weights = [...w];
  OTHERS.forEach(([i, j], k) => {
    const inward = HOLLOW[k]! * 4 * w[i]! * w[j]! * (1 - w[k]!) ** 2;
    own[k]! += inward;
    const sum = w[i]! + w[j]! || 1;
    own[i]! -= (inward * w[i]!) / sum;
    own[j]! -= (inward * w[j]!) / sum;
  });
  const mix = (key: 'x' | 'y' | 'z') => own[0] * a[key] + own[1] * b[key] + own[2] * c[key];
  return { x: mix('x'), y: mix('y') - cloth.sag * 27 * own[0] * own[1] * own[2], z: mix('z') };
}

function isOnCloth(x: number, z: number): boolean {
  const w = weightsAt(x, z);
  return OTHERS.every(([i, j], k) => w[k]! >= 0 && w[k]! >= (HOLLOW[k]! * 4 * w[i]! * w[j]!) / Math.max(1e-9, (w[i]! + w[j]!) ** 2));
}

/** Zoveel hoger is elke strook dan de vorige. Lager dan een stapje, dus je loopt er zo overheen. */
const RISE = 0.018;

/**
 * Het doek als stroken naast elkaar, elk op één hoogte. Zo kun je eronderdoor lopen en erop staan. Het is bewust geen
 * `cloth`, zoals de hangmat: daar kun je tijdens een sprong niet onder komen.
 */
function clothStrips(): Collider[] {
  const height = (x: number, z: number) => weightsAt(x, z).reduce((sum, w, i) => sum + w * cloth.corners[i]!.y, 0);
  const [slopeX, slopeZ] = [height(1, 0) - height(0, 0), height(0, 1) - height(0, 0)];
  const steep = Math.hypot(slopeX, slopeZ);
  // `up` loopt recht omhoog over het doek, `along` blijft op dezelfde hoogte.
  const [upX, upZ] = [slopeX / steep, slopeZ / steep];
  const [alongX, alongZ] = [-upZ, upX];
  const far = cloth.corners.map(({ x, z }) => x * upX + z * upZ);
  const [from, to] = [Math.min(...far), Math.max(...far)];
  // Naast de verste hoeken ligt zeker geen doek.
  const sides = cloth.corners.map(({ x, z }) => x * alongX + z * alongZ);
  const [left, right] = [Math.min(...sides) - 0.1, Math.max(...sides) + 0.1];
  const count = Math.ceil(((to - from) * steep) / RISE);
  const wide = (to - from) / count;
  return Array.from({ length: count }, (_, i): Collider | null => {
    const up = from + (i + 0.5) * wide;
    let [first, last] = [Infinity, -Infinity];
    for (let along = -15; along <= 15; along += 0.02) {
      if (along < left || along > right || !isOnCloth(up * upX + along * alongX, up * upZ + along * alongZ)) continue;
      first = Math.min(first, along);
      last = along;
    }
    if (last <= first) return null;
    const middle = (first + last) / 2;
    const [x, z] = [up * upX + middle * alongX, up * upZ + middle * alongZ];
    const top = height(x, z) - cloth.sag * 0.45;
    return { kind: 'box', x, z, halfW: (last - first) / 2, halfD: wide / 2, turn: Math.atan2(-alongZ, alongX), height: top, base: top - 0.06 };
  }).filter((strip) => strip !== null);
}

const colliders: Collider[] = [
  between(deck.minX, deck.maxX, deck.minZ, deck.maxZ, deck.height),
  // De dakrand steekt over, met de goot eraan.
  between(bounds.minX, house.split + 0.3, house.front, house.front + house.overhang + 0.16, TALL, 2.36),
  between(house.lamp.x - 0.1, house.lamp.x + 0.1, house.front, house.front + 0.24, house.lamp.y + 0.24, house.lamp.y),
  between(hedge.x - hedge.depth / 2, hedge.x + hedge.depth / 2, hedge.minZ, hedge.maxZ, hedge.height),
  ...[...shrubs, ...pots].map(({ x, z, r, height }): Collider => ({ kind: 'circle', x, z, r, height })),
  ...cloth.poles.map(({ x, z }, i): Collider => ({ kind: 'circle', x, z, r: cloth.pole + 0.02, height: cloth.corners[i]!.y + 0.12 })),
  ...clothStrips(),
  ...seatingColliders,
];

const base = {
  id: 'sail', bounds, terrain, interactables: [], spawn: { x: 1.6, z: 7.4, radius: 1, yaw: 0 },
  // Voor de vlonder, met het huis op de achtergrond.
  podium: { x: -0.2, z: -5.1, yaw: Math.PI },
};

/** De drie kanten van het hek om de start. Achter de vierde staat het huis. */
export const fences = [
  { minX: gate.maxX - gate.thick / 2, maxX: gate.maxX + gate.thick / 2, minZ: gate.minZ, maxZ: gate.maxZ },
  { minX: gate.minX - gate.thick / 2, maxX: gate.minX + gate.thick / 2, minZ: gate.minZ, maxZ: gate.maxZ },
  { minX: gate.minX, maxX: gate.maxX, minZ: gate.maxZ - gate.thick / 2, maxZ: gate.maxZ + gate.thick / 2 },
];

/** De Zeiltuin zonder baan. Iedereen begint op de vlonder, achter een hek. */
export const sail: RoundMap = {
  ...base,
  colliders: [...colliders, ...fences.map(({ minX, maxX, minZ, maxZ }) => between(minX, maxX, minZ, maxZ, gate.height))],
  start: {
    // Drie rijen van vijf.
    slots: Array.from({ length: 15 }, (_, i) => ({ x: -0.7 - (i % 5) * 0.48, z: -7.2 - Math.floor(i / 5) * 1.05 })),
    y: deck.height,
    // Met de kop naar de baan.
    yaw: -Math.PI / 2,
    exit: [{ x: -1, z: -8.25 }, { x: -0.6, z: -8.25 }],
    open: { ...base, colliders },
  },
};

/** De Zeiltuin met de parkourbaan erin. Voor het podium na een toernooi is `sail` zelf: dan is de baan weg en is er plek. */
export const parkourGarden: ParkourMap = parkourMap(sail, parkourCourse);
