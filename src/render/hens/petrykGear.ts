import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { JOINT } from '../animals/bird';
import { clamp, lerp, smooth, type V3 } from '../animals/flesh';
import { surface } from '../surface';
import { Fitting, tube, type Stitch } from './fitting';
import type { HenRig } from './rig';

const [PURPLE, SEAM, DOT] = ['#b087b8', '#7d5a88', '#ffd65c'];
/** De kruin van de doek, en de kin waar de knoop zit. */
const [CROWN, CHIN] = [0.4915, 0.379];

/** Vloeiend door een rijtje punten heen. */
const through = (points: readonly (readonly [number, number])[], x: number): number => {
  for (let i = 1; i < points.length; i++) {
    const [[x0, y0], [x1, y1]] = [points[i - 1]!, points[i]!];
    if (x <= x1) return lerp(y0, y1, smooth(x0, x1, x));
  }
  return points.at(-1)![1];
};

/** De knoop onder haar kin heeft twee slippen die meebewegen. */
export interface Kerchief { ends: THREE.Group[] }

/** Een paarse hoofddoek met gele stippen, over haar kam heen en vastgeknoopt onder haar kin. Alleen haar gezicht blijft vrij. */
export function wearKerchief(rig: HenRig): Kerchief {
  const [LOW, HIGH] = [0.318, 0.493];
  const fit = new Fitting(rig, [[0, LOW, -0.112], [0, 0.375, -0.133], [0, 0.43, -0.145], [0, HIGH, -0.147]], 20, 32, (share, [, y]) => share(JOINT.wings[0]) + share(JOINT.wings[1]) < 0.2 && y > 0.31);
  const alongAt = (y: number) => ((y - LOW) / (HIGH - LOW)) * fit.length;
  const middle = new THREE.Vector3();
  /** Zo ver staat de doek op deze plek van de veren af. Over haar kam staat hij bol, als over een knotje. */
  const loft = (around: number, y: number): number => {
    const along = alongAt(y);
    const own = fit.point({ around, along });
    middle.copy(own).add(fit.point({ around: around + Math.PI, along })).multiplyScalar(0.5);
    // Het midden tussen voor en achter is niet de hartlijn, dus we meten vanaf de lijn zelf.
    const radius = own.distanceTo(axisAt(along));
    const dome = 0.036 * Math.sqrt(Math.max(0, 1 - ((y - 0.437) / (CROWN - 0.437)) ** 2)) * (y > 0.437 ? 1 : 0);
    const wanted = Math.max(dome * (1 + 0.12 * Math.abs(Math.cos(around))), radius * (1 - smooth(0.474, 0.484, y)) + 0.0035);
    return lerp(wanted, dome, smooth(0.478, 0.488, y)) - radius;
  };
  const axisAt = (along: number) => {
    const [a, b] = [fit.point({ around: 0, along, off: 1 }), fit.point({ around: Math.PI / 2, along, off: 1 })];
    const own = fit.point({ around: 0, along });
    // Vooruit wijst de straal recht naar voren: een meter verder min de meter.
    const way = a.sub(own);
    const out = own.distanceTo(new THREE.Vector3(0, b.y, b.z));
    return own.addScaledVector(way, -out);
  };
  /** Hoe ver de doek van voren open is, gemeten vanaf haar snavel. */
  const open = (y: number) => through([[0.372, 0], [0.383, 0.35], [0.398, 1.15], [0.418, 1.6], [0.44, 1.62], [0.456, 1.15], [0.466, 0.5], [0.4725, -0.03]], y);
  const bottom = (a: number) => lerp(0.326, CHIN - 0.006, smooth(0, 1, Math.abs(a)) ** 0.8);
  const cache = new Map<string, number>();
  const stitch = (around: number, y: number, more = 0): Stitch => {
    const key = `${around.toFixed(4)} ${y.toFixed(5)}`;
    if (!cache.has(key)) cache.set(key, loft(around, y));
    // Naar de onderkant toe staat de punt in haar nek een beetje af.
    return { around, along: alongAt(y), off: cache.get(key)! + more + 0.003 * smooth(0.37, 0.33, y) };
  };
  const edge = (a: number, y: number) => Math.PI + a * (Math.PI - open(y));
  const cloth = surface('linnen', { tint: PURPLE, side: THREE.DoubleSide, relief: 0.6, alive: 'lijf' });
  const seam = surface('linnen', { tint: SEAM, side: THREE.DoubleSide, relief: 0.6, alive: 'lijf' });
  const dotted = surface('linnen', { tint: DOT, side: THREE.DoubleSide, relief: 0.4, alive: 'lijf' });
  /** Plooien die naar de knoop toe lopen. */
  const fold = (a: number, y: number) => 0.0016 * Math.sin((y * 190 + Math.abs(a) * 7)) * smooth(0.45, 0.9, Math.abs(a)) * smooth(0.42, 0.39, y);
  fit.dress(fit.sew({
    columns: 48, rows: 30,
    at: (a, b) => {
      const side = a * 2 - 1;
      const y = lerp(bottom(side), CROWN, b);
      return stitch(edge(side, y), y, fold(side, y));
    },
  }), cloth);
  // Een biesje langs haar gezicht en langs de punt in haar nek.
  const rim = (side: number) => fit.sew({ columns: 2, rows: 30, at: (a, b) => { const y = lerp(CHIN - 0.004, 0.474, b); return stitch(edge(side * (1.0 - a * 0.045), y), y, 0.0012); } });
  const hem = fit.sew({ columns: 40, rows: 1, at: (a, b) => { const side = a * 2 - 1; return stitch(edge(side, bottom(side)), bottom(side) + b * 0.0045, 0.0013); } });

  const dots: THREE.BufferGeometry[] = [];
  const at = (around: number, y: number, more = 0) => fit.point(stitch(around, y, more));
  let row = 0;
  for (let y = 0.349; y < CROWN - 0.004; y += 0.0145, row++) {
    const many = Math.max(3, Math.round((Math.PI * 2 * at(Math.PI / 2, y).x) / 0.0185));
    for (let k = 0; k < many; k++) {
      const around = Math.PI + (((k + (row % 2) / 2) / many) * 2 - 1) * Math.PI;
      const side = (around - Math.PI) / Math.max(0.01, Math.PI - open(y));
      if (Math.abs(side) > 0.86 || y < bottom(side) + 0.009) continue;
      const own = at(around, y, 0.0009 + fold(side, y));
      const normal = at(around + 0.1, y).sub(at(around - 0.1, y)).cross(at(around, y + 0.003).sub(at(around, y - 0.003))).normalize();
      if (normal.dot(own.clone().sub(axisAt(alongAt(y)))) < 0) normal.negate();
      const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
      dots.push(fit.pin(new THREE.CircleGeometry(0.0047, 12).applyQuaternion(turn).translate(own.x, own.y, own.z), stitch(around, y)));
    }
  }
  fit.dress(mergeGeometries([rim(-1), rim(1), hem]), seam);
  fit.dress(mergeGeometries(dots), dotted).castShadow = false;

  // De knoop, met daaronder twee slippen.
  const chin = fit.point(stitch(0, CHIN - 0.002, 0.004));
  const knot = rig.wear('nape', new THREE.Group());
  knot.position.copy(chin);
  const add = (parent: THREE.Object3D, shape: THREE.BufferGeometry, material: THREE.Material) => {
    const mesh = new THREE.Mesh(shape, material);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
  };
  add(knot, mergeGeometries([
    new THREE.SphereGeometry(1, 14, 10).scale(0.0085, 0.0075, 0.0072),
    ...[-1, 1].map((side) => new THREE.SphereGeometry(1, 12, 8).scale(0.013, 0.0062, 0.0058).rotateZ(side * 0.42).translate(side * 0.0125, 0.0035, 0.0042)),
  ]), cloth);
  const ends = [-1, 1].map((side) => {
    const end = new THREE.Group();
    end.position.set(side * 0.003, -0.004, -0.001);
    const path: V3[] = [[0, 0, 0], [side * 0.007, -0.012, -0.007], [side * 0.016, -0.025, -0.009], [side * 0.024, -0.037, -0.006]];
    add(end, tube(path, (t) => [lerp(0.0022, 0.0018, t), lerp(0.0042, 0.0135, clamp(t * 1.1))], 12, 10), cloth);
    add(end, tube(path.slice(2).map(([x, y, z], i): V3 => [x, y - i * 0.0012, z]), (t) => (t < 0.8 ? 0.0001 : [0.0027, 0.0138]), 10, 10), seam);
    knot.add(end);
    return end;
  });
  return { ends };
}
