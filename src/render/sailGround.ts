import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sail } from '../maps/sail';
import { sailLayout } from '../maps/sailLayout';
import type { Spot } from './foliage';
import { Lawn } from './lawn';
import { areaOf, awayFrom, growsAround, type Rect } from './lawnMap';
import { flagstone, wornRect } from './masonry';
import { inMetres } from './metric';
import { plants } from './plants';
import { closeMiddles, softGround } from './softGround';
import { plain, surface } from './surface';
import { between, block, cladding, concrete, flat, group, heads, isRich, moss, nailHead, oldWood, put, randomFrom, some, timber, toned, wood } from './yard/kit';
import { paving } from './yard/ground';

const { bounds, deck, terrace, side, stones, stone, shrubs, hedge } = sailLayout;
const { terrain } = sail;
const { smoothstep } = THREE.MathUtils;
/** De tegels lopen achterin door tot tegen de schutting. */
const paved: Rect = { minX: terrace.minX - 0.25, maxX: terrace.maxX + 0.25, minZ: terrace.minZ, maxZ: terrace.maxZ + 0.1 };
const UP = new THREE.Vector3(0, 1, 0);

/** Aarde onder de struiken links en aan de voet van de haag. */
const BEDS: readonly Rect[] = [
  { minX: bounds.minX - 0.3, maxX: -5.35, minZ: -7, maxZ: terrace.minZ },
  { minX: bounds.minX - 0.3, maxX: -4, minZ: bounds.minZ, maxZ: -7 },
  { minX: hedge.x - hedge.depth / 2 - 0.08, maxX: bounds.maxX + 0.3, minZ: side.maxZ, maxZ: terrace.minZ },
];

/** Rustige golven van ongeveer -1 tot 1, zodat geen rand recht is. */
const waves = (x: number, z: number) => 0.6 * Math.sin(x * 1.9 + z * 1.3) + 0.4 * Math.sin(z * 3.7 - x * 2.3);

export function buildGround(root: THREE.Group): void {
  buildDeck(root);
  buildTiles(root);
  buildStones(root);

  const soil = new THREE.Group();
  soil.name = 'grond';
  soil.userData.apart = true;
  root.add(soil);
  for (const area of BEDS) {
    const box = areaOf(area);
    soil.add(softGround('aarde', {
      ...area, minX: area.minX - 0.1, maxX: area.maxX + 0.15, step: isRich() ? 0.1 : 0.2, terrain,
      inward: (x, z) => -awayFrom(box, x, z) + 0.05 * waves(x, z),
      lift: (x, z) => 0.012 + 0.006 * waves(x * 2, z * 2),
    }, { soft: 0.07, wild: 0.24 }));
  }
  closeMiddles(soil);

  root.add(new Lawn({
    bounds, terrain,
    bare: [areaOf(paved, 0.02), areaOf(side, 0.03), areaOf(deck), ...stones.map(({ x, z }) => ({ kind: 'box' as const, x, z, halfW: stone.wide / 2 - 0.01, halfD: stone.deep / 2 - 0.01 }))],
    obstacles: sail.colliders.filter(growsAround),
    patches: [
      ...BEDS.map((area) => ({ area: areaOf(area), density: 0.06, height: 0.05, dryness: 0.1, soft: 0.2 })),
      // Waar iedereen van de vlonder stapt is het gras plat, en naast de haag is het ijl.
      { area: { kind: 'box', x: 0.5, z: deck.maxZ + 0.3, halfW: 1.8, halfD: 0.2 }, density: 0.7, height: 0.03, dryness: 0.3, soft: 0.5 },
      { area: areaOf({ minX: 5, maxX: 6, minZ: -6, maxZ: 5 }), density: 0.7, dryness: -0.25, soft: 0.6 },
      { area: { kind: 'circle', x: -1.6, z: 1.6, r: 0.9 }, dryness: 0.3, soft: 1.4 },
    ],
    flora: { leaves: 0.3, clover: 0.06, daisies: 0.06, litter: BEDS.map((area) => ({ ...area, minX: Math.max(area.minX, bounds.minX), maxX: Math.min(area.maxX, bounds.maxX), count: 50 })) },
    seed: 41,
  }));
}

/** De vlonder: verweerde planken met een kier ertussen, op een donker onderstel. */
function buildDeck(root: THREE.Object3D): void {
  const parent = group(root, 'vlonder');
  const [wide, deep, thick, each] = [deck.maxX - deck.minX, deck.maxZ - deck.minZ, 0.026, 0.146];
  const planks = cladding({ width: wide, height: deep, way: 'along', each, thick, gap: 0.007, seed: 31, tones: [0.74, 1.12], damp: 0, longest: 4.2 });
  // Van staande wand naar liggende vloer.
  put(parent, planks.rotateX(-Math.PI / 2), oldWood(), deck.minX, deck.height - thick - 0.002, deck.maxZ).name = 'vlonder';
  put(parent, new THREE.BoxGeometry(wide - 0.1, 0.1, deep - 0.05), plain('#15110d', 1), (deck.minX + deck.maxX) / 2, 0.062, (deck.minZ + deck.maxZ) / 2 - 0.025).name = 'vlonder';
  // De randplank rondom.
  const edge = (w: number, d: number, x: number, z: number) => put(parent, toned(timber(w, 0.122, d, 'long', 0.004), 0.8), wood(), x, 0.057, z);
  edge(wide, 0.024, (deck.minX + deck.maxX) / 2, deck.maxZ - 0.02);
  for (const x of [deck.minX + 0.02, deck.maxX - 0.02]) edge(0.024, deep - 0.04, x, (deck.minZ + deck.maxZ) / 2 - 0.02);
  if (!isRich()) return;
  const rows = Math.round(deep / each);
  const screws = Array.from({ length: rows * 11 }, (_, i) => {
    const [row, beam] = [i % rows, Math.floor(i / rows)];
    return [-0.035, 0.035].map((off) => [deck.minX + 0.07 + (beam * (wide - 0.14)) / 10, -(deck.maxZ - ((row + 0.5) * deep) / rows + off), 0] as const);
  }).flat();
  flat(put(parent, heads(screws, 0.0045).rotateX(-Math.PI / 2), nailHead(), 0, deck.height + 0.0026, 0)).name = 'schroeven';
}

/** Het terras achterin en het strookje langs de aanbouw. */
function buildTiles(root: THREE.Group): void {
  const parent = group(root, 'terras');
  const damp = (x: number, z: number) => Math.max(0, 0.9 - (paved.maxZ - z) / 1.6, 0.8 - (x - paved.minX) / 1.3, 0.25 + 0.3 * waves(x * 0.6, z * 0.7));
  paving(parent, { area: paved, w: 0.5, d: 0.513, color: '#a9aba9', seed: 61, damp, spread: 0.16 });
  paving(parent, { area: side, w: 0.39, d: 0.39, color: '#a09f9a', seed: 62, damp, spread: 0.16 });

  const random = randomFrom(417);
  const sand = new THREE.Color();
  for (const area of [paved, side]) {
    const shape = new THREE.PlaneGeometry(area.maxX - area.minX, area.maxZ - area.minZ, 16, 8).rotateX(-Math.PI / 2).translate((area.minX + area.maxX) / 2, 0.006, (area.minZ + area.maxZ) / 2);
    const { position, uv } = shape.attributes;
    for (let i = 0; i < position!.count; i++) uv!.setXY(i, position!.getX(i), position!.getZ(i));
    toned(shape, ({ x, z }) => {
      const wet = Math.min(1, damp(x, z));
      return sand.setRGB(1 - 0.5 * wet, 0.98 - 0.36 * wet, 0.9 - 0.52 * wet);
    });
    flat(put(parent, shape, surface('aarde', { vertexColors: true }))).name = 'voegen';
  }
  // Een betonnen bandje tussen het gras en het terras.
  const kerbs = Array.from({ length: 12 }, (_, i) => toned(block(i - 5.997, i - 5.003, -0.03, 0.02 + between(random, -0.002, 0.002), terrace.minZ - 0.055, terrace.minZ - 0.005), between(random, 0.6, 0.85)));
  flat(put(parent, mergeGeometries(kerbs), concrete())).name = 'opsluitband';

  // Mos in de voegen, het meest waar het vochtig blijft.
  const cushion = inMetres(new THREE.SphereGeometry(1, 6, 2, 0, Math.PI * 2, 0, Math.PI / 2), 'flat', false);
  cushion.setAttribute('normal', cushion.attributes.position!.clone());
  const place = new THREE.Object3D();
  const spots: THREE.Matrix4[] = [];
  const tufts: Spot[] = [];
  const [columns, lines] = [Math.round((paved.maxX - paved.minX) / 0.5), Math.round((paved.maxZ - paved.minZ) / 0.513)];
  for (let i = 0; i < some(900); i++) {
    const alongX = random() < 0.5;
    const x = alongX ? between(random, paved.minX, paved.maxX) : paved.minX + (Math.round(random() * columns) * (paved.maxX - paved.minX)) / columns;
    const z = alongX ? paved.minZ + (Math.round(random() * lines) * (paved.maxZ - paved.minZ)) / lines : between(random, paved.minZ, paved.maxZ);
    if (random() > damp(x, z)) continue;
    if (random() < 0.06) tufts.push({ at: new THREE.Vector3(x, 0.006, z), spin: random() * 6.3, size: between(random, 0.12, 0.3) });
    for (let k = 0, n = 2 + Math.floor(random() * 5); k < n; k++) {
      const [run, off, size] = [k * 0.026, between(random, -0.004, 0.004), between(random, 0.007, 0.02)];
      place.position.set(x + (alongX ? run : off), 0.0115, z + (alongX ? off : run));
      place.rotation.y = random() * 6.3;
      place.scale.set(size * 1.2, between(random, 0.006, 0.011), size);
      place.updateMatrix();
      spots.push(place.matrix.clone());
    }
  }
  const mounds = new THREE.InstancedMesh(cushion, moss(), spots.length);
  spots.forEach((matrix, i) => mounds.setMatrixAt(i, matrix));
  mounds.receiveShadow = true;
  mounds.name = 'mos';
  parent.add(mounds);
  // Sprieten waar tegels en vlonder ophouden, en tussen de struiken.
  const edge = (count: number, x0: number, x1: number, z0: number, z1: number, size: number) => {
    for (let i = 0; i < some(count); i++) tufts.push({ at: new THREE.Vector3(between(random, x0, x1), 0.004, between(random, z0, z1)), spin: random() * 6.3, size: size * between(random, 0.6, 1.2) });
  };
  edge(20, -5.9, 5.9, 9.95, 10.06, 0.45);
  edge(16, deck.minX, deck.maxX, deck.maxZ + 0.02, deck.maxZ + 0.08, 0.42);
  edge(8, deck.minX - 0.1, deck.minX - 0.03, deck.minZ + 0.1, deck.maxZ, 0.5);
  shrubs.forEach(({ x, z, r }) => edge(3, x + r * 0.7, x + r, z - r, z + r, 0.6));
  root.add(flat(plants('grasrand', tufts)));
}

/** Lichte stenen in het gras. Elke steen helt mee met de grond. */
function buildStones(root: THREE.Object3D): void {
  const random = randomFrom(71);
  const shapes = stones.map(({ x, z }) => {
    const shape = inMetres(flagstone(wornRect(stone.wide, stone.deep, random, isRich() ? 5 : 1, 0.006), 0.05, 0.009), 'flat', true);
    const slope = new THREE.Vector3(terrain(x - 0.2, z) - terrain(x + 0.2, z), 0.4, terrain(x, z - 0.2) - terrain(x, z + 0.2)).normalize();
    const light = between(random, 1.35, 1.6);
    const color = new THREE.Color(light, light * 0.97, light * 0.88);
    const dirt = color.clone().multiply(new THREE.Color(0.62, 0.66, 0.52));
    return toned(shape, (p) => color.clone().lerp(dirt, smoothstep(Math.max(Math.abs(p.x) * 2 / stone.wide, Math.abs(p.z) * 2 / stone.deep), 0.8, 1)))
      .rotateY(between(random, -0.05, 0.05)).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, slope)).translate(x, terrain(x, z) + 0.014, z);
  });
  flat(put(root, mergeGeometries(shapes), concrete())).name = 'loopstenen';
}
