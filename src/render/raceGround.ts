import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { race } from '../maps/race';
import { raceLayout } from '../maps/raceLayout';
import { hoses } from '../maps/raceThings';
import { nearestOn, spotAt, type TrackPoint } from '../maps/track';
import { block, cord, piece, toned, varied } from './craft';
import { Lawn } from './lawn';
import { areaOf, growsAround, type Area } from './lawnMap';
import { markLoose } from './loose';
import { plain, surface } from './surface';
import { closeMiddles, ORDER, softGround, softSurface } from './softGround';
import { seededRandom } from './textures';

/** De grond van de Racetuin: het gazon, de baan met zijn krijtlijnen, het zand, het pad en de plankenbrug. */

const { terrain, track, bounds, colliders } = race;
const { bridge, sandbox, drive, shed, saplings, trees, thicket, house } = raceLayout;
const short = track.shortcut!;
const SAND = { tint: '#f0dfba' };

/** Meters tot de rand van een rechthoek, positief erbinnen. */
const inside = ({ minX, maxX, minZ, maxZ }: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number) =>
  Math.min(x - minX, maxX - x, z - minZ, maxZ - z);
const roomOn = (line: readonly TrackPoint[], x: number, z: number) => {
  const { width, away } = nearestOn(line, x, z);
  return width / 2 - away;
};

/** Een strook die een lijn en de heuvels volgt. `from` en `to` zijn de meters links en rechts van het midden. */
function ribbon(line: readonly TrackPoint[], material: THREE.Material, { from, to, columns, lift, order, isGone, room = () => Infinity }: {
  from: (point: TrackPoint) => number; to: (point: TrackPoint) => number; columns: number; lift: number; order: number;
  /** Waar dit waar is, valt een gat. */
  isGone?: (x: number, z: number) => boolean;
  /** Meters tot andere grond, waar deze strook zacht in overgaat. */
  room?: (x: number, z: number) => number;
}): THREE.Mesh {
  const [position, uv, inward, index]: [number[], number[], number[], number[]] = [[], [], [], []];
  let last: { x: number; z: number; yaw: number } | null = null;
  line.forEach((point, i) => {
    const { yaw } = spotAt(line, point.at);
    // Halverwege de knik tussen twee stukjes, dan sluiten ze op elkaar aan.
    const heading = last ? Math.atan2(Math.sin(yaw) + Math.sin(last.yaw), Math.cos(yaw) + Math.cos(last.yaw)) : yaw;
    last = { x: point.x, z: point.z, yaw };
    const [left, right] = [from(point), to(point)];
    for (let c = 0; c <= columns; c++) {
      const aside = left + ((right - left) * c) / columns;
      const [x, z] = [point.x + Math.cos(heading) * aside, point.z - Math.sin(heading) * aside];
      position.push(x, terrain(x, z) + lift, z);
      uv.push(x, -z);
      inward.push(Math.min(aside - left, right - aside, room(x, z)));
      if (!i || !c || isGone?.(x, z)) continue;
      const b = i * (columns + 1) + c;
      const [a, d] = [b - 1, b - columns - 1];
      index.push(d - 1, b, a, d - 1, d, b);
    }
  });
  const shape = new THREE.BufferGeometry();
  for (const [name, values, size] of [['position', position, 3], ['uv', uv, 2], ['inward', inward, 1], ['color', new Array<number>(position.length).fill(1), 3]] as const) shape.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
  shape.setIndex(index);
  shape.computeVertexNormals();
  const mesh = new THREE.Mesh(shape, material);
  mesh.receiveShadow = true;
  mesh.renderOrder = order;
  return mesh;
}

/** Zo breed is een krijtlijn, en zo ver ligt hij binnen de rand. */
const CHALK = { wide: 0.1, in: 0.05 };

function buildTrackGround(parent: THREE.Object3D): void {
  const earth = softSurface('aarde', { soft: 0.12, wild: 0.2, tint: '#d9c19c' });
  const chalk = softSurface('stucwerk', { soft: 0.02, wild: 0.05 });
  const routes = [[track.line, short.line], [short.line, track.line]] as const;
  for (const [line, other] of routes) {
    const isMain = line === track.line;
    const dirt = ribbon(line, earth, {
      from: ({ width }) => -width / 2 - 0.08, to: ({ width }) => width / 2 + 0.08, columns: 10, lift: 0.011, order: ORDER + 0.01,
      isGone: (x, z) => !isMain && roomOn(other, x, z) > 0.2,
      room: (x, z) => 0.1 - inside(sandbox, x, z),
    });
    dirt.name = 'racebaan';
    parent.add(dirt);
    for (const side of [-1, 1]) {
      const edge = (off: number) => ({ width }: TrackPoint) => side * (width / 2 - CHALK.in) + off;
      const stripe = ribbon(line, chalk, {
        from: edge(-CHALK.wide / 2), to: edge(CHALK.wide / 2), columns: 2, lift: 0.02, order: ORDER + 0.02,
        isGone: (x, z) => roomOn(other, x, z) > 0.06 || inside({ ...bridge, minZ: bridge.z - 2, maxZ: bridge.z + 2 }, x, z) > 0,
      });
      stripe.name = 'krijtlijn';
      parent.add(stripe);
    }
  }
  // Een krijthoekje voor elk startvak.
  for (const { x, z, yaw } of track.slots) {
    const box = new THREE.Group();
    box.name = 'startvak';
    box.position.set(x, 0, z);
    box.rotation.y = yaw;
    const bar = (w: number, d: number, dx: number, dz: number) => {
      const shape = new THREE.PlaneGeometry(w, d, 1, 1).rotateX(-Math.PI / 2);
      const mesh = piece(box, shape, plain('#ece9df', 0.95), [dx, terrain(x, z) + 0.022, dz]);
      mesh.castShadow = false;
    };
    bar(0.66, 0.05, 0, -0.5);
    for (const side of [-1, 1]) bar(0.05, 0.42, side * 0.31, -0.31);
    parent.add(box);
  }
}

/** Een zwart-wit geblokte streep. */
function finishLine(parent: THREE.Object3D): void {
  const { x, z, yaw, width } = track.checkpoints[0]!;
  const size = 0.2;
  const across = Math.round(width / size);
  const squares = Array.from({ length: across * 3 }, (_, i) => {
    const [column, row] = [i % across, Math.floor(i / across)];
    const tone = (column + row) % 2 ? 0.06 : 0.92;
    return toned(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2).translate((column + 0.5) * size - width / 2, 0, (row - 1) * size), new THREE.Color(tone, tone, tone));
  });
  const line = piece(parent, mergeGeometries(squares), plain('#ffffff', 0.9, 0, { vertexColors: true }), [x, terrain(x, z) + 0.024, z]);
  line.rotation.y = yaw;
  line.castShadow = false;
  line.name = 'finishstreep';
}

/** Planken over het heuveltje, elk een beetje anders. */
function buildBridge(root: THREE.Object3D): void {
  const random = seededRandom(31);
  const { minX, maxX, z } = bridge;
  const count = Math.round((maxX - minX) / 0.15);
  const each = (maxX - minX) / count;
  const planks = Array.from({ length: count }, (_, i) => {
    const x = minX + (i + 0.5) * each;
    const slope = Math.atan2(terrain(x + 0.05, z) - terrain(x - 0.05, z), 0.1);
    return toned(block(3.24 + random() * 0.06, 0.03, each - 0.008, 'long', 0.004).rotateY(Math.PI / 2), varied(random, 0.2))
      .rotateZ(slope).translate(x, terrain(x, z) + 0.011, z + (random() - 0.5) * 0.04);
  });
  piece(root, mergeGeometries(planks), surface('hout', { vertexColors: true, tint: '#e2c79c' })).name = 'plankenbrug';
}

export function buildGround(root: THREE.Object3D): void {
  // Zachte randen mengen met het gazon en mogen daarom niet met andere dingen samengevoegd worden.
  const soil = new THREE.Group();
  soil.userData.apart = true;
  root.add(soil);
  const bumps = (x: number, z: number) => Math.sin(x * 5.3 + z * 1.7) * Math.sin(z * 4.1 - x);
  soil.add(softGround('zand', { ...sandbox, step: 0.12, terrain, inward: (x, z) => inside(sandbox, x, z) + 0.1, lift: (x, z) => 0.014 + 0.005 * bumps(x, z) }, { ...SAND, soft: 0.05, wild: 0.08 }));
  soil.add(softGround('schelpenpad', { ...drive, step: 0.25, terrain, inward: (x, z) => Math.min(x - drive.minX, drive.maxX - x, z - drive.minZ + 0.3), lift: () => 0.007 }, { soft: 0.12, wild: 0.26, tint: '#efe6d3' }));
  buildTrackGround(soil);
  closeMiddles(soil);
  finishLine(root);
  buildBridge(root);

  // Een terras van tegels voor het huis.
  const patio = { minX: house.minX, maxX: bounds.maxX, minZ: house.maxZ - 0.1, maxZ: house.maxZ + 0.95 };
  const [wide, deep] = [patio.maxX - patio.minX, patio.maxZ - patio.minZ];
  const tiles = new THREE.PlaneGeometry(wide, deep).rotateX(-Math.PI / 2);
  const { uv } = tiles.attributes;
  for (let i = 0; i < uv!.count; i++) uv!.setXY(i, uv!.getX(i) * wide, uv!.getY(i) * deep);
  piece(root, tiles, surface('tegel'), [(patio.minX + patio.maxX) / 2, 0.016, (patio.minZ + patio.maxZ) / 2]).castShadow = false;

  const thin = (line: readonly TrackPoint[]): Area => ({ kind: 'line', points: line.filter((_, i) => i % 2 === 0 || i === line.length - 1), width: line[0]!.width - 0.02 });
  const shade = (x: number, z: number, r: number) => ({ area: { kind: 'circle' as const, x, z, r }, density: 0.6, height: 0.05, soft: r });
  root.add(new Lawn({
    bounds, terrain,
    bare: [thin(track.line), thin(short.line), areaOf(sandbox), areaOf(drive, -0.05), areaOf(patio), areaOf(shed)],
    obstacles: colliders.filter(growsAround),
    patches: [
      ...trees.map(({ x, z, size }) => shade(x, z, 0.8 * size)), ...saplings.map(({ x, z }) => shade(x, z, 0.5)), ...thicket.map(({ x, z, r }) => shade(x, z, r + 0.4)),
      // In de hoeken komt de maaier niet vaak.
      { area: areaOf({ minX: 6.6, maxX: 12, minZ: bounds.minZ, maxZ: -13 }), height: 0.06, dryness: 0.3, soft: 1.4 },
      { area: areaOf({ minX: bounds.minX, maxX: -20.7, minZ: 4, maxZ: 12 }), height: 0.055, soft: 0.8 },
    ],
    flora: { trees: trees.map(({ x, z, size }) => ({ x, z, size })), leaves: 0.4, clover: 0.05, daisies: 0.05 },
    seed: 37,
  }));

  for (const { from, to, side } of hoses) {
    const long = (to - from + track.length) % track.length;
    const points = Array.from({ length: Math.ceil(long / 0.4) }, (_, i) => {
      const at = (from + i * 0.4) % track.length;
      const { width } = spotAt(track.line, at);
      const { x, z } = spotAt(track.line, at, side * (width / 2 + 0.1 + 0.025 * Math.sin(i * 1.3)));
      return [x, terrain(x, z) + 0.017, z] as const;
    });
    const hose = markLoose(piece(root, cord(points, 0.017, { sides: 6, steps: points.length * 3 }), surface('verfMetaal', { tint: '#2f8f4a', rough: 1.1 })), 'cords');
    hose.name = 'tuinslang';
    hose.castShadow = false;
  }
}
