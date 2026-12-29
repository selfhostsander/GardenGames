import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { V3 } from '../animals/flesh';
import { plain } from '../surface';
import { pooled } from './pool';

/** Een gebogen lap: `at` geeft voor elke u (rondom) en v (van boven naar beneden) een punt. Rondom sluit hij vanzelf. */
export function wrap(around: number, down: number, at: (u: number, v: number) => V3, closed = true): THREE.BufferGeometry {
  const positions: number[] = [];
  const index: number[] = [];
  const across = closed ? around : around + 1;
  for (let j = 0; j <= down; j++) for (let i = 0; i < across; i++) positions.push(...at(i / around, j / down));
  for (let j = 0; j < down; j++) for (let i = 0; i < around; i++) {
    const [a, b] = [j * across + i, j * across + ((i + 1) % across)];
    index.push(a, a + across, b, b, a + across, b + across);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)).setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** Losse vormen van hetzelfde materiaal in één keer te tekenen. Zonder uv: alles wat ze aanhebben is effen. */
export function merged(parts: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergeGeometries(parts.map((part) => {
    const flat = part.index ? part.toNonIndexed() : part;
    for (const name of Object.keys(flat.attributes)) if (name !== 'position' && name !== 'normal') flat.deleteAttribute(name);
    return flat;
  }));
}

/** Een gesloten band van stof langs een ring. `ring` geeft een punt en de richting naar buiten. */
export function band(ring: (angle: number) => { at: V3; out: V3 }, wide: number, thick: number, around = 36): THREE.BufferGeometry {
  // De doorsnede: een plat ovaal, van de buitenkant bovenlangs weer terug.
  return wrap(8, around, (u, v) => {
    const { at, out } = ring(v * Math.PI * 2);
    const [side, up] = [Math.cos(u * Math.PI * 2), -Math.sin(u * Math.PI * 2)];
    const push = Math.sign(side) * Math.abs(side) ** 0.6 * thick;
    return [at[0] + out[0] * push, at[1] + Math.sign(up) * Math.abs(up) ** 0.5 * wide * 0.5 + out[1] * push, at[2] + out[2] * push];
  });
}

const part = (geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh => {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
};
/** Alles wat samen beweegt, in één tekenopdracht. */
export const bundle = (...parts: [THREE.BufferGeometry, THREE.MeshStandardMaterial][]): THREE.Group => new THREE.Group().add(pooled(parts));

/** Een haarband net boven haar ogen. De kam steekt er middenin bovenuit. */
export const headband = (color: string, wide = 0.0125): THREE.Mesh => part(band((a) => {
  const [x, z] = [Math.sin(a), -Math.cos(a)];
  return { at: [x * 0.0305, 0.4495 - z * 0.0055, -0.144 + z * 0.0365], out: [x, 0.15, z] };
}, wide, 0.0026), plain(color, 0.85));

const ellipsoid = (at: V3, size: V3, turn = 0): THREE.BufferGeometry => new THREE.SphereGeometry(1, 18, 12).scale(...(size as [number, number, number])).rotateY(turn).translate(...(at as [number, number, number]));

/** Een bokshandschoen voor de linkerkant (-1) of de rechterkant (1). De pols zit in de oorsprong en de vuist wijst naar min z. */
export function glove(side: number): THREE.Group {
  const leather = plain('#c0271c', 0.34);
  const white = plain('#f3eee4', 0.55);
  const dark = plain('#6f1510', 0.5);
  const fist = merged([
    ellipsoid([0, 0, -0.058], [0.042, 0.037, 0.044]),
    // De knokkels zijn dikker gevoerd dan de rug van de hand.
    ellipsoid([0, 0.008, -0.078], [0.039, 0.03, 0.03]),
    ellipsoid([-side * 0.036, -0.004, -0.053], [0.014, 0.015, 0.031], side * 0.22),
    wrap(16, 1, (u, v) => [Math.cos(u * Math.PI * 2) * (0.027 + v * 0.004), Math.sin(u * Math.PI * 2) * (0.025 + v * 0.004), 0.004 - v * 0.03]),
  ]);
  // De band loopt om de pols, dus zijn breedte ligt langs z.
  const wide = wrap(20, 5, (u, v) => {
    const [x, y] = [Math.cos(u * Math.PI * 2), Math.sin(u * Math.PI * 2)];
    const fat = [0, 0.0045, 0.0055, 0.0055, 0.0045, 0][Math.round(v * 5)]!;
    return [x * (0.0265 + fat), y * (0.0245 + fat), 0.018 - v * 0.026];
  });
  // De voering, zodat je niet in een lege handschoen kijkt.
  const lining = new THREE.CircleGeometry(0.0262, 18).scale(1, 0.93, 1).translate(0, 0, 0.012);
  const seam = new THREE.TorusGeometry(0.0395, 0.0011, 5, 28).rotateY(Math.PI / 2).scale(1, 0.93, 1.08).translate(side * 0.008, 0, -0.058);
  return bundle([fist, leather], [wide, white], [merged([seam, lining]), dark]);
}

/** Een bokserbroekje van satijn: een brede witte tailleband, twee wijde pijpen en een witte bies op de naad. */
export function shorts(color: string): THREE.Group {
  const [satin, white] = [plain(color, 0.42, 0, { side: THREE.DoubleSide }), plain('#efe8dc', 0.6, 0, { side: THREE.DoubleSide })];
  /** De taille loopt van voren iets op, en het lijf is van achteren dikker dan van voren. */
  const ring = (angle: number, down: number): V3 => {
    const [x, z] = [Math.sin(angle), -Math.cos(angle)];
    const [wide, front, back] = [0.1195 - down * 0.014, 0.162 - down * 0.056, 0.16 - down * 0.052];
    return [Math.sign(x) * Math.abs(x) ** 0.9 * wide, 0.188 - z * 0.012 - down * 0.062, z * (z < 0 ? front : back) + 0.004];
  };
  const hips = wrap(40, 6, (u, v) => ring(u * Math.PI * 2, v));
  const crotch = wrap(20, 3, (u, v) => {
    const [x, y, z] = ring(u * Math.PI * 2, 1);
    return [x * (1 - v), y - v * 0.004, z * (1 - v)];
  });
  const leg = (side: number, from: number, to: number, out = 0) => wrap(26, 5, (u, v) => {
    const down = from + (to - from) * v;
    const angle = u * Math.PI * 2;
    const fold = 1 + Math.sin(angle * 6 + side) * 0.045 * down;
    const wide = (0.05 + 0.006 * down + out) * fold;
    return [side * (0.05 + 0.006 * down) + Math.sin(angle) * wide, 0.165 - down * 0.066, 0.01 - Math.cos(angle) * (0.062 + 0.002 * down + out) * fold];
  });
  const stripe = (side: number) => wrap(1, 8, (u, v) => {
    const y = 0.19 - v * 0.09;
    return [side * (0.1205 - v * 0.0045), y, 0.004 + (u - 0.5) * 0.02 * side];
  }, false);
  const waist = band((a) => ({ at: ring(a, 0), out: [Math.sin(a), 0, -Math.cos(a)] }), 0.02, 0.004, 44);
  return bundle([merged([hips, crotch, ...[-1, 1].map((side) => leg(side, 0, 1))]), satin], [merged([waist, ...[-1, 1].flatMap((side) => [leg(side, 0.86, 1.02, 0.0016), stripe(side)])]), white]);
}

/** Een pleister over het kale stuk naast haar kam, met het gaasje in het midden. */
export function plaster(): THREE.Group {
  const strip = (turn: number) => {
    // Hij buigt mee met haar kop.
    const geometry = wrap(6, 10, (u, v) => {
      const [a, b] = [(v - 0.5) * 0.03, (u - 0.5) * 0.0098];
      const [y, z] = [a * Math.cos(turn) - b * Math.sin(turn), a * Math.sin(turn) + b * Math.cos(turn)];
      return [0.0318 - (y * y + z * z) * 16, y, z];
    }, false);
    return geometry;
  };
  const pad = new THREE.SphereGeometry(1, 10, 6).scale(0.0016, 0.0056, 0.0056).translate(0.0322, 0, 0);
  const group = bundle([merged([strip(0.75), strip(-0.75)]), plain('#d8a583', 0.75, 0, { side: THREE.DoubleSide })], [pad, plain('#e6c3a6', 0.8)]);
  return group;
}

/** Een boze wenkbrauw boven één oog. Draait om zijn eigen midden, zodat ze ook verbaasd kan kijken. */
export function brow(side: number): THREE.Group {
  const group = bundle([merged([0, 1, 2, 3].map((i) => {
    const t = i / 3 - 0.5;
    return ellipsoid([side * (0.0012 - Math.abs(t) * 0.002), 0, t * 0.026], [0.0045, 0.0052 - Math.abs(t) * 0.0024, 0.0078]);
  })), plain('#efe6d3', 0.9)]);
  group.position.set(side * 0.0212, 0.4492, -0.157);
  group.rotation.order = 'YXZ';
  group.rotation.y = side * -0.24;
  return group;
}

/** Sterretjes die boven haar kop rondgaan. */
export function stars(count: number): THREE.Group {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const [a, r] = [(i / 10) * Math.PI * 2, i % 2 ? 0.0105 : 0.024];
    if (i) shape.lineTo(Math.sin(a) * r, Math.cos(a) * r);
    else shape.moveTo(Math.sin(a) * r, Math.cos(a) * r);
  }
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.004, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 1 }).translate(0, 0, -0.002);
  const material = new THREE.MeshStandardMaterial({ color: '#f2c230', emissive: '#f0a800', emissiveIntensity: 0.7, roughness: 0.35 });
  const group = new THREE.Group();
  for (let i = 0; i < count; i++) {
    // Ze geven zelf licht, dus ze hebben geen schaduw.
    const star = new THREE.Mesh(geometry, material);
    star.position.set(Math.sin((i / count) * Math.PI * 2) * 0.09, i % 2 ? 0.012 : -0.006, Math.cos((i / count) * Math.PI * 2) * 0.09);
    group.add(star);
  }
  return group;
}

/** Zo lang is het touwtje van de bokszak, tot het midden van de zak. */
export const BAG = { rope: 0.335, radius: 0.047 } as const;

/** Haar bokszak in de kooi: een jutezakje vol stro aan een touwtje. Hangt aan zijn oorsprong. */
export function punchBag(): THREE.Group {
  const { rope, radius } = BAG;
  const sack = wrap(20, 12, (u, v) => {
    const a = u * Math.PI * 2;
    // Een dichtgebonden hals, en een buik die onderin uitzakt.
    const r = radius * (v < 0.12 ? 0.34 + v : Math.sin(Math.min(1, (v - 0.04) * 1.02) * Math.PI) ** 0.42) * (1 + 0.03 * Math.sin(a * 5 + v * 7));
    return [Math.sin(a) * (v === 1 ? 0 : r), 0.075 - v * 0.15 - rope, Math.cos(a) * (v === 1 ? 0 : r)];
  });
  const line = new THREE.CylinderGeometry(0.0028, 0.0028, rope - 0.07, 6).translate(0, -(rope - 0.07) / 2, 0);
  const straw = merged(Array.from({ length: 11 }, (_, i) => new THREE.CylinderGeometry(0.0012, 0.0012, 0.05, 4).translate(0, 0.02, 0).rotateX(0.35 + (i % 3) * 0.22).rotateY(i * 2.3).translate(0, 0.066 - rope, 0)));
  const tape = wrap(20, 2, (u, v) => [Math.sin(u * Math.PI * 2) * radius * 1.015, -0.004 - rope - v * 0.017, Math.cos(u * Math.PI * 2) * radius * 1.015]);
  return bundle([sack, plain('#a88a58', 0.95)], [merged([line, straw]), plain('#c9a552', 0.95)], [tape, plain('#b93427', 0.6)]);
}
