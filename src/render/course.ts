import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { floorOf, obstacleOf, type Course, type Kind, type Obstacle } from '../maps/course';
import type { GameMap } from '../maps/types';
import { cord, softBlock } from './craft';
import { board, craft, lathe, screwHead, shaded, stand, type Craft } from './joinery';
import { markLoose } from './loose';
import { flagstone, wornRect } from './masonry';
import { drum, inMetres, slab } from './metric';
import { mossy } from './moss';
import { PALETTE } from './palette';
import { quality } from './quality';
import { rubble, stump } from './roughen';
import { plain, surface } from './surface';
import { contactShadow, seededRandom } from './textures';

/**
 * De spullen van een parkourbaan. Plek en maten komen uit src/maps/course.ts en de baan zelf; hier staat hoe elk ding eruitziet.
 * De bovenkant is altijd vlak en precies zo hoog als de botsvorm, zodat een dier er netjes op staat.
 */

const { lerp } = THREE.MathUtils;
const twice = [-1, 1] as const;
/** Zo diep steekt alles in de grond, want op glooiend gras staat één kant anders los. */
const SUNK = 0.06;

const looks = () => ({
  board: surface('houtOud', { tint: '#d3c4ab', vertexColors: true, grime: 0.3 }),
  dark: surface('houtOud', { tint: '#8b7d6b', vertexColors: true, grime: 0.4 }),
  fresh: surface('hout', { tint: '#cdb491', vertexColors: true, grime: 0.25 }),
  painted: surface('geverfdHout', { tint: '#7f9a86', grime: 0.35 }),
  white: surface('geverfdHout', { tint: '#ece6d8', grime: 0.35 }),
  terracotta: surface('terracotta', { vertexColors: true, grime: 0.35 }),
  zinc: surface('zink', { tint: '#aab1b1', grime: 0.4 }),
  soil: surface('aarde'),
  stone: mossy('natuursteen', 0.2, { vertexColors: true, grime: 0.5 }),
  tile: surface('beton', { vertexColors: true, grime: 0.3 }),
  roof: surface('bitumen'),
  black: plain('#17130f', 1),
});
type Looks = ReturnType<typeof looks>;
interface Made extends Craft { o: Obstacle; random: () => number; between: (from: number, to: number) => number; look: Looks }
type Shape = THREE.BufferGeometry;

const joined = (parts: readonly Shape[]) => mergeGeometries(parts.map((part) => (part.index ? part.toNonIndexed() : part)));

/** Een blad van losse planken. De planken lopen over de lengte (x), hun bovenkant ligt op `h`. */
function boards({ random, between }: Made, w: number, d: number, h: number, thick: number, wide = 0.12): Shape[] {
  const count = Math.max(1, Math.round(d / wide));
  return Array.from({ length: count }, (_, i) => board(d > 0 ? w - random() * 0.008 : w, thick, d / count - 0.005, random, 0.24)
    .rotateX(between(-0.003, 0.003)).translate(0, h - thick / 2 - random() * 0.002, ((i + 0.5) / count - 0.5) * d));
}

/** Vier poten, van onder de grond tot `top`. */
const legs = ({ random }: Made, w: number, d: number, inset: number, thick: number, top: number): Shape[] =>
  twice.flatMap((a) => twice.map((b) => board(thick, top + SUNK, thick, random, 0.2).translate(a * (w / 2 - inset), (top - SUNK) / 2, b * (d / 2 - inset))));

/** Een dichte kist van planken met hoekposten. Van binnen is hij donker. */
function chest(made: Made, { w, d, h }: Pick<Obstacle, 'w' | 'd' | 'h'>, wall: THREE.Material, post: THREE.Material, gap = 0.006, row = 0.13): void {
  const { add, random } = made;
  const rows = Math.max(2, Math.round(h / row));
  const each = h / rows;
  const planks: Shape[] = [];
  for (let i = 0; i < rows; i++) for (const side of twice) {
    planks.push(board(w - 0.02, each - gap, 0.02, random, 0.22).translate(0, (i + 0.5) * each, side * (d / 2 - 0.012)));
    planks.push(board(0.02, each - gap, d - 0.045, random, 0.22).translate(side * (w / 2 - 0.012), (i + 0.5) * each, 0));
  }
  add(joined(planks), wall);
  add(joined(legs(made, w, d, 0.022, 0.045, h - 0.002)), post);
  add(slab(w - 0.06, h - 0.03, d - 0.06), made.look.black, 0, (h - 0.03) / 2, 0);
}

function sack({ add, o: { w, d, h }, random }: Made): void {
  const plastic = [plain('#4f7a45', 0.45, 0, { patches: 0.2 }), plain('#d8d3c2', 0.45, 0, { patches: 0.2 })];
  const each = h / 2;
  for (const i of [0, 1]) {
    const bag = softBlock([w, each + 0.01, d], [14, 4, 10], each * 0.45, (p) => {
      p.x += Math.sin(p.z * 23 + i) * 0.006;
      if (p.y < each * 0.3) p.y += Math.sin(p.x * 17 + p.z * 11 + i * 2) * 0.005;
    });
    add(bag, plastic[0]!, 0, (i + 0.5) * each - 0.003, 0).rotation.y = (random() - 0.5) * 0.06;
    // Een lichte baan waar de naam van de potgrond op staat.
    add(softBlock([w * 0.42, each + 0.014, d + 0.006], [6, 4, 10], each * 0.45), plastic[1]!, 0, (i + 0.5) * each - 0.004, 0);
  }
}

/** Veilingkisten op elkaar. */
function crates({ add, o: { w, d, h }, random, between, look }: Made): void {
  const count = Math.max(1, Math.round(h / 0.4));
  const tall = h / count;
  const [slats, posts]: [Shape[], Shape[]] = [[], []];
  for (let i = 0; i < count; i++) {
    const [x, z] = [between(-0.008, 0.008), between(-0.008, 0.008)];
    const at = (geometry: Shape) => geometry.translate(x, i * tall, z);
    for (const share of [0.2, 0.52, 0.84]) for (const side of twice) {
      slats.push(at(board(w - 0.02, tall * 0.26, 0.012, random, 0.25, 0.003).translate(0, tall * share, side * (d / 2 - 0.014))));
      slats.push(at(board(0.012, tall * 0.26, d - 0.045, random, 0.25, 0.003).translate(side * (w / 2 - 0.014), tall * share, 0)));
    }
    for (const a of twice) for (const b of twice) posts.push(at(board(0.035, tall - 0.004, 0.035, random, 0.2, 0.004).translate(a * (w / 2 - 0.034), tall / 2, b * (d / 2 - 0.034))));
    // Ze staan op hun kop: de bodem ligt boven.
    for (let k = 0; k < 4; k++) slats.push(at(board(w - 0.02, 0.014, d / 4 - 0.008, random, 0.25, 0.003).translate(0, tall - 0.007, ((k + 0.5) / 4 - 0.5) * (d - 0.02))));
  }
  add(joined(slats), look.board);
  add(joined(posts), look.dark);
  add(slab(w - 0.07, h - 0.04, d - 0.07), look.black, 0, (h - 0.04) / 2, 0);
}

function table(made: Made): void {
  const { add, o: { w, d, h, kind }, random, look } = made;
  add(joined(boards(made, w, d, h, 0.032)), kind === 'tuintafel' ? look.fresh : look.board);
  const under = [
    ...legs(made, w, d, 0.06, 0.065, h - 0.034),
    ...twice.map((side) => board(w - 0.14, 0.06, 0.024, random).translate(0, h - 0.064, side * (d / 2 - 0.06))),
    ...twice.map((side) => board(0.024, 0.06, d - 0.14, random).translate(side * (w / 2 - 0.06), h - 0.064, 0)),
  ];
  add(joined(under), kind === 'tuintafel' ? look.fresh : look.dark);
}

/** Een tonnetje van duigen met zinken hoepels en een deksel van planken. */
function barrel({ add, o: { w, h }, random, look }: Made): void {
  const r = w / 2;
  const belly = (t: number) => r * (0.93 + 0.1 * Math.sin(t * Math.PI));
  const count = quality().tier === 'laag' ? 12 : 20;
  const staves = Array.from({ length: count }, (_, i) => {
    const shape = new THREE.PlaneGeometry(1, 1, 2, 8);
    const { position } = shape.attributes;
    for (let k = 0; k < position!.count; k++) {
      const [u, t] = [position!.getX(k) * 2, position!.getY(k) + 0.5];
      const [angle, far] = [(u * Math.PI) / count, belly(t) - 0.005 * Math.abs(u) ** 6];
      position!.setXYZ(k, Math.sin(angle) * far, lerp(-SUNK, h - 0.03, t), Math.cos(angle) * far);
    }
    shape.computeVertexNormals();
    const tone = new THREE.Color().setScalar(0.8 + 0.25 * random());
    return shaded(inMetres(shape, 'up').rotateY((i / count) * Math.PI * 2), () => tone);
  });
  add(mergeGeometries(staves), look.dark);
  for (const t of [0.1, 0.27, 0.73, 0.9]) {
    const y = t * h;
    add(lathe([[belly(t) - 0.004, y - 0.022], [belly(t) + 0.004, y - 0.02], [belly(t) + 0.004, y + 0.02], [belly(t) - 0.004, y + 0.022]], 36), look.zinc);
  }
  add(joined(roundBoards(r * 0.985, h, 0.032, 5, random)), look.board);
}

/** Een rond blad, gezaagd uit planken. */
function roundBoards(r: number, h: number, thick: number, count: number, random: () => number): Shape[] {
  return Array.from({ length: count }, (_, i) => {
    const [from, to] = [lerp(-r, r, i / count) + 0.002, lerp(-r, r, (i + 1) / count) - 0.002];
    const side = (z: number) => Math.sqrt(Math.max(0, r * r - z * z)) + 0.001;
    const zs = Array.from({ length: 6 }, (_, k) => lerp(from, to, k / 5));
    const plank = flagstone([...zs.map((z) => [-side(z), z] as const), ...zs.reverse().map((z) => [side(z), z] as const)], thick, 0.004, true);
    const tone = new THREE.Color().setScalar(0.8 + 0.24 * random());
    return shaded(inMetres(plank, 'long').translate(0, h - random() * 0.002, 0), () => tone);
  });
}

/** Een stapel tegels op een pallet. */
function tiles(made: Made): void {
  const { add, o: { w, d, h }, random, between, look } = made;
  const foot = 0.12;
  add(joined([
    ...[-1, 0, 1].map((x) => board(0.09, 0.08 + SUNK, d - 0.02, random).translate(x * (w / 2 - 0.06), 0.04 - SUNK / 2, 0)),
    ...boards(made, w, d, foot, 0.022, 0.1),
  ]), look.dark);
  const rows = Math.round((h - foot) / 0.055);
  const thick = (h - foot) / rows;
  const stones: Shape[] = [];
  for (let row = 0; row < rows; row++) for (const x of twice) for (const z of twice) {
    const top = row === rows - 1;
    const tile = flagstone(wornRect(w / 2 - 0.012, d / 2 - 0.012, random, 2, 0.003), thick - 0.004, 0.005, true);
    const tone = new THREE.Color('#c9c5ba').multiplyScalar(between(0.78, 1.08));
    stones.push(shaded(inMetres(tile, 'flat', true).rotateY(top ? 0 : between(-0.03, 0.03)).translate(x * (w / 4), foot + (row + 1) * thick, z * (d / 4)), () => tone));
  }
  add(joined(stones), look.tile);
}

/** Een bak vol aarde op hoge poten, waar je sla in kweekt. Er ligt een plank overheen. */
function raisedBed(made: Made): void {
  const { add, o: { w, d, h }, random, look } = made;
  const planks = [0, 1].flatMap((i) => twice.flatMap((side) => [
    board(w - 0.02, 0.13, 0.022, random, 0.22).translate(0, h - 0.1 - i * 0.135, side * (d / 2 - 0.013)),
    board(0.022, 0.13, d - 0.05, random, 0.22).translate(side * (w / 2 - 0.013), h - 0.1 - i * 0.135, 0),
  ]));
  add(joined(planks), look.board);
  add(joined(legs(made, w, d, 0.05, 0.065, h - 0.034)), look.dark);
  add(joined(boards(made, w, d, h, 0.03, 0.15)), look.fresh);
  add(slab(w - 0.06, 0.2, d - 0.06), look.soil, 0, h - 0.18, 0);
}

/** Een grote bloempot op zijn kop. Zo is de bodem een vlakke plek om op te staan. */
function pot({ add, o: { w, h }, random, look }: Made): void {
  const r = w / 2;
  const tone = new THREE.Color().setScalar(0.88 + 0.2 * random());
  const lime = new THREE.Color('#e9ddd0');
  const shape = lathe([
    [r * 1.1, -SUNK], [r * 1.13, 0.01], [r * 1.13, 0.1], [r * 1.1, 0.115], [r * 1.05, 0.12], [r * 0.98, h - 0.02], [r * 0.955, h - 0.004], [r * 0.93, h], [r * 0.13, h], [r * 0.11, h - 0.02],
  ], quality().tier === 'laag' ? 24 : 48);
  add(shaded(shape, (x, y, z) => tone.clone().lerp(lime, 0.25 + 0.25 * Math.sin(x * 9 + y * 7 + Math.sin(z * 11)))), look.terracotta);
  add(new THREE.CircleGeometry(r * 0.13, 16).rotateX(-Math.PI / 2), look.black, 0, h - 0.02, 0);
}

function log({ add, o: { w, h, x }, random }: Made): void {
  const shape = stump({ top: w / 2, bottom: w / 2 + 0.01, height: h, seed: Math.round(x * 7 + random() * 9), sides: 44 });
  add(shape.bark, mossy('schors', 0.25));
  add(shape.cut, surface('kopshout'), 0, 0.002, 0);
}

/** Een rondhouten paal met een licht gezaagde kop. */
function post({ add, o: { w, h }, random, look }: Made): void {
  const r = w / 2;
  const tone = new THREE.Color('#d8c3a0').multiplyScalar(0.9 + random() * 0.2);
  add(shaded(inMetres(drum(r * 0.99, r, h + SUNK - 0.012, 24, true), 'up'), () => tone), look.board, 0, (h - 0.012 - SUNK) / 2, 0);
  add(lathe([[r * 0.99, h - 0.012], [r * 0.95, h - 0.002], [r * 0.9, h - 0.001]], 24), surface('kopshout'));
  add(inMetres(new THREE.CircleGeometry(r * 0.905, 24).rotateX(-Math.PI / 2)), surface('kopshout'), 0, h, 0);
}

function stool(made: Made): void {
  const { add, o: { w, h }, random, look } = made;
  const r = w / 2;
  const spread = (y: number) => lerp(r * 0.95, r * 0.6, y / h);
  const sticks: Shape[] = [];
  for (let i = 0; i < 4; i++) {
    const angle = (i + 0.5) * (Math.PI / 2);
    const leg = drum(0.018, 0.018, h, 12).applyMatrix4(new THREE.Matrix4().makeShear(0, 0, (spread(h) - spread(0)) / h, 0, 0, 0));
    sticks.push(leg.translate((spread(0) + spread(h)) / 2, h / 2 - 0.02, 0).rotateY(angle));
  }
  add(joined(sticks), look.white);
  for (const share of [0.3, 0.62]) add(new THREE.TorusGeometry(spread(share * h), 0.008, 8, 32).rotateX(Math.PI / 2), look.zinc, 0, share * h, 0);
  add(joined(roundBoards(r, h, 0.034, 4, random)), look.white);
}

function roundTable({ add, o: { w, h }, random, look }: Made): void {
  const r = w / 2;
  add(lathe([[0, -0.03], [r * 0.45, -0.03], [r * 0.45, 0.004], [r * 0.3, 0.014], [0.05, 0.02], [0.04, 0.1], [0.036, h - 0.18], [0.06, h - 0.1], [0.12, h - 0.045]], 32), surface('gietijzer'));
  add(joined(roundBoards(r - 0.012, h, 0.03, 8, random)), look.fresh);
  add(new THREE.TorusGeometry(r - 0.006, 0.011, 8, 48).scale(1, 1, 1.4).rotateX(Math.PI / 2), surface('gietijzer'), 0, h - 0.02, 0);
}

/** Een steigerplank op twee schragen. */
function plank(made: Made): void {
  const { add, o: { w, d, h }, random, look } = made;
  add(board(w, 0.045, d, random, 0.1), look.fresh, 0, h - 0.0225, 0);
  const wide = Math.max(d, 0.36);
  const wood: Shape[] = [];
  for (const side of twice) {
    const x = side * (w / 2 - 0.3);
    wood.push(board(0.07, 0.06, wide, random).translate(x, h - 0.078, 0));
    for (const a of twice) for (const b of twice) {
      const lean = new THREE.Matrix4().makeShear(-a * 0.11, 0, 0, 0, 0, 0);
      wood.push(board(0.045, h - 0.05 + SUNK, 0.04, random).applyMatrix4(lean).translate(x + a * 0.075, (h - 0.05 - SUNK) / 2, b * (wide / 2 - 0.03)));
    }
    for (const b of twice) wood.push(board(0.22, 0.05, 0.022, random).translate(x, h * 0.35, b * (wide / 2 - 0.03)));
  }
  add(joined(wood), look.dark);
}

function beam({ add, o: { w, d, h }, random, look }: Made): void {
  add(board(w, 0.12, d, random, 0.1, 0.012), look.fresh, 0, h - 0.06, 0);
  const posts = twice.flatMap((side) => [
    board(0.12, h - 0.12 + SUNK, 0.12, random).translate(side * (w / 2 - 0.08), (h - 0.12 - SUNK) / 2, 0),
    // Een schuine schoor, zodat hij niet wiebelt.
    board(0.05, 0.3, 0.05, random).rotateZ(side * 0.785).translate(side * (w / 2 - 0.2), h - 0.2, 0),
  ]);
  add(joined(posts), look.dark);
}

function barrow({ add, o: { w, d, h }, look, random }: Made): void {
  const [low, wall] = [h * 0.42, 0.02];
  // De bak loopt naar onderen smal toe, en zit tot de rand vol aarde.
  const tray = new THREE.BoxGeometry(w - 0.02, h - low, d - 0.02, 1, 1, 1);
  const { position } = tray.attributes;
  for (let i = 0; i < position!.count; i++) if (position!.getY(i) < 0) position!.setXYZ(i, position!.getX(i) * 0.68 + 0.04, position!.getY(i), position!.getZ(i) * 0.66);
  tray.computeVertexNormals();
  add(inMetres(tray), surface('verfMetaal', { tint: '#4f7f5c', grime: 0.4 }), 0, (h + low) / 2 - 0.012, 0);
  const rim = twice.flatMap((s) => [slab(w, wall, wall).translate(0, h - 0.012, s * (d / 2 - 0.01)), slab(wall, wall, d).translate(s * (w / 2 - 0.01), h - 0.012, 0)]);
  add(joined(rim), look.zinc);
  add(inMetres(new THREE.PlaneGeometry(w - 0.04, d - 0.04).rotateX(-Math.PI / 2)), look.soil, 0, h - 0.006, 0);
  const steel = plain('#33383a', 0.5, 0.6);
  for (const s of twice) {
    const z = s * (d / 2 - 0.05);
    add(cord([[-w / 2 + 0.14, 0.2, s * 0.05], [-0.1, low - 0.02, s * 0.16], [w / 2 - 0.05, h - 0.12, z], [w / 2 + 0.2, h - 0.035, z], [w / 2 + 0.4, h - 0.03, z]], 0.016, { sides: 8 }), steel);
    add(drum(0.024, 0.024, 0.13, 12).rotateZ(Math.PI / 2), plain('#1d1d1d', 0.9), w / 2 + 0.35, h - 0.031, z);
    add(board(0.03, low + SUNK, 0.03, random), look.dark, w / 2 - 0.18, (low - SUNK) / 2, s * (d / 2 - 0.12));
  }
  add(new THREE.TorusGeometry(0.15, 0.045, 10, 28), plain('#1b1b1b', 0.95), -w / 2 + 0.2, 0.19, 0);
  add(drum(0.11, 0.11, 0.03, 20).rotateX(Math.PI / 2), look.zinc, -w / 2 + 0.2, 0.19, 0);
}

/** Een hoge bak voor planten, met een vlak deksel van tuinplanken zolang er niets in groeit. */
function planter(made: Made): void {
  const { add, o: { w, d, h }, look } = made;
  chest(made, { w: w - 0.03, d: d - 0.03, h: h - 0.03 }, look.board, look.dark);
  add(joined(boards(made, w, d, h, 0.03, 0.14)), look.board);
}

function wall({ add, o: { w, d, h }, random, between, look }: Made): void {
  const rocks: Shape[] = [];
  const tones = ['#a9a294', '#8d8778', '#b7ab95', '#777468'];
  const rows = Math.round((h - 0.05) / 0.12);
  const tall = (h - 0.05) / rows;
  const lay = (long: number, high: number, x: number, y: number) => {
    const tone = new THREE.Color(tones[Math.floor(random() * tones.length)]!).multiplyScalar(between(1.1, 1.45));
    rocks.push(shaded(rubble(long + 0.006, high + 0.006, d - 0.02, random).rotateY(between(-0.02, 0.02)).translate(x, y, 0), () => tone));
  };
  for (let row = 0; row < rows; row++) for (let x = -w / 2; x < w / 2 - 0.01;) {
    const rest = w / 2 - x;
    const long = rest < 0.3 ? rest : between(0.15, 0.3);
    lay(long, tall, x + long / 2, (row + 0.5) * tall);
    x += long;
  }
  add(joined(rocks), look.stone);
  const count = Math.round(w / 0.4);
  add(joined(Array.from({ length: count }, (_, i) => {
    const tone = new THREE.Color('#d6d2c6').multiplyScalar(between(0.85, 1.05));
    return shaded(inMetres(flagstone(wornRect(w / count - 0.004, d, random, 3, 0.003), 0.05, 0.008, true), 'flat', true).translate(((i + 0.5) / count - 0.5) * w, h, 0), () => tone);
  })), look.tile);
}

function bin({ add, o: { w, d, h } }: Made): void {
  const [grey, lid] = [plain('#3d4443', 0.6, 0, { grime: 0.4, patches: 0.2 }), plain('#3f6b45', 0.55, 0, { patches: 0.2 })];
  const body = new THREE.BoxGeometry(w - 0.02, h - 0.05, d - 0.04);
  const { position } = body.attributes;
  for (let i = 0; i < position!.count; i++) if (position!.getY(i) < 0) position!.setXYZ(i, position!.getX(i) * 0.86, position!.getY(i), position!.getZ(i) * 0.84);
  body.computeVertexNormals();
  add(inMetres(body), grey, 0, (h - 0.05) / 2, 0);
  add(slab(w, 0.05, d, 'flat', 0.014), lid, 0, h - 0.025, 0);
  add(slab(w - 0.04, 0.035, d - 0.02, 'flat', 0.01), grey, 0, h - 0.07, 0);
  add(drum(0.014, 0.014, w - 0.12, 12).rotateZ(Math.PI / 2), grey, 0, h - 0.08, d / 2 + 0.03);
  for (const s of twice) {
    add(slab(0.03, 0.03, 0.05), grey, s * (w / 2 - 0.08), h - 0.08, d / 2);
    add(drum(0.09, 0.09, 0.045, 20).rotateZ(Math.PI / 2), plain('#1b1b1b', 0.9), s * (w / 2 - 0.05), 0.085, d / 2 - 0.07);
  }
}

function cushionBox(made: Made): void {
  const { add, o: { w, d, h }, look } = made;
  chest(made, { w: w - 0.04, d: d - 0.04, h: h - 0.035 }, look.painted, look.painted, 0.004);
  add(joined(boards(made, w, d, h, 0.035, 0.15)), look.painted);
  add(slab(0.09, 0.07, 0.012, 'flat', 0.004), look.zinc, 0, h - 0.07, -d / 2 + 0.012);
}

/** Gestapeld haardhout onder een dekplank. */
function woodpile(made: Made): void {
  const { add, o: { w, d, h }, random, between, look } = made;
  const [barks, ends]: [Shape[], Shape[]] = [[], []];
  const top = h - 0.045;
  const rows = Math.round(top / 0.125);
  const count = Math.round(w / 0.135);
  for (let row = 0; row < rows; row++) for (let i = 0; i < count - (row % 2); i++) {
    const r = between(0.056, 0.068);
    const [x, y] = [((i + 0.5 + (row % 2) / 2) / count - 0.5) * w, ((row + 0.5) / rows) * top];
    const long = d - between(0.01, 0.05);
    barks.push(drum(r, r, long, 12, true).rotateX(Math.PI / 2).translate(x, y, 0));
    for (const side of twice) ends.push(inMetres(new THREE.CircleGeometry(r, 12).rotateY(side > 0 ? 0 : Math.PI)).rotateZ(random() * 6).translate(x, y, (side * long) / 2));
  }
  add(joined(barks), surface('schors'));
  add(joined(ends), surface('kopshout'));
  add(slab(w - 0.05, top - 0.02, d - 0.08), look.black, 0, top / 2, 0);
  add(joined(twice.flatMap((a) => twice.map((b) => board(0.04, top + SUNK, 0.04, random).translate(a * (w / 2 - 0.02), (top - SUNK) / 2, b * (d / 2 - 0.02))))), look.dark);
  add(joined(boards(made, w, d, h, 0.04, 0.17)), look.board);
}

function hutch(made: Made): void {
  const { add, o: { w, d, h }, random, look } = made;
  chest(made, { w: w - 0.05, d: d - 0.05, h: h - 0.04 }, look.painted, look.white, 0.004, 0.11);
  add(joined(boards(made, w, d, h, 0.04, 0.2)), look.roof);
  // Aan beide lange kanten een deurtje met gaas, met stro erachter.
  for (const side of twice) {
    const z = side * (d / 2 - 0.024);
    const [wide, tall, y] = [w * 0.5, h * 0.36, h * 0.62];
    add(slab(wide, tall, 0.006), plain('#2a2118', 1), -w * 0.14, y, z + side * 0.003);
    add(slab(wide - 0.02, tall * 0.25, 0.006), surface('stro'), -w * 0.14, y - tall * 0.36, z + side * 0.006);
    const wires: Shape[] = [];
    for (let i = 1; i < 12; i++) wires.push(new THREE.BoxGeometry(0.0025, tall, 0.0025).translate((i / 12 - 0.5) * wide - w * 0.14, y, z + side * 0.011));
    for (let i = 1; i < 9; i++) wires.push(new THREE.BoxGeometry(wide, 0.0025, 0.0025).translate(-w * 0.14, y + (i / 9 - 0.5) * tall, z + side * 0.011));
    add(joined(wires), look.zinc);
    add(joined([
      ...twice.map((s) => slab(0.045, tall + 0.08, 0.016, 'up').translate((s * wide) / 2 - w * 0.14, y, z + side * 0.01)),
      ...twice.map((s) => slab(wide + 0.045, 0.045, 0.016, 'long').translate(-w * 0.14, y + (s * tall) / 2, z + side * 0.01)),
    ]), look.white);
    add(board(0.28, tall + 0.06, 0.016, random), look.painted, w * 0.32, y, z + side * 0.008);
  }
}

function palletStack(made: Made): void {
  const { add, o: { w, d, h }, random, look } = made;
  const count = Math.round(h / 0.144);
  const tall = h / count;
  const wood: Shape[] = [];
  for (let i = 0; i < count; i++) {
    const turn = i % 2 ? Math.PI / 2 : 0;
    const one = [
      ...boards(made, w, d, tall, 0.022, 0.12),
      ...[-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b) => board(0.1, tall - 0.044, 0.1, random).translate(a * (w / 2 - 0.055), tall / 2, b * (d / 2 - 0.055)))),
      ...[-1, 0, 1].map((b) => board(w, 0.02, 0.1, random).translate(0, 0.011, b * (d / 2 - 0.055))),
    ];
    // Alleen vierkante pallets kunnen om en om liggen.
    wood.push(...one.map((part) => part.rotateY(Math.abs(w - d) < 0.01 ? turn : 0).translate(0, i * tall, 0)));
  }
  add(joined(wood), look.board);
}

/** Een gasbarbecue met een plat deksel dicht en werkbladen opzij. */
function grill({ add, o: { w, d, h }, look }: Made): void {
  const [dark, steel] = [plain('#25282a', 0.45, 0.4, { patches: 0.15 }), surface('metaalGeborsteld', { tint: '#c8cac8', grime: 0.2 })];
  add(slab(w - 0.04, h - 0.22, d - 0.05, 'flat', 0.012), dark, 0, (h - 0.22) / 2 + 0.04, 0);
  add(slab(w, 0.05, d, 'flat', 0.014), steel, 0, h - 0.025, 0);
  add(slab(w - 0.02, 0.13, d - 0.02, 'flat', 0.012), steel, 0, h - 0.115, 0);
  for (const side of twice) {
    const z = side * (d / 2 - 0.02);
    for (const x of [-0.36, -0.12, 0.12, 0.36]) add(drum(0.024, 0.027, 0.03, 16).rotateX(Math.PI / 2), dark, x * w, h - 0.115, z + side * 0.018);
    for (const x of twice) {
      add(slab(w / 2 - 0.05, h - 0.32, 0.014, 'flat', 0.005), plain('#33373a', 0.4, 0.5), (x * w) / 4, (h - 0.22) / 2 + 0.03, z);
      add(drum(0.008, 0.008, 0.26, 10), steel, x * 0.05, h * 0.55, z + side * 0.025);
    }
  }
  for (const a of twice) for (const b of twice) add(drum(0.045, 0.045, 0.03, 16).rotateZ(Math.PI / 2), look.black, a * (w / 2 - 0.07), 0.03, b * (d / 2 - 0.07));
}

function birdHouse({ add, o: { w, d, h }, random, look }: Made): void {
  const [bodyW, bodyD] = [w - 0.09, d - 0.09];
  add(board(0.09, h - 0.34 + SUNK, 0.09, random), look.dark, 0, (h - 0.34 - SUNK) / 2, 0);
  add(slab(bodyW, 0.3, bodyD, 'up'), look.painted, 0, h - 0.18, 0);
  add(joined([slab(w, 0.032, d, 'long')]), look.roof, 0, h - 0.016, 0);
  add(slab(w - 0.03, 0.025, d - 0.03, 'long'), look.white, 0, h - 0.342, 0);
  for (const side of twice) {
    add(new THREE.CircleGeometry(0.045, 24).rotateY(side > 0 ? 0 : Math.PI), look.black, 0, h - 0.15, side * (bodyD / 2 + 0.002));
    add(new THREE.TorusGeometry(0.047, 0.007, 8, 28), look.white, 0, h - 0.15, side * (bodyD / 2 + 0.002));
    add(drum(0.008, 0.008, 0.05, 8).rotateX(Math.PI / 2), look.dark, 0, h - 0.23, side * (bodyD / 2 + 0.02));
  }
}

function cabinet(made: Made): void {
  const { add, o: { w, d, h }, random, look } = made;
  const planks: Shape[] = [];
  for (const side of twice) {
    const [across, deep] = [Math.round(w / 0.11), Math.round(d / 0.11)];
    for (let i = 0; i < across; i++) planks.push(board((w - 0.06) / across - 0.004, h - 0.05 + SUNK, 0.02, random, 0.22).translate(((i + 0.5) / across - 0.5) * (w - 0.06), (h - 0.05 - SUNK) / 2, side * (d / 2 - 0.04)));
    for (let i = 0; i < deep; i++) planks.push(board(0.02, h - 0.05 + SUNK, (d - 0.08) / deep - 0.004, random, 0.22).translate(side * (w / 2 - 0.04), (h - 0.05 - SUNK) / 2, ((i + 0.5) / deep - 0.5) * (d - 0.08)));
  }
  add(joined(planks), look.board);
  add(slab(w - 0.11, h - 0.06, d - 0.11), look.black, 0, (h - 0.06) / 2, 0);
  add(slab(w, 0.05, d, 'flat', 0.01), look.roof, 0, h - 0.025, 0);
  // Twee deurtjes, met zwarte gehengen.
  const [z, iron] = [-(d / 2 - 0.028), plain('#232525', 0.5, 0.6)];
  add(joined([-1, 0, 1].map((x) => slab(0.05, h - 0.14, 0.014, 'up').translate(x * (w / 2 - 0.09), h / 2, z))), look.dark);
  for (const x of twice) for (const y of [0.25, 0.75]) add(slab(0.18, 0.03, 0.008, 'flat', 0.002), iron, x * (w / 2 - 0.17), h * y, z - 0.009);
  add(drum(0.016, 0.016, 0.03, 12).rotateX(Math.PI / 2), iron, 0.06, h * 0.52, z - 0.012);
}

/** Een speeltoren met een ladder, en een hek aan de achterkant. Dit is de finish. */
function tower(made: Made): void {
  const { add, root, o: { w, d, h }, random, look } = made;
  add(joined(boards(made, w, d, h, 0.04, 0.14)), look.fresh);
  add(joined([
    ...legs(made, w, d, 0.06, 0.1, h - 0.04),
    ...twice.map((s) => board(w - 0.02, 0.08, 0.05, random).translate(0, h - 0.08, s * (d / 2 - 0.04))),
    ...twice.map((s) => board(0.05, 0.08, d - 0.02, random).translate(s * (w / 2 - 0.04), h - 0.08, 0)),
  ]), look.fresh);
  add(joined([
    ...Array.from({ length: 9 }, (_, i) => board(0.07, 0.42, 0.02, random).translate(((i + 0.5) / 9 - 0.5) * (w - 0.04), h + 0.23, d / 2 - 0.03)),
    board(w, 0.05, 0.05, random).translate(0, h + 0.475, d / 2 - 0.03),
  ]), look.fresh);
  const rungs = Math.round(h / 0.26);
  add(joined([
    ...twice.map((s) => board(0.05, h + 0.35 + SUNK, 0.04, random).translate(w / 2 + 0.04, (h + 0.35 - SUNK) / 2, s * 0.2)),
    ...Array.from({ length: rungs }, (_, i) => drum(0.016, 0.016, 0.38, 10).rotateX(Math.PI / 2).translate(w / 2 + 0.04, ((i + 0.6) / rungs) * h, 0)).map((g) => shaded(g, () => new THREE.Color(1, 1, 1))),
  ]), look.dark);
  for (const s of twice) add(screwHead(0.012, random() * 3), look.fresh, s * (w / 2 - 0.06), h - 0.08, d / 2 - 0.012);
  // Vlaggetjes aan een touw boven het hek.
  const line = markLoose(new THREE.Group(), 'cords');
  root.add(line);
  const poles = twice.map((s) => drum(0.012, 0.012, 1.1, 10).translate(s * (w / 2 - 0.05), h + 0.55, d / 2 - 0.03));
  const sag = (t: number) => h + 1.06 - 0.1 * Math.sin(t * Math.PI);
  hang(line, joined(poles), look.dark);
  hang(line, cord([0, 0.25, 0.5, 0.75, 1].map((t) => [(t - 0.5) * (w - 0.1), sag(t), d / 2 - 0.03] as const), 0.004), surface('touw'));
  const colors = [PALETTE.terracotta, PALETTE.mustard, PALETTE.steel, PALETTE.sage];
  for (let i = 0; i < 7; i++) {
    const t = (i + 0.5) / 7;
    hang(line, pennant(0.13, 0.16), flagCloth(colors[i % 4]!), [(t - 0.5) * (w - 0.1), sag(t), d / 2 - 0.03]);
  }
}

/** Hangt iets op waar je doorheen kunt. */
function hang(parent: THREE.Object3D, shape: Shape, material: THREE.Material, at: readonly [number, number, number] = [0, 0, 0]): THREE.Mesh {
  const mesh = markLoose(new THREE.Mesh(shape, material), 'cords');
  mesh.position.set(...at);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}
/** Een driehoekig vlaggetje dat aan zijn bovenrand hangt. */
const pennant = (w: number, h: number) => inMetres(new THREE.ShapeGeometry(new THREE.Shape([[-w / 2, 0], [0, -h], [w / 2, 0]].map(([x, y]) => new THREE.Vector2(x, y)))));
const flagCloth = (color: string) => surface('linnen', { tint: color, side: THREE.DoubleSide });

const BUILDERS: Record<Kind, (made: Made) => void> = {
  'zak potgrond': sack, krat: crates, tuintafel: table, oppottafel: table, regenton: barrel, compostbak: planter, 'stapel tegels': tiles, kweekbak: raisedBed,
  bloempot: pot, plank, boomstam: log, kruiwagen: barrow, plantenbak: planter, kruk: stool, 'ronde tafel': roundTable, muurtje: wall, kliko: bin,
  kussenbox: cushionBox, balk: beam, houtstapel: woodpile, konijnenhok: hutch, pallets: palletStack, paal: post, barbecue: grill, vogelhuisje: birdHouse,
  tuinkast: cabinet, speeltoren: tower,
};

/** Bouwt de hele baan. `map` is de tuin zonder baan: daar staat alles op de grond. Alles staat stil, dus het mag met de tuin worden samengevoegd. */
export function buildCourse(map: GameMap, course: Course): THREE.Group {
  const root = new THREE.Group();
  root.name = 'parkourbaan';
  const look = looks();
  const blot = quality().post ? null : new THREE.MeshBasicMaterial({ map: contactShadow(), transparent: true, opacity: 0.32, depthWrite: false });
  course.obstacles.forEach((o, i) => {
    const made = craft(o.kind);
    const random = seededRandom(i * 71 + 5);
    BUILDERS[o.kind]({ ...made, o, look, random, between: (from, to) => lerp(from, to, random()) });
    if (blot) {
      const spot = made.add(new THREE.PlaneGeometry(o.w * 1.6, o.d * 1.6).rotateX(-Math.PI / 2), blot, 0, 0.026, 0);
      spot.castShadow = spot.receiveShadow = false;
    }
    root.add(stand(made.root, o, floorOf(map, o.x, o.z)));
  });
  addSigns(root, map, course);
  return root;
}

/** Krijtpijlen die wijzen waar je heen moet: wit voor de veilige weg, geel voor een verre sprong. En een vlag bij elk controlepunt. */
function addSigns(root: THREE.Group, map: GameMap, course: Course): void {
  const chalk = (color: string) => plain(color, 1, 0, { patches: 0.3 });
  const [safe, far] = [chalk('#f3efe2'), chalk('#e0a73a')];
  const arrow = (from: Obstacle, to: Obstacle, material: THREE.Material, aside: number) => {
    const size = Math.min(0.3, Math.min(from.w, from.d) * 0.8);
    if (size < 0.2) return;
    const shape = new THREE.ShapeGeometry(new THREE.Shape(([[-0.07, -0.5], [0.07, -0.5], [0.07, 0.05], [0.27, 0.05], [0, 0.5], [-0.27, 0.05], [-0.07, 0.05]] as const).map(([x, y]) => new THREE.Vector2(x * size, y * size))));
    const mesh = markLoose(new THREE.Mesh(inMetres(shape.rotateX(-Math.PI / 2)), material), 'cords');
    const heading = Math.atan2(from.x - to.x, from.z - to.z);
    // Bij twee pijlen liggen ze naast elkaar.
    const side = aside * Math.min(0.17, Math.max(from.w, from.d) * 0.25);
    const turn = from.turn ?? 0;
    const isWide = from.w >= from.d;
    mesh.position.set(from.x + (isWide ? Math.cos(turn) : Math.sin(turn)) * side, floorOf(map, from.x, from.z) + from.h + 0.004, from.z + (isWide ? -Math.sin(turn) : Math.cos(turn)) * side);
    mesh.rotation.y = heading;
    mesh.receiveShadow = true;
    root.add(mesh);
  };
  course.route.slice(0, -1).forEach((id, i) => {
    const [from, next] = [obstacleOf(course, id), obstacleOf(course, course.route[i + 1]!)];
    const jump = course.shortcuts.find((shortcut) => shortcut.from === id);
    arrow(from, next, safe, jump ? -1 : 0);
    if (jump) arrow(from, obstacleOf(course, jump.to), far, 1);
  });
  course.checkpoints.forEach((id) => {
    const o = obstacleOf(course, id);
    const flag = markLoose(new THREE.Group(), 'cords');
    flag.name = 'vlag';
    // In de hoek die het verst van de middenlijn van de tuin ligt, zodat hij niet in de weg staat.
    const [sin, cos] = [Math.sin(o.turn ?? 0), Math.cos(o.turn ?? 0)];
    const [dx, dz] = [Math.sign(o.x) * (o.w / 2 - 0.05), o.d / 2 - 0.05];
    flag.position.set(o.x + dx * cos + dz * sin, floorOf(map, o.x, o.z) + o.h, o.z + dz * cos - dx * sin);
    hang(flag, drum(0.008, 0.01, 0.75, 8), surface('hout'), [0, 0.375, 0]);
    hang(flag, pennant(0.2, 0.26).rotateZ(Math.PI / 2), flagCloth(PALETTE.terracotta), [0.008, 0.62, 0]).rotation.y = o.x > 0 ? Math.PI : 0;
    root.add(flag);
  });
}
