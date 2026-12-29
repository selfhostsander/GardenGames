import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { JOINT } from '../animals/bird';
import { clamp, lerp, smooth, type V3 } from '../animals/flesh';
import { plain, surface } from '../surface';
import { Fitting, tube, type Cloth } from './fitting';
import type { HenRig } from './rig';

const [COAT, COAT_DARK, HAT, HAT_DARK, HAIR] = ['#e2c797', '#bfa06c', '#5b8cad', '#36586d', '#2e2218'];
const half = Math.PI;

/** De jas zit aan het lijf en bij de kraag aan de nek. Vleugels, poten en staart steken eruit en trekken er niet aan. */
const onCoat = (joint: number): number => ((JOINT.legs as readonly number[]).includes(joint) || joint === JOINT.tail ? JOINT.body : joint);

/** Een beige speurdersjas met een opstaande kraag, revers en twee rijen knopen. Haar vleugels zijn de mouwen. */
export function wearCoat(rig: HenRig): void {
  const fit = new Fitting(rig, [[0, 0.37, -0.127], [0, 0.325, -0.114], [0, 0.27, -0.07], [0, 0.236, 0], [0, 0.246, 0.108]], 24, 40, (share, [, , z]) =>
    share(JOINT.legs[0]) + share(JOINT.legs[1]) < 0.5 && share(JOINT.tail) < 0.3 && z < 0.13);
  const { length } = fit;
  const GAP = 0.0045;
  const hem = (t: number) => lerp(0.17, 0.19, t);
  const wides = new Map<number, number>();
  /** Onder haar buik valt de stof recht omlaag in plaats van mee te buigen. */
  const hang = (around: number, along: number): number => {
    const turn = Math.abs(around);
    const t = along / length;
    // Bovenop haar vleugels staan de veren wat op.
    if (turn < 1.4 || t < 0.3) return GAP + 0.006 * smooth(0.25, 0.6, turn) * smooth(1.6, 1.2, turn) * smooth(0.3, 0.45, t);
    let widest = wides.get(along) ?? 0;
    if (widest === 0) for (let k = 1.2; k < 2; k += 0.1) widest = Math.max(widest, Math.abs(fit.point({ around: k, along }).x));
    wides.set(along, widest);
    const own = Math.hypot(1e-5, Math.abs(fit.point({ around: turn, along }).x) / Math.max(0.05, Math.sin(turn)));
    return GAP + clamp((widest * 1.02) / Math.max(0.35, Math.sin(turn)) - own, 0, 0.05) * smooth(0.3, 0.55, t) * smooth(1.4, 1.75, turn);
  };
  const ends = new Map<number, number>();
  /** Tot zover loopt de stof om haar heen: helemaal rond bij de borst, en tot de zoom waar haar poten zitten. */
  const end = (along: number): number => {
    const known = ends.get(along);
    if (known !== undefined) return known;
    let around = 1.5;
    while (around < half && fit.point({ around, along, off: hang(around, along) }).y > hem(along / length)) around += 0.02;
    ends.set(along, Math.min(half, around));
    return ends.get(along)!;
  };
  /** Waar de voorkant van de jas op deze hoogte is. */
  const downTo = (around: number, y: number): number => {
    let along = 0;
    while (along < length && fit.point({ around, along, off: GAP }).y > y) along += 0.002;
    return along;
  };
  /** De hals: achter hoog in haar nek, van voren een V tot aan de bovenste knoop. */
  const [NECK, OPEN] = [length * 0.13, downTo(half, 0.283)];
  const top = (around: number) => lerp(NECK, OPEN, smooth(half - 0.75, half + 0.1, Math.abs(around)) * 1.08);
  const wave = (around: number, along: number) => Math.sin(around * 9 + along * 30) * 0.0011 * smooth(0.4, 1, along / length);
  const bottom = length * 1.02;
  const body: Cloth = {
    columns: 56, rows: 26,
    at: (a, b) => {
      const guess = (a * 2 - 1) * half;
      const along = lerp(top(guess), bottom, b);
      const most = end(along);
      // De rechterhelft valt een stukje over de linker heen.
      const over = most >= half ? 0.3 * smooth(0.9, 1, a) : 0;
      const around = (a * 2 - 1) * most + over;
      return { around, along, off: hang(clamp(around, -half, half), along) + wave(around, along) + (over > 0 || most >= half ? 0.0035 * smooth(0.86, 0.93, a) : 0) + 0.006 * smooth(0.85, 1, b) };
    },
  };
  /** Opstaande kraag: een ring die naar boven toe wijder wordt, met twee punten van voren. */
  const collar: Cloth = {
    columns: 44, rows: 6,
    at: (a, b) => {
      const around = (a * 2 - 1) * (half - 0.5 - 0.16 * b);
      return { around, along: top(around) + 0.008 - b * lerp(0.036, 0.03, Math.abs(a * 2 - 1) ** 3), off: GAP + 0.002 + b * 0.007 + 0.013 * b * b };
    },
  };
  /** Een revers: een driehoek langs de V, met zijn punt naar buiten. */
  const lapel = (side: number): Cloth => ({
    columns: 8, rows: 14,
    flip: side < 0,
    at: (a, b) => {
      const edge = half - 0.62 * (1 - b) ** 0.9;
      const wide = (b < 0.26 ? lerp(0.34, 0.56, b / 0.26) : 0.5 * ((1 - b) / 0.74) ** 0.85) + 0.012;
      const around = edge - (1 - a) * wide;
      return { around: side * around, along: top(edge) + b * 0.012 + (1 - a) * (b < 0.26 ? 0.012 : 0.012 + 0.01 * b), off: GAP + 0.0085 + 0.003 * Math.sin(a * half) };
    },
  });
  const cloth = surface('canvas', { tint: COAT, side: THREE.DoubleSide, relief: 0.8, alive: 'lijf' });
  const dark = surface('canvas', { tint: COAT_DARK, side: THREE.DoubleSide, relief: 0.8, alive: 'lijf' });
  fit.dress(mergeGeometries([fit.sew(body, onCoat), fit.sew(collar, onCoat)]), cloth);
  fit.dress(mergeGeometries([-1, 1].map((side) => fit.sew(lapel(side), onCoat))), dark);

  const buttons = [0.236, 0.206].flatMap((y) => [-1, 1].map((side) => {
    const around = side * (half - 0.2);
    const stitch = { around, along: downTo(around, y), off: GAP + 0.008 };
    const [at, out] = [fit.point(stitch), fit.point({ ...stitch, off: 0.05 })];
    const button = new THREE.CylinderGeometry(0.0064, 0.007, 0.004, 14).rotateX(Math.PI / 2);
    return fit.pin(button.applyMatrix4(new THREE.Matrix4().lookAt(out, at, new THREE.Vector3(0, 1, 0)).setPosition(at)), stitch, onCoat);
  }));
  fit.dress(mergeGeometries(buttons), plain('#5c3f28', 0.35, 0, { alive: 'lijf' }));
}

/** Een vilten speurdershoed met een deuk, een lint en een rand die van voren omlaag wijst. Hij rust op de kop, met de oorsprong midden onder de hoed. */
export function detectiveHat(): THREE.Group {
  const felt = surface('linnen', { tint: HAT, relief: 0.5, side: THREE.DoubleSide, alive: 'lijf' });
  const band = surface('linnen', { tint: HAT_DARK, relief: 0.7, side: THREE.DoubleSide, alive: 'lijf' });
  const [WIDE, LONG, HIGH] = [0.0345, 0.0435, 0.052];
  const SIDES = 40;
  /** Een ring om de hoed: hoe wijd, en hoe hoog op elke plek. */
  const lathe = (rings: readonly { size: number; y(x: number, z: number): number; flat?: number }[]): THREE.BufferGeometry => {
    const [positions, uv, index] = [[] as number[], [] as number[], [] as number[]];
    let far = 0;
    rings.forEach(({ size, y, flat = 0 }, ring) => {
      if (ring > 0) far += Math.max(0.004, Math.abs(size - rings[ring - 1]!.size) * 0.04);
      for (let k = 0; k <= SIDES; k++) {
        const angle = (k / SIDES) * Math.PI * 2;
        const [x, z] = [Math.sin(angle) * (WIDE * Math.min(size, 1) + flat), -Math.cos(angle) * (LONG * Math.min(size, 1) + flat)];
        positions.push(x, y(x, z), z);
        uv.push((k / SIDES) * 0.25, far + flat);
        if (ring === rings.length - 1 || k === SIDES) continue;
        const i = ring * (SIDES + 1) + k;
        index.push(i, i + 1, i + SIDES + 1, i + 1, i + SIDES + 2, i + SIDES + 1);
      }
    });
    const shape = new THREE.BufferGeometry();
    shape.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    shape.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    shape.setIndex(index);
    shape.computeVertexNormals();
    return shape;
  };
  // Bovenop loopt een deuk van voor naar achter, en van voren is de bol aan twee kanten ingeknepen.
  const crownY = (up: number) => (x: number, z: number) => up * HIGH * (1 + 0.1 * smooth(0.03, -0.04, z)) - 0.017 * smooth(0.5, 1, up) * Math.exp(-((x / 0.013) ** 2)) * smooth(0.045, 0.01, Math.abs(z));
  const crown = lathe([
    ...[0, 0.15, 0.3, 0.45, 0.6, 0.72].map((up) => ({ size: 1 - up * 0.13, y: crownY(up) })),
    ...[[0.84, 0.86], [0.93, 0.78], [0.985, 0.66], [1, 0.5], [1, 0.34], [1, 0.17], [1, 0.001]].map(([up, size]) => ({ size: size!, y: crownY(up!) })),
  ]);
  const { position } = crown.attributes;
  for (let i = 0; i < position!.count; i++) {
    const [x, y, z] = [position!.getX(i), position!.getY(i), position!.getZ(i)];
    const pinch = smooth(0.4, 0.95, y / HIGH) * Math.exp(-(((z + 0.029) / 0.012) ** 2)) * smooth(0.006, 0.02, Math.abs(x));
    position!.setX(i, x * (1 - 0.3 * pinch));
  }
  crown.computeVertexNormals();
  /** De rand: opzij en achter krult hij op, van voren wijst hij omlaag. */
  const brimY = (x: number, z: number) => {
    const out = Math.max(0, Math.hypot(x / WIDE, z / LONG) - 1);
    const front = smooth(0.2, 1, -z / Math.hypot(x, z));
    return out * lerp(0.0075, -0.0155, front) + out ** 2 * lerp(0.009, 0.002, front);
  };
  const brim = lathe([0, 0.006, 0.012, 0.018, 0.024, 0.029, 0.0305].map((flat) => ({ size: 1, flat, y: brimY })));
  const under = brim.clone().translate(0, -0.0022, 0);
  const ribbon = lathe([0.0, 0.1, 0.2, 0.3].map((up) => ({ size: 1 - up * 0.13, flat: 0.0016, y: crownY(up + 0.02) })));
  const edge = tube(Array.from({ length: 25 }, (_, k): V3 => {
    const angle = (k / 24) * Math.PI * 2;
    const [x, z] = [Math.sin(angle) * (WIDE + 0.0305), -Math.cos(angle) * (LONG + 0.0305)];
    return [x, brimY(x, z) - 0.0011, z];
  }), () => 0.0019, 60, 6);
  const bow = [-1, 1].map((side) => new THREE.SphereGeometry(1, 10, 8).scale(0.0032, 0.0062, 0.011).rotateX(side * 0.25).translate(WIDE + 0.0035, 0.0085, side * 0.009));
  const knot = new THREE.SphereGeometry(1, 8, 6).scale(0.004, 0.006, 0.004).translate(WIDE + 0.004, 0.0085, 0);
  const hat = new THREE.Group();
  for (const [shape, material] of [[mergeGeometries([crown, brim, under]), felt], [mergeGeometries([ribbon, edge, ...bow, knot]), band]] as const) {
    const mesh = new THREE.Mesh(shape, material);
    mesh.castShadow = mesh.receiveShadow = true;
    hat.add(mesh);
  }
  return hat;
}

/** Halve breedte van de snor: tussen de punten hangt hij aan een lijmrandje. */
export const TASH_HALF = 0.036;

/** De plaksnor: twee dikke lokken met een krul aan het eind. De oorsprong zit in het midden, `z` wijst naar haar kop. */
export function moustache(): THREE.Mesh {
  const lock = (side: number) => {
    const shape = tube(
      [[side * 0.0005, 0.0015, 0], [side * 0.009, 0.001, 0.0015], [side * 0.02, -0.0045, 0.006], [side * 0.03, -0.004, 0.012], [side * 0.0365, 0.003, 0.0155], [side * 0.0345, 0.0085, 0.0155], [side * 0.0305, 0.0085, 0.0145]],
      (t) => { const thick = lerp(0.0032, 0.0085, smooth(0, 0.28, t)) * (1 - smooth(0.32, 0.98, t) * 0.9); return [thick, thick * 0.62]; }, 30, 12,
    );
    // Haren: ribbels die met de lok mee lopen.
    const { position, normal, uv } = shape.attributes;
    for (let i = 0; i < position!.count; i++) {
      const groove = Math.sin((i % 13) * 2.6) * 0.0006 * smooth(0.002, 0.012, uv!.getY(i));
      position!.setXYZ(i, position!.getX(i) + normal!.getX(i) * groove, position!.getY(i) + normal!.getY(i) * groove, position!.getZ(i) + normal!.getZ(i) * groove);
    }
    shape.computeVertexNormals();
    return shape;
  };
  const mesh = new THREE.Mesh(mergeGeometries([lock(-1), lock(1)]), plain(HAIR, 0.55, 0, { side: THREE.DoubleSide }));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** Straal van het glas, en hoe ver het eind van de steel van het midden af zit. */
export const LENS = 0.031;
export const HANDLE = 0.128;

export interface Magnifier {
  root: THREE.Group;
  /** Hoe groot haar oog achter het glas is, van 0 (niet te zien) tot 1, en hoe ver ze het dichtknijpt. */
  show(size: number, shut: number, aside: number): void;
}

/** Een vergrootglas met een koperen rand en een houten steel. Het glas ligt in het vlak van `x` en `y`, de steel wijst naar min `y`. Vanaf plus `z` zie je haar oog, reusachtig. */
export function magnifier(): Magnifier {
  const root = new THREE.Group();
  const add = (parent: THREE.Object3D, shape: THREE.BufferGeometry, material: THREE.Material, casts = true) => {
    const mesh = new THREE.Mesh(shape, material);
    mesh.castShadow = casts;
    parent.add(mesh);
    return mesh;
  };
  const brass = plain('#a9832f', 0.28, 0.9);
  add(root, mergeGeometries([
    new THREE.TorusGeometry(LENS, 0.0032, 10, 40),
    new THREE.CylinderGeometry(0.0036, 0.0042, 0.018, 12).translate(0, -LENS - 0.008, 0),
    new THREE.SphereGeometry(0.0055, 12, 8).translate(0, -HANDLE, 0),
  ]), brass);
  const grip: [number, number][] = [[0.0042, -LENS - 0.016], [0.0062, -LENS - 0.022], [0.0052, -LENS - 0.036], [0.0066, -LENS - 0.06], [0.0074, -LENS - 0.08], [0.0058, -HANDLE]];
  add(root, new THREE.LatheGeometry(grip.map(([x, y]) => new THREE.Vector2(x, y)).reverse(), 14), plain('#5c3f28', 0.4));

  // Achter het glas zit haar oog, zo groot als het glas zelf.
  const big = new THREE.Group();
  root.add(big);
  const eyeball = plain('#ffffff', 0.12, 0, { vertexColors: true, patches: 0 });
  const colored = (shape: THREE.BufferGeometry, color: string) => {
    const { count } = shape.attributes.position!;
    const tone = new THREE.Color(color);
    shape.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => tone.toArray()).flat(), 3));
    return shape;
  };
  const disc = (radius: number, z: number, color: string, x = 0, y = 0) => colored(new THREE.CircleGeometry(radius, 28).translate(x, y, z), color);
  add(big, colored(new THREE.SphereGeometry(LENS - 0.001, 28, 8, 0, Math.PI * 2, 0, 0.75).rotateX(Math.PI / 2).translate(0, 0, -LENS * 0.94).scale(1.45, 1.45, 0.5), '#8e2a1e'), eyeball, false);
  const ball = new THREE.Group();
  big.add(ball);
  add(ball, mergeGeometries([disc(0.0212, 0.0002, '#2a120a'), disc(0.0195, 0.0006, '#b4560c'), disc(0.0135, 0.0009, '#e08a1c'), disc(0.0105, 0.0012, '#080606'), disc(0.0036, 0.0016, '#ffffff', -0.006, 0.0065), disc(0.0016, 0.0016, '#ffffff', 0.0055, -0.005)]), eyeball, false);
  // Twee oogleden die van boven en van onder dicht schuiven.
  const lid = (up: number) => add(big, colored(new THREE.CircleGeometry(LENS - 0.0005, 28, up > 0 ? 0 : Math.PI, Math.PI), '#7f2a20'), eyeball, false);
  const [upper, lower] = [lid(1), lid(-1)];

  const glass = new THREE.MeshPhysicalMaterial({ color: '#dcedf5', roughness: 0.03, metalness: 0, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, clearcoat: 1, clearcoatRoughness: 0.02, specularIntensity: 1 });
  const bulge = new THREE.SphereGeometry(0.075, 28, 6, 0, Math.PI * 2, 0, Math.asin(LENS / 0.075)).rotateX(Math.PI / 2).translate(0, 0, -0.075 * Math.cos(Math.asin(LENS / 0.075)));
  const pane = add(root, bulge, glass, false);
  pane.renderOrder = 5;
  return {
    root,
    show: (size, shut, aside) => {
      big.visible = size > 0.02;
      if (!big.visible) return;
      big.scale.set(size, size, 1);
      big.position.z = -0.001;
      ball.position.set(aside * 0.006, -shut * 0.002, 0);
      upper.position.set(0, lerp(0.0165, 0.0015, shut), 0.0022);
      lower.position.set(0, -lerp(0.0195, 0.0025, shut), 0.0022);
      // Een ooglid blijft binnen de rand van het glas.
      upper.scale.set(1, clamp((LENS - upper.position.y) / LENS), 1);
      lower.scale.set(1, clamp((LENS + lower.position.y) / LENS), 1);
    },
  };
}
