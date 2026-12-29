import * as THREE from 'three';
import { race } from '../maps/race';
import { raceLayout } from '../maps/raceLayout';
import { archBanner, archTires, ladder, raceThings, ropeHeight, ropes, tire, tires, type RaceLook } from '../maps/raceThings';
import { shrub } from './bushes';
import { block, cord, piece, toned, varied } from './craft';
import { fence } from './fences';
import { scatter, type Spot } from './foliage';
import { hedgeBlock } from './hedge';
import { markLoose } from './loose';
import { drum } from './metric';
import { neighbourHouse } from './neighbours';
import { plants, type PlantKind } from './plants';
import { quality } from './quality';
import { plain, surface } from './surface';
import { contactShadow, seededRandom, TextBoard } from './textures';
import { buildThing, type Looks } from './things';
import { farTrees, tree, type FarTree, type TreeKind } from './trees';
import { pond } from './water';

const { terrain, bounds } = race;
const { pool, trampoline, house, hedge, thicket, thicketHeight, saplings, trees } = raceLayout;
const fine = () => quality().detail > 0.5;
const at = (x: number, z: number, lift = 0) => new THREE.Vector3(x, terrain(x, z) + lift, z);
const flat = <T extends THREE.Object3D>(object: T): T => {
  object.traverse((part) => { part.castShadow = false; });
  return object;
};
const leaves = (object: THREE.Object3D) => object.traverse((part) => part instanceof THREE.InstancedMesh && markLoose(part, 'leaves'));

const looks = (): Looks<RaceLook> => ({
  rubber: plain('#262728', 0.9), geel: surface('verfMetaal', { tint: '#f7c51e' }), zwart: plain('#17181a', 0.7),
  paal: surface('geverfdHout', { tint: '#f1ede2' }), plank: surface('houtLicht', { tint: '#e7d2ac' }), verf: surface('geverfdHout', { tint: '#c8352b' }),
  staal: surface('zink', { tint: '#e9edf0' }), klei: surface('terracotta'), zand: surface('zand', { tint: '#e8d3a6' }), kussen: surface('canvas', { tint: '#4f93b8' }),
  rood: plain('#d43c30', 0.45), blauw: plain('#2f76c4', 0.45), steen: surface('tegel'),
});

/** Alles uit raceThings, en wat daar te rond of te fijn voor is. */
export function buildObjects(root: THREE.Object3D): void {
  const own = looks();
  for (const thing of raceThings) if (thing.parts.some(({ hidden }) => !hidden)) root.add(buildThing(thing, own, terrain(thing.x, thing.z)));
  if (!quality().post) contactSpots(root);
  buildTires(root);
  buildRopes(root);
  buildBanner(root);
  fillPots(root);
  buildTrampoline(root);
  buildPool(root);
  const { x, z } = raceThings.find(({ name }) => name === 'bal')!;
  const ball = piece(root, toned(new THREE.SphereGeometry(0.17, 24, 16), (px, _y, pz) => new THREE.Color(Math.floor(((Math.atan2(px, pz) + Math.PI) / Math.PI) * 3) % 2 ? '#f4f1e8' : '#d6402f')), plain('#ffffff', 0.4, 0, { vertexColors: true }), [x, terrain(x, z) + 0.17, z]);
  ball.name = 'bal';
  ball.rotation.set(0.5, 0, 0.4);
}

/** Zonder nabewerking helpt een zachte vlek om de dingen op de grond te laten staan. */
function contactSpots(root: THREE.Object3D): void {
  const material = new THREE.MeshBasicMaterial({ map: contactShadow(), transparent: true, opacity: 0.4, depthWrite: false });
  for (const { x, z, turn = 0, shadow } of raceThings) {
    if (!shadow) continue;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(...shadow).rotateX(-Math.PI / 2), material);
    mesh.position.copy(at(x, z, 0.018));
    mesh.rotation.y = turn;
    root.add(mesh);
  }
}

function buildTires(root: THREE.Object3D): void {
  // Een doorsnede van een band: het loopvlak met groeven, en een ronde wang naar binnen toe.
  const { r, height } = tire;
  const outline = [[0.6, 0.12], [0.62, 0.05], [0.75, 0.01], [0.9, 0.02], [0.98, 0.1], [1, 0.25], [0.985, 0.3], [1, 0.35], [1, 0.47], [0.98, 0.5], [1, 0.53], [1, 0.65], [0.985, 0.7], [1, 0.75], [0.98, 0.9], [0.9, 0.98], [0.75, 0.99], [0.62, 0.95], [0.6, 0.88]];
  const shape = new THREE.LatheGeometry(outline.map(([out, up]) => new THREE.Vector2(out! * r, up! * height)), fine() ? 28 : 14);
  const colors = ['#2b2c2d', '#e9e5da', '#2b2c2d', '#c93a2e'].map((color) => new THREE.Color(color));
  const spots = [...tires, ...archTires.map((spot) => ({ ...spot, stack: 1 }))].flatMap(({ x, z, stack }, i): Spot[] =>
    Array.from({ length: stack }, (_, k): Spot => ({ at: at(x + k * 0.012, z, k * height), spin: i * 1.7 + k, tint: colors[(i + k) % 4]! })));
  const mesh = scatter(shape, plain('#ffffff', 0.92, 0, { side: THREE.DoubleSide }), spots);
  mesh.name = 'autoband';
  root.add(mesh);
}

const FLAGS = ['#e5483a', '#f6c52b', '#3f8fd2', '#4fa95a', '#f3efe4'].map((color) => new THREE.Color(color));

/** Touw van paaltje naar paaltje, met vlaggetjes eraan. */
function buildRopes(root: THREE.Object3D): void {
  const rope = surface('touw', { tint: '#e9d9b0' });
  const flags: Spot[] = [];
  for (const posts of ropes) {
    posts.slice(1).forEach((b, i) => {
      const a = posts[i]!;
      const long = Math.hypot(b.x - a.x, b.z - a.z);
      // Hier ontbreekt een paaltje.
      if (long > 2.6) return;
      const [from, to] = [at(a.x, a.z, ropeHeight), at(b.x, b.z, ropeHeight)];
      const spot = (share: number) => from.clone().lerp(to, share).add(new THREE.Vector3(0, -0.07 * 4 * share * (1 - share), 0));
      markLoose(piece(root, cord([0, 0.25, 0.5, 0.75, 1].map((share) => spot(share).toArray()), 0.009, { sides: 5, steps: 10 }), rope), 'cords').name = 'touw';
      const count = Math.round(long / 0.3);
      for (let k = 0; k < count; k++) flags.push({ at: spot((k + 0.5) / count), spin: Math.atan2(-(b.z - a.z), b.x - a.x), tint: FLAGS[flags.length % FLAGS.length]! });
    });
  }
  const pennant = new THREE.BufferGeometry();
  pennant.setAttribute('position', new THREE.Float32BufferAttribute([-0.075, 0, 0, 0, -0.17, 0.02, 0.075, 0, 0], 3));
  pennant.computeVertexNormals();
  const mesh = markLoose(scatter(pennant, plain('#ffffff', 0.8, 0, { side: THREE.DoubleSide }), flags), 'cords');
  mesh.name = 'vlaggetjes';
  root.add(mesh);
}

function buildBanner(root: THREE.Object3D): void {
  const { x, z, yaw, wide, tall, y } = archBanner;
  const text = new TextBoard(1024, Math.round((1024 * tall) / wide), '#c8352b', '#fff7e6');
  text.write([{ text: 'START  •  FINISH', size: 0.7 }]);
  const material = new THREE.MeshStandardMaterial({ map: text.texture, roughness: 0.8 });
  const banner = new THREE.Group();
  banner.name = 'finishboog';
  banner.position.copy(at(x, z));
  banner.rotation.y = yaw;
  for (const side of [0, Math.PI]) {
    const plane = piece(banner, new THREE.PlaneGeometry(wide, tall), material, [0, y, side ? -0.022 : 0.022]);
    plane.rotation.y = side;
    plane.castShadow = false;
  }
  root.add(banner);
}

function fillPots(root: THREE.Object3D): void {
  const pots = raceThings.filter(({ name }) => name === 'bloempot');
  const soil = scatter(new THREE.CircleGeometry(0.255, 20).rotateX(-Math.PI / 2), surface('aarde'), pots.map(({ x, z, size = 1 }) => ({ at: at(x, z, 0.35 * size), size })), false);
  soil.name = 'bloempot';
  root.add(soil);
  (['geranium', 'lavendel'] as const).forEach((kind, k) => root.add(flat(plants(kind, pots.filter((_, i) => i % 2 === k).flatMap(({ x, z, size = 1 }, i) =>
    Array.from({ length: 3 }, (__, n): Spot => ({ at: at(x + Math.sin(n * 2.1 + i) * 0.1 * size, z + Math.cos(n * 2.1 + i) * 0.1 * size, 0.34 * size), size: 0.85 * size, spin: n + i })))))));
}

/** Een net van dunne draden, als doorzichtig plaatje dat zich herhaalt. */
function netting(): THREE.Material {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(20, 22, 24, 0.16)';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = 'rgba(20, 22, 24, 0.85)';
  for (let i = 0; i < 64; i += 16) {
    ctx.fillRect(i, 0, 3, 64);
    ctx.fillRect(0, i, 64, 3);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(90, 14);
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, roughness: 0.9 });
}

function buildTrampoline(root: THREE.Object3D): void {
  const { x, z, r, low, mat, net } = trampoline;
  const group = new THREE.Group();
  group.name = 'trampoline';
  group.position.copy(at(x, z));
  root.add(group);
  const sides = fine() ? 48 : 28;
  const steel = surface('zink');
  const ring = (radius: number, y: number, thick: number, look: THREE.Material) => piece(group, new THREE.TorusGeometry(radius, thick, 8, sides).rotateX(Math.PI / 2), look, [0, y, 0]);
  ring(r - 0.03, mat - 0.06, 0.03, steel);
  // De mat, met daaromheen een blauwe rand over de veren.
  piece(group, new THREE.CylinderGeometry(r - 0.3, r - 0.3, 0.015, sides), plain('#1b1c1e', 0.85), [0, mat - 0.02, 0]);
  const pad = [[r - 0.32, 0], [r - 0.31, 0.025], [r - 0.27, 0.035], [r - 0.04, 0.035], [r, 0.02], [r + 0.01, -0.03]].map(([out, y]) => new THREE.Vector2(out, y));
  piece(group, new THREE.LatheGeometry(pad.reverse(), sides), plain('#2b62a8', 0.55, 0, { side: THREE.DoubleSide }), [0, mat, 0]);
  const foam = plain('#2b62a8', 0.7);
  for (let i = 0; i < 8; i++) {
    const angle = ((i + 0.5) * Math.PI) / 4;
    const [sin, cos] = [Math.sin(angle) * r, Math.cos(angle) * r];
    piece(group, drum(0.024, 0.024, mat - 0.05, 10), steel, [sin, (mat - 0.05) / 2, cos]);
    piece(group, drum(0.03, 0.03, net - low, 10), foam, [sin, (net + low) / 2, cos]);
  }
  ring(r, net - 0.02, 0.014, plain('#1b1c1e', 0.7));
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r - 0.02, r - 0.02, net - mat, sides, 1, true), netting());
  mesh.position.y = (net + mat) / 2;
  mesh.name = 'trampoline';
  group.add(mesh);
}

function buildPool(root: THREE.Object3D): void {
  const { minX, maxX, minZ, maxZ, rim: { wide, height }, level } = pool;
  const [x, z] = [(minX + maxX) / 2, (minZ + maxZ) / 2];
  const random = seededRandom(77);
  const stone = surface('tegel', { vertexColors: true, tint: '#fff6e6' });
  const blue = surface('wandtegel', { tint: '#6fc0d6' });
  const border = new THREE.Group();
  border.name = 'zwembadrand';
  root.add(border);
  // Lichte tegels bovenop de rand, met een blauwe binnenkant.
  const row = (long: number, turn: number, cx: number, cz: number) => {
    const side = new THREE.Group();
    side.name = 'zwembadrand';
    side.position.set(cx, 0, cz);
    side.rotation.y = turn;
    const count = Math.round(long / 0.5);
    const each = long / count;
    for (let i = 0; i < count; i++) piece(side, toned(block(each - 0.008, 0.045, wide + 0.02, 'flat', 0.01), varied(random, 0.07)), stone, [(i + 0.5) * each - long / 2, height - 0.022, 0]);
    piece(side, block(long, height - 0.04, wide - 0.03, 'flat', 0.002), surface('pleister', { tint: '#efe8da' }), [0, (height - 0.04) / 2, 0]);
    piece(side, block(long - 2 * wide, height - 0.05, 0.012, 'flat', 0.001), blue, [0, (height - 0.05) / 2, wide / 2 - 0.009]);
    border.add(side);
  };
  const [w, d] = [maxX - minX, maxZ - minZ];
  row(w + 2 * wide, 0, x, minZ - wide / 2);
  row(w + 2 * wide, Math.PI, x, maxZ + wide / 2);
  row(d, Math.PI / 2, minX - wide / 2, z);
  row(d, -Math.PI / 2, maxX + wide / 2, z);

  const water = pond({ shape: 'rect', width: w, depth: d, level, depthLook: 1.05, murk: 0.1, weed: 0, rim: false, tiles: true, seed: 9 });
  water.position.set(x, 0, z);
  root.add(water);

  const steps = new THREE.Group();
  steps.name = 'zwembadtrap';
  steps.position.set(ladder.x, 0, ladder.z);
  const chrome = plain('#dfe4e8', 0.2, 0.9);
  for (const side of [-1, 1]) {
    const px = (side * ladder.wide) / 2;
    piece(steps, cord([[px, height, 0.3], [px, 0.45, 0.31], [px, ladder.height - 0.03, 0.2], [px, ladder.height - 0.05, 0.02], [px, 0.42, -0.1], [px, 0.01, -0.12]], 0.019, { sides: 10, steps: 36 }), chrome);
  }
  for (const y of [0.05, 0.21]) piece(steps, block(ladder.wide, 0.025, 0.07, 'flat', 0.005), chrome, [0, y, -0.12]);
  root.add(steps);
  water.mirror(border, steps);
}

/** Bomen, struiken, de heg en alles wat langs de rand groeit. */
export function buildPlants(root: THREE.Object3D): void {
  const grow = (kind: TreeKind, x: number, z: number, size: number, seed: number, share: number, fruit = 0) => {
    const own = tree({ kind, seed, size, leaves: share, fruit });
    own.position.copy(at(x, z));
    own.rotation.y = seed * 1.9;
    root.add(own);
  };
  trees.forEach(({ kind, x, z, size }, i) => grow(kind, x, z, size, i, 0.4));
  saplings.forEach(({ kind, x, z, size }, i) => grow(kind, x, z, size, i + 7, 0.3, 14));

  const bushes = new THREE.Group();
  bushes.name = 'struikgewas';
  root.add(bushes);
  thicket.forEach(({ x, z, r }, i) => {
    // De zijtakjes en witte bloemen steken buiten de kern uit.
    const bush = shrub({ kind: 'struik', radius: r - 0.05, height: thicketHeight - 0.1 - (i % 3) * 0.25, bloom: i % 2 ? '#f4f0e2' : '#efe3c8', seed: i + 3, leaves: 0.1 });
    bush.traverse((part) => { if (part !== bush) part.name ||= 'struikgewas'; });
    bush.position.copy(at(x, z));
    bushes.add(bush);
  });

  const green = hedgeBlock({ width: hedge.width - 0.04, height: hedge.height - 0.02, depth: hedge.depth - 0.04, kind: 'beuk', leaves: 0.4, seed: 4 });
  leaves(green);
  green.position.copy(at(hedge.x, hedge.z));
  root.add(green);

  // Wat er vanzelf groeit langs de voet van de schutting.
  const random = seededRandom(91);
  const share = fine() ? 1 : 0.45;
  const strip = (kind: PlantKind, count: number, size: number, length: number, place: (along: number, out: number) => readonly [number, number]) =>
    root.add(flat(plants(kind, Array.from({ length: Math.ceil(count * share) }, (): Spot => ({ at: at(...place(random() * length, 0.06 + 0.2 * random() ** 2)), spin: random() * 6.3, size: size * (0.6 + 0.7 * random()) })))));
  const [w, d] = [bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ];
  for (const [kind, count, size] of [['grasrand', 34, 0.85], ['ondergroei', 9, 0.75]] as const) {
    strip(kind, count, size, w - 9, (along, out) => [bounds.minX + along, bounds.maxZ - out]);
    strip(kind, count, size, w - 10, (along, out) => [bounds.minX + along, bounds.minZ + out]);
    strip(kind, count, size, d, (along, out) => [bounds.minX + out, bounds.minZ + along]);
  }
  strip('vingerhoedskruid', 7, 0.9, 5, (along, out) => [6 + along, bounds.minZ + out + 0.15]);
  strip('lavendel', 12, 0.8, 4, (along, out) => [shedSide - out, 1.5 + along]);
}
const shedSide = raceLayout.shed.minX - 0.08;

/** Het huis met het oranje dak, de schuttingen, en alles wat je daar overheen ziet. */
export function buildSurroundings(root: THREE.Object3D): void {
  const home = neighbourHouse({ width: house.maxX - house.minX, depth: house.maxZ - house.minZ, eaves: house.eaves, rise: house.rise, brick: 'baksteenRood', roof: 'dakpanOranje', seed: 6 });
  home.position.set((house.minX + house.maxX) / 2, 0, (house.minZ + house.maxZ) / 2);
  root.add(home);

  const { minX, maxX, minZ, maxZ } = bounds;
  const [w, d] = [maxX - minX, maxZ - minZ];
  for (const [length, x, z, turn] of [[w, minX, minZ, 0], [d, minX, maxZ, Math.PI / 2], [d, maxX, minZ, -Math.PI / 2], [w, maxX, maxZ, Math.PI]] as const) {
    const panel = fence({ length, height: 1.8, tint: '#cdb899', seed: Math.round(x + z), board: fine() ? 0.19 : 0.3, posts: 2.2 });
    panel.position.set(x, 0, z);
    panel.rotation.y = turn;
    root.add(panel);
  }

  const houses = [[-14, -31, 0.05, 'dakpan'], [6, -33, -0.08, 'dakpanAntraciet'], [-37, 3, Math.PI / 2, 'dakpanOranje'], [-8, 33, Math.PI, 'dakpan'], [39, 6, -Math.PI / 2, 'dakpan']] as const;
  houses.slice(0, fine() ? 5 : 2).forEach(([x, z, turn, roof], i) => {
    const other = flat(neighbourHouse({ width: 10, depth: 7, eaves: 4.8, rise: 2.9, roof, upstairsOnly: true, seed: i + 11 }));
    other.position.set(x, 0, z);
    other.rotation.y = turn;
    root.add(other);
  });

  const random = seededRandom(17);
  const near: FarTree[] = [
    { kind: 'esdoorn', x: -9, z: -22.5, size: 1.5 }, { kind: 'linde', x: 1.5, z: -22, size: 1.5 }, { kind: 'berk', x: 8.5, z: -21, size: 1.3 }, { kind: 'linde', x: -25.5, z: -7, size: 1.5 },
    { kind: 'berk', x: -25, z: 8.5, size: 1.3 }, { kind: 'esdoorn', x: -16, z: 22.5, size: 1.4 }, { kind: 'linde', x: 12, z: 22.5, size: 1.5 }, { kind: 'esdoorn', x: 26, z: -2, size: 1.6 },
  ];
  const count = fine() ? 38 : 22;
  const far = Array.from({ length: count }, (_, i): FarTree => {
    const angle = (i / count) * Math.PI * 2 + (random() - 0.5) * 0.1;
    return { kind: i % 4 === 3 ? 'berk' : i % 2 ? 'linde' : 'esdoorn', x: Math.sin(angle) * (43 + 6 * random()), z: Math.cos(angle) * (38 + 6 * random()), size: 1.7 + 0.6 * random() };
  });
  root.add(farTrees(near, 240, false), farTrees(far, 90, false));
}
