import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { onCloth, type Weights } from '../maps/sail';
import { sailLayout } from '../maps/sailLayout';
import { markLoose } from './loose';
import { drum, slab } from './metric';
import { plain, surface } from './surface';
import { flat, group, isRich, put, toned } from './yard/kit';

const { corners, poles, pole } = sailLayout.sail;
const { smoothstep } = THREE.MathUtils;

const steel = () => plain('#a7abab', 0.32, 0.9, { patches: 0.2 });
const at = (w: Weights, lift = 0) => {
  const { x, y, z } = onCloth(w);
  return new THREE.Vector3(x, y + lift, z);
};

/** Het witte schaduwdoek: een driehoek met holle randen, strak tussen drie stalen palen. */
export function buildCloth(root: THREE.Object3D): void {
  const parent = group(root, 'schaduwdoek');
  // Van onderen schijnt de zon erdoorheen.
  const canvas = surface('canvas', { tint: '#ffffff', side: THREE.DoubleSide, vertexColors: true, through: '#c9c9cc', patches: 0.05 });
  put(parent, sheet(isRich() ? 30 : 14), canvas).name = parent.name;

  // Naden: het doek is van banen gemaakt, evenwijdig aan de lange kant.
  const seams = [0.2, 0.4, 0.6, 0.8].flatMap((share) => [-0.004, 0.004].map((lift) => strip((t) => [(1 - share) * (1 - t), (1 - share) * t, share], 0.012, lift)));
  flat(put(parent, mergeGeometries(seams), canvas)).name = parent.name;

  // In de zoom loopt een staalkabel van hoek naar hoek.
  const cables: THREE.BufferGeometry[] = [];
  for (const edge of [(t: number): Weights => [1 - t, t, 0], (t: number): Weights => [0, 1 - t, t], (t: number): Weights => [t, 0, 1 - t]]) {
    const line = new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, i) => at(edge(i / 12))));
    cables.push(new THREE.TubeGeometry(line, isRich() ? 40 : 14, 0.009, 6));
  }
  put(parent, toned(mergeGeometries(cables), 0.86), canvas).name = parent.name;

  poles.forEach(({ x, z }, i) => {
    const corner = corners[i]!;
    const tall = corner.y + 0.1;
    const post = group(root, 'paal van het doek', x, 0, z);
    put(post, drum(pole, pole, tall, isRich() ? 20 : 8), surface('zink'), 0, tall / 2, 0);
    put(post, drum(0.02, pole + 0.004, 0.02, isRich() ? 20 : 8), steel(), 0, tall + 0.008, 0);
    // Een voetplaat met vier bouten.
    put(post, slab(0.17, 0.012, 0.17, 'flat', 0.003), surface('zink'), 0, 0.022, 0);
    for (const [dx, dz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) put(post, drum(0.009, 0.009, 0.016, 6), steel(), dx * 0.066, 0.034, dz * 0.066);

    // Van het oog aan de paal naar de ring in het doek: een spanner tussen twee stukjes kabel.
    const [from, to] = [new THREE.Vector3(x, corner.y + 0.03, z), new THREE.Vector3(corner.x, corner.y, corner.z)];
    const way = to.clone().sub(from);
    const long = way.length();
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize());
    const rig = group(root, 'spankabel', from.x, from.y, from.z);
    rig.quaternion.copy(turn);
    put(rig, drum(0.006, 0.006, long, 6), steel(), 0, long / 2, 0);
    for (const side of [-1, 1]) put(rig, drum(0.005, 0.005, long * 0.42, 6), steel(), side * 0.013, long * 0.5, 0);
    for (const end of [0.29, 0.71]) put(rig, slab(0.036, 0.016, 0.018, 'flat', 0.003), steel(), 0, long * end, 0);
    put(rig, new THREE.TorusGeometry(0.026, 0.006, 6, 16), steel(), 0, long + 0.012, 0);
    rig.traverse((part) => part instanceof THREE.Mesh && markLoose(part, 'cords'));
  });
}

/** Het doek zelf. De zoom en de hoeken zijn dubbel genaaid, en langs de randen zit wat grauwe aanslag. */
function sheet(rows: number): THREE.BufferGeometry {
  const [positions, uvs, colors, index]: [number[], number[], number[], number[]] = [[], [], [], []];
  const first = (row: number) => (row * (row + 1)) / 2;
  for (let row = 0; row <= rows; row++) {
    for (let i = 0; i <= row; i++) {
      const w: Weights = [1 - row / rows, (row - i) / rows, i / rows];
      const p = at(w);
      // Kleine plooien die vanuit de hoeken het doek in lopen.
      const near = Math.max(...w);
      const crease = 0.012 * smoothstep(near, 0.55, 0.95) * Math.sin(Math.atan2(w[1] - w[2], w[0] - w[1]) * 9 + w[2] * 14);
      positions.push(p.x, p.y + crease * (1 - smoothstep(near, 0.96, 1)), p.z);
      uvs.push(p.x, p.z);
      const dirt = 0.05 * Math.sin(p.x * 2.1 + p.z) * Math.sin(p.z * 1.7) + 0.1 * (1 - smoothstep(Math.min(...w), 0, 0.05));
      colors.push(1 - dirt, 1 - dirt, 1 - dirt * 1.3);
      if (row === rows) continue;
      const [p0, q0, q1] = [first(row) + i, first(row + 1) + i, first(row + 1) + i + 1];
      index.push(p0, q1, q0);
      if (i < row) index.push(p0, p0 + 1, q1);
    }
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  shape.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  shape.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  shape.setIndex(index);
  shape.computeVertexNormals();
  // De bovenkant moet omhoog wijzen.
  if (shape.attributes.normal!.getY(Math.floor(positions.length / 6)) < 0) {
    for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2]!, index[i + 1]!];
    shape.setIndex(index);
    shape.computeVertexNormals();
  }
  return shape;
}

/** Een smalle strook die het doek volgt. */
function strip(line: (t: number) => Weights, half: number, lift: number): THREE.BufferGeometry {
  const steps = isRich() ? 24 : 10;
  const [positions, uvs, index]: [number[], number[], number[]] = [[], [], []];
  for (let i = 0; i <= steps; i++) {
    const p = at(line(i / steps), lift);
    const way = at(line(Math.min(1, (i + 1) / steps))).sub(at(line(Math.max(0, (i - 1) / steps)))).normalize();
    for (const side of [-1, 1]) {
      positions.push(p.x - way.z * half * side, p.y, p.z + way.x * half * side);
      uvs.push(side * half, (i / steps) * 6);
    }
    if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  shape.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  shape.setIndex(index);
  shape.computeVertexNormals();
  return toned(shape, 0.8);
}
