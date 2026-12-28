import * as THREE from 'three';
import { sailLayout } from '../maps/sailLayout';
import { wallLamp } from './lamps';
import { drum, inMetres, slab } from './metric';
import { buildWindow, type WindowOptions } from './panes';
import { plain, surface } from './surface';
import { around, block, bluestone, flat, group, isRich, oldWood, paint, put, timber, toned, redBrick, zinc, type Hole } from './yard/kit';
import { tiledSlope } from './yard/house';
import { downpipe, gutter, soldiers } from './yard/sheds';
import { clayPot } from './yard/tools';

const { house, deck, pots } = sailLayout;
const { front, eaves, ridge, overhang, depth } = house;
/** Zo diep staan de kozijnen in de muur. */
const REVEAL = 0.09;
const WHITE = '#e9e7e0';
const DARK = '#3b4144';

type Opening = readonly [Hole, Partial<WindowOptions>];

/** Een muur met kozijnen erin. De voorkant is het vlak z = 0 van de groep, en x begint links op nul. */
function wall(face: THREE.Object3D, long: number, tall: number, openings: readonly Opening[], brick: THREE.Material, tone = 1): void {
  const holes = openings.map(([hole]) => hole);
  /** Vocht vanaf de grond en strepen onder de vensterbanken. */
  const stain = ({ x, y }: THREE.Vector3) => {
    const wet = THREE.MathUtils.clamp(1 - y / 0.5, 0, 1);
    const run = holes.some((hole) => hole.low > 0.5 && x > hole.left - 0.1 && x < hole.right + 0.1 && y < hole.low) ? 0.14 : 0;
    return tone * (1.02 - 0.26 * wet - run + 0.05 * Math.sin(x * 1.3) * Math.sin(y * 2.1 + x));
  };
  for (const { left, right, low, high } of around(long, tall, holes)) {
    const [columns, rows] = [Math.max(1, Math.round((right - left) / 0.6)), Math.max(1, Math.round((high - low) / 0.3))];
    const shape = new THREE.PlaneGeometry(right - left, high - low, columns, rows).translate((left + right) / 2, (low + high) / 2, 0);
    put(face, toned(inMetres(shape), stain), brick).castShadow = false;
  }
  for (const [hole, options] of openings) {
    for (const [x0, x1] of [[hole.left - 0.01, hole.left], [hole.right, hole.right + 0.01]] as const) put(face, toned(block(x0, x1, hole.low, hole.high, -0.17, -0.001), 0.82 * tone), brick);
    put(face, toned(block(hole.left, hole.right, hole.high, hole.high + 0.01, -0.17, -0.001), 0.6 * tone), brick);
    const [w, h] = [hole.right - hole.left, hole.high - hole.low];
    const frame = buildWindow({ width: w, height: h, color: WHITE, sash: DARK, sill: false, proud: 0.05, ...options });
    frame.position.set((hole.left + hole.right) / 2, (hole.low + hole.high) / 2, -REVEAL);
    face.add(frame);
    put(face, slab(w + 0.12, 0.05, REVEAL + 0.06, 'flat', 0.007), bluestone(), (hole.left + hole.right) / 2, hole.low - 0.022, -REVEAL / 2 + 0.025).rotation.x = 0.06;
  }
}

/** Een plek in de muur, met x vanaf het midden van de tuin. */
const opening = (from: number, x: number, w: number, low: number, high: number): Hole => ({ left: x - w / 2 - from, right: x + w / 2 - from, low, high });

/** Het huis van rode baksteen met een pannendak, en de lagere aanbouw ernaast. Je kunt er niet in. */
export function buildHouse(root: THREE.Object3D): void {
  mainHouse(root);
  annex(root);
  for (const { x, z, r } of pots) clayPot(group(root, 'pot', x, 0.018, z), 0, 0, 0, r / 0.0845);
}

function mainHouse(root: THREE.Object3D): void {
  const { minX, split, doors } = house;
  const long = split - minX;
  const face = group(root, 'huis', minX, 0, front);
  const brick = redBrick();
  const openings: readonly Opening[] = [
    // De schuifpui: twee grote ruiten met dunne lijsten.
    [opening(minX, doors.x, doors.width, deck.height + 0.03, doors.top), { columns: 2, color: DARK, style: 'woonkamer', seed: 4, curtains: 0.1, lit: true }],
    [opening(minX, -4.4, 1.5, 1, 2.32), { columns: 2, style: 'keuken', seed: 7, curtains: 0.12 }],
    [opening(minX, 3.05, 0.7, 1.35, 2.32), { style: 'keuken', seed: 9, curtains: 0.3 }],
    [opening(minX, -7.6, 1.2, 1, 2.32), { columns: 2, style: 'slaapkamer', seed: 6, curtains: 0.4 }],
  ];
  wall(face, long, eaves, openings, brick);
  put(face, toned(block(0, long, 0, eaves, -depth, -0.17), 1), brick);
  for (const [{ left, right, high }] of openings) soldiers(face, 'baksteenRood', (left + right) / 2, high, right - left + 0.2, 0.004);

  const lamp = wallLamp();
  lamp.position.set(house.lamp.x - minX, house.lamp.y, 0.002);
  face.add(lamp);
  roof(face, long);
  const pipe = -2.55 - minX;
  downpipe(face, pipe, eaves - 0.3, 0.02, overhang + 0.05);
}

/** Rode pannen, met een donker vlak met twee dakramen. */
function roof(face: THREE.Object3D, long: number): void {
  const half = depth / 2;
  const pitch = Math.atan2(ridge - eaves, half);
  const slope = (half + overhang) / Math.cos(pitch);
  const parent = group(face, 'dak');
  const trim = paint(WHITE);
  const tiles = surface('dakpan', { relief: 0.55, tint: '#dcb09a' });
  /** Een vlak dat op het dak ligt: x langs de goot, -z langs het dak omhoog vanaf de goot, y eruit. */
  const plane = group(parent, 'dak', 0, ridge - (half + overhang) * Math.tan(pitch) + 0.05, overhang);
  plane.rotation.x = pitch;
  flat(put(plane, tiledSlope(long + 0.3, slope), tiles, -0.15, 0.012, 0));
  put(plane, timber(long + 0.26, 0.05, slope, 'long'), oldWood(), long / 2, -0.03, -slope / 2 + 0.01);
  const gable = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(0, eaves), new THREE.Vector2(-depth, eaves), new THREE.Vector2(-half, ridge)]), { depth: long, bevelEnabled: false }).rotateY(-Math.PI / 2);
  put(parent, toned(inMetres(gable.translate(long, 0, 0)), 0.98), redBrick());
  const back = put(parent, inMetres(new THREE.PlaneGeometry(long + 0.3, slope)), tiles, long / 2, ridge - (half / 2) * Math.tan(pitch), -half - half / 2);
  back.rotation.set(Math.PI / 2 - pitch, Math.PI, 0, 'YXZ');

  // Het donkere vlak, met een loden rand.
  const dark = { middle: 0.2 - house.minX, wide: 6.6, low: 0.85, high: 4.75 };
  const lead = plain('#5d6266', 0.55, 0.35, { patches: 0.3 });
  const [tall, up] = [dark.high - dark.low, (dark.low + dark.high) / 2];
  put(plane, slab(dark.wide + 0.24, 0.05, tall + 0.24, 'flat', 0.01), lead, dark.middle, 0.075, -up);
  flat(put(plane, inMetres(new THREE.PlaneGeometry(dark.wide, tall).rotateX(-Math.PI / 2), 'flat'), surface('dakpanAntraciet', { tint: '#b9bcc4' }), dark.middle, 0.104, -up));
  for (const [x, seed] of [[-1.5, 21], [1.5, 24]] as const) {
    flat(put(plane, slab(1.16, 0.02, 1.56, 'flat', 0.004), lead, dark.middle + x, 0.112, -up));
    const light = buildWindow({ width: 0.96, height: 1.36, color: '#74787a', sill: false, proud: 0.05, style: 'slaapkamer', seed, curtains: 0.12 });
    light.rotation.x = -Math.PI / 2;
    light.position.set(dark.middle + x, 0.124, -up);
    plane.add(light);
  }

  // Boeiboord, goot, de planken onder het overstek en de windveren.
  const low = plane.position.y;
  put(parent, timber(long + 0.3, 0.18, 0.026, 'long', 0.004), trim, long / 2, low - 0.06, overhang - 0.03);
  put(parent, timber(long + 0.26, 0.02, overhang, 'long', 0.003), trim, long / 2, low - 0.14, overhang / 2 - 0.02);
  gutter(parent, long + 0.3, long / 2, low - 0.005, overhang + 0.055, 0.07);
  for (const end of [-0.13, long + 0.13]) put(plane, timber(0.03, 0.2, slope, 'long', 0.004), trim, end, -0.02, -slope / 2);
  // Nokvorsten.
  const caps = Math.round((long + 0.3) / 0.37);
  put(parent, slab(long + 0.2, 0.09, 0.2, 'flat', 0.02), plain('#7d776b', 1), long / 2, ridge + 0.07, -half);
  const cap = surface('dakpan', { relief: 0.15, side: THREE.DoubleSide, tint: '#dcb09a' });
  for (let i = 0; i < caps; i++) {
    const x = -0.15 + ((i + 0.5) * (long + 0.3)) / caps;
    flat(put(parent, drum(0.125, 0.14, 0.41, isRich() ? 14 : 6, true, Math.PI, Math.PI).rotateZ(Math.PI / 2 + 0.014).rotateX(Math.PI), cap, x, ridge + 0.1, -half));
  }
  // Schoorsteen.
  const [x, z] = [2.6, -half - 0.1];
  put(parent, toned(block(x - 0.4, x + 0.4, ridge - 0.7, ridge + 0.9, z - 0.3, z + 0.3), ({ y }) => 0.95 - 0.35 * THREE.MathUtils.clamp((y - ridge - 0.5) / 0.4, 0, 1)), redBrick());
  put(parent, toned(slab(0.94, 0.07, 0.74, 'flat', 0.01), 0.6), surface('tegel', { vertexColors: true }), x, ridge + 0.93, z);
  put(parent, drum(0.1, 0.12, 0.32, isRich() ? 18 : 8), surface('terracotta'), x, ridge + 1.12, z);
}

/** De aanbouw: licht pleisterwerk onder een plat, donker dak met witte randen. */
function annex(root: THREE.Object3D): void {
  const { split, maxX, annex: tall } = house;
  const long = maxX - split;
  const face = group(root, 'aanbouw', split, 0, front);
  const plaster = surface('pleister', { vertexColors: true, grime: 0.5, tint: '#d9d2c2' });
  wall(face, long, tall, [
    [opening(split, 4.72, 0.98, 0.1, 2.3), { bars: [1, 2], style: 'keuken', seed: 12, curtains: 0.2 }],
    [opening(split, 6.7, 1.5, 1, 2.3), { columns: 2, style: 'keuken', seed: 14, curtains: 0.25 }],
  ], plaster);
  put(face, toned(block(0.01, long, 0, tall, -depth + 1.2, -0.17), 1), plaster);
  const trim = paint(WHITE);
  const deep = depth - 1.2;
  put(face, inMetres(new THREE.PlaneGeometry(long, deep).rotateX(-Math.PI / 2)), surface('bitumen'), long / 2, tall + 0.03, -deep / 2);
  for (const z of [0.02, -deep]) put(face, timber(long + 0.06, 0.3, 0.05, 'long', 0.005), trim, long / 2, tall, z);
  for (const x of [0.02, long]) put(face, timber(0.05, 0.3, deep, 'long', 0.005), trim, x, tall, -deep / 2);
  put(face, slab(long + 0.12, 0.025, 0.12, 'flat', 0.004), zinc(), long / 2, tall + 0.16, 0.02);
  // Een lichtkoepel op het dak.
  put(face, timber(1.3, 0.22, 1.3, 'long', 0.005), trim, 2.3, tall + 0.12, -2.4);
  put(face, slab(1.16, 0.1, 1.16, 'flat', 0.045), plain('#d5dcdd', 0.2, 0, { patches: 0.05 }), 2.3, tall + 0.27, -2.4);
}
