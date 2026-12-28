import * as THREE from 'three';
import { sail } from '../maps/sail';
import { sailLayout } from '../maps/sailLayout';
import { shrub, type ShrubKind } from './bushes';
import { treeLine } from './falconForest';
import { fence } from './fences';
import { clumpMaterial, type Spot } from './foliage';
import { hedgeBlock } from './hedge';
import { markLoose } from './loose';
import { neighbourHouse, type NeighbourOptions } from './neighbours';
import { plants, type PlantKind } from './plants';
import { farTrees, tree, type FarTree, type TreeKind } from './trees';
import { between, creeper, flat, isRich, randomFrom } from './yard/kit';

const { bounds, hedge, shrubs, pots } = sailLayout;
const FENCE = { height: 1.8, tint: '#b7a48c' };
/** Zo ver staat de schutting buiten de tuin, zodat de struiken er ruim voor passen. */
const ROOM = 0.32;

const SHRUBS: readonly { kind: ShrubKind; bloom?: string }[] = [
  { kind: 'laurier' }, { kind: 'buxus' }, { kind: 'hortensia', bloom: '#9a94c8' }, { kind: 'struik' }, { kind: 'laurier', bloom: '#f1ede2' }, { kind: 'roos', bloom: '#c98a94' },
  { kind: 'struik' }, { kind: 'hortensia', bloom: '#d7c9d6' }, { kind: 'laurier' }, { kind: 'buxus' }, { kind: 'struik', bloom: '#e9e2d2' }, { kind: 'hortensia', bloom: '#8f9acb' },
];

/** Alles wat groeit langs de randen, de schuttingen, en wat je daar overheen ziet. */
export function buildGreen(root: THREE.Group): void {
  shrubs.forEach(({ x, z, r, height }, i) => {
    const { kind, bloom } = SHRUBS[i % SHRUBS.length]!;
    const green = shrub({ kind, radius: r, height, seed: i + 2, leaves: 0.8, ...(bloom && { bloom }) });
    // De kern onder het blad geeft de schaduw.
    green.children.forEach((part) => part instanceof THREE.InstancedMesh && flat(part));
    green.position.set(x, 0, z);
    root.add(green);
  });

  const row = hedgeBlock({ width: hedge.maxZ - hedge.minZ, height: hedge.height, depth: hedge.depth, kind: 'beuk', leaves: 0.55, seed: 8 });
  row.children.forEach((part) => part instanceof THREE.InstancedMesh && markLoose(flat(part), 'leaves'));
  row.position.set(hedge.x, 0, (hedge.minZ + hedge.maxZ) / 2);
  row.rotation.y = Math.PI / 2;
  root.add(row);

  plantBorder(root);
  buildFences(root);
  buildTrees(root);
  buildNeighbours(root);
  // Vanaf het doek kijk je over de schutting heen: heel ver weg staat rondom een rij bomen.
  const horizon = treeLine();
  horizon.scale.set(1.45, 1, 1.45);
  root.add(horizon);
}

/** Laag groen tussen de struiken en in de potten. */
function plantBorder(root: THREE.Object3D): void {
  const random = randomFrom(97);
  const bins = new Map<PlantKind, Spot[]>();
  const grow = (kind: PlantKind, x: number, y: number, z: number, size: number) =>
    bins.set(kind, [...(bins.get(kind) ?? []), { at: new THREE.Vector3(x, y, z), spin: random() * 6.3, size, tint: new THREE.Color().setScalar(between(random, 0.88, 1.08)) }]);
  const kinds: readonly (readonly [PlantKind, number])[] = [['varen', 0.62], ['hosta', 0.7], ['lavendel', 0.75], ['geranium', 0.7], ['ondergroei', 0.6]];
  for (let z = -6; z < 5.4; z += isRich() ? 0.36 : 0.8) {
    const [kind, size] = kinds[Math.floor(random() * kinds.length)]!;
    const x = between(random, -5.62, -5.42);
    grow(kind, x, sail.terrain(x, z) + 0.006, z + between(random, -0.1, 0.1), size * between(random, 0.75, 1.1));
  }
  for (const [x, z] of [[-4.2, -8.6], [-4.7, -7.4], [-4.9, -8.8]] as const) grow('varen', x, 0.006, z, between(random, 0.7, 0.95));
  pots.forEach(({ x, z, r, height }, i) => grow(i ? 'geranium' : 'lavendel', x, height - 0.06, z, r * 3.6));
  for (const [kind, spots] of bins) root.add(flat(plants(kind, spots)));
}

function buildFences(root: THREE.Object3D): void {
  const [left, right, back] = [bounds.minX - ROOM, bounds.maxX + ROOM, bounds.maxZ + 0.1];
  const long = back - bounds.minZ;
  const add = (length: number, x: number, z: number, turn: number, seed: number) => {
    const boards = fence({ length, ...FENCE, seed, base: 0.2 });
    boards.position.set(x, 0, z);
    boards.rotation.y = turn;
    root.add(boards);
    return boards;
  };
  // Links valt de schaduw bij de buren.
  flat(add(long, left, back, Math.PI / 2, 4));
  add(long, right, bounds.minZ, -Math.PI / 2, 6);
  add(right - left, right, back, Math.PI, 9);
  for (const [x, width, seed] of [[-4.6, 2, 31], [3.4, 1.5, 34]] as const) creeper(root, x, 0.02, back - 0.012, { width, height: 1.6, seed, coverage: 0.68 }).rotation.y = Math.PI;
}

/** Rechts staan de bomen vlak achter de haag, links een paar bij de buren. */
function buildTrees(root: THREE.Object3D): void {
  const close: readonly { kind: TreeKind; x: number; z: number; size: number; seed: number }[] = [
    { kind: 'linde', x: 8.3, z: -3.6, size: 0.95, seed: 1 }, { kind: 'esdoorn', x: 8.5, z: 2.2, size: 0.9, seed: 2 }, { kind: 'berk', x: -8.2, z: 5.2, size: 1, seed: 3 },
  ];
  for (const { kind, x, z, size, seed } of close) {
    const own = tree({ kind, seed, size, leaves: 0.55 });
    // Alleen de takken binnen in de kruin geven schaduw, dat zijn hele plaatjes en dus goedkoop.
    own.children.filter((part) => part instanceof THREE.InstancedMesh).forEach((part) => { part.castShadow = part.material === clumpMaterial(); });
    own.position.set(x, 0, z);
    root.add(own);
  }
  const near: readonly FarTree[] = [
    { kind: 'esdoorn', x: -8.8, z: -4, size: 0.95 }, { kind: 'linde', x: -9.2, z: 0.6, size: 1.05 }, { kind: 'linde', x: 8.8, z: 8.4, size: 1.05 }, { kind: 'berk', x: 3.8, z: 13.2, size: 1.15 },
    { kind: 'esdoorn', x: -3.4, z: 13.6, size: 1.2 }, { kind: 'linde', x: -8.4, z: 12, size: 1.2 }, { kind: 'spar', x: 10, z: 13, size: 1.3 },
  ];
  const far: readonly FarTree[] = [
    { kind: 'esdoorn', x: -15, z: 9, size: 1.7 }, { kind: 'linde', x: 15, z: 4, size: 1.6 }, { kind: 'linde', x: 0.6, z: 18.5, size: 1.6 }, { kind: 'spar', x: -13, z: 17, size: 1.6 }, { kind: 'esdoorn', x: 14, z: 17, size: 1.7 },
    { kind: 'linde', x: -16, z: -2, size: 1.6 }, { kind: 'esdoorn', x: 16, z: -5, size: 1.7 }, { kind: 'linde', x: -26, z: 18, size: 2.1 }, { kind: 'esdoorn', x: 26, z: 16, size: 2.2 }, { kind: 'linde', x: 0, z: 34, size: 2.2 },
    { kind: 'esdoorn', x: -14, z: 32, size: 2.2 }, { kind: 'linde', x: 15, z: 33, size: 2.2 }, { kind: 'linde', x: -30, z: -8, size: 2.2 }, { kind: 'esdoorn', x: 30, z: -8, size: 2.2 }, { kind: 'linde', x: -6, z: -28, size: 2.3 }, { kind: 'esdoorn', x: 8, z: -29, size: 2.3 },
  ];
  root.add(farTrees(near, isRich() ? 230 : 120, false), farTrees(isRich() ? far : far.slice(0, 10), isRich() ? 110 : 70, false));
}

function buildNeighbours(root: THREE.Object3D): void {
  const houses: readonly (readonly [x: number, z: number, turn: number, NeighbourOptions])[] = [
    [-5.5, 25, Math.PI + 0.04, { width: 10, depth: 7, eaves: 5.1, rise: 2.7, seed: 8 }],
    [7, 26, Math.PI - 0.05, { width: 9.5, depth: 7, eaves: 5.1, rise: 2.6, brick: 'baksteenGeel', seed: 11 }],
    [-17.6, -14.2, 0, { width: 11, depth: 8, eaves: 3, rise: 3.5, seed: 3 }],
    [17.4, -14.4, 0, { width: 11, depth: 8, eaves: 3, rise: 3.5, brick: 'baksteenGeel', seed: 5 }],
    [-23, 8, Math.PI / 2, { width: 9, depth: 6.5, eaves: 5, rise: 2.5, seed: 4 }],
    [23.5, 9, -Math.PI / 2, { width: 9, depth: 6.5, eaves: 5, rise: 2.5, seed: 7 }],
  ];
  // Op een telefoon alleen de huizen waar je het vaakst naar kijkt.
  for (const [x, z, turn, options] of isRich() ? houses : houses.slice(0, 4)) {
    const neighbour = flat(neighbourHouse({ ...options, upstairsOnly: true }));
    neighbour.position.set(x, 0, z);
    neighbour.rotation.y = turn;
    root.add(neighbour);
  }
}
