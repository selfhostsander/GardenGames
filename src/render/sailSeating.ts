import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seating } from '../maps/sailSeating';
import { softBlock } from './craft';
import type { Grain } from './metric';
import { surface } from './surface';
import { between, group, heads, isRich, nailHead, put, randomFrom, timber, toned, wood } from './yard/kit';

const twice = [-1, 1] as const;
const random = randomFrom(219);
/** Teakhout, elke lat net een andere tint. */
const lath = (w: number, h: number, d: number, x: number, y: number, z: number, grain: Grain = 'long') => {
  const tone = between(random, 0.84, 1.1);
  return toned(timber(w, h, d, grain, 0.006), new THREE.Color(tone * 1.06, tone * 0.93, tone * 0.76)).translate(x, y, z);
};

/** Een teakhouten tafel met zes stoelen, onder het schaduwdoek. */
export function buildSeating(root: THREE.Object3D): void {
  const set = group(root, 'tuinset', seating.x, 0, seating.z);
  buildTable(group(set, 'tuintafel'));
  for (const { x, z, turn } of seating.chairs) buildChair(group(set, 'tuinstoel', x, 0, z, turn));
}

function buildTable(parent: THREE.Group): void {
  const { width, depth, top, thick, leg, inset } = seating.table;
  const [x, z] = [width / 2 - inset, depth / 2 - inset];
  const parts: THREE.BufferGeometry[] = [];
  // Kopse latten aan de uiteinden, met daartussen de latten van het blad.
  const end = 0.09;
  for (const side of twice) parts.push(lath(end, thick, depth, side * (width / 2 - end / 2), top - thick / 2, 0));
  const slats = 9;
  const each = depth / slats;
  for (let i = 0; i < slats; i++) parts.push(lath(width - end * 2 - 0.008, thick - 0.002, each - 0.007, 0, top - thick / 2 - 0.001, -depth / 2 + (i + 0.5) * each));
  for (const side of twice) {
    parts.push(lath(x * 2 - leg, 0.07, 0.024, 0, top - thick - 0.035, side * z));
    parts.push(lath(0.024, 0.07, z * 2 - leg, side * x, top - thick - 0.035, 0));
    for (const other of twice) parts.push(lath(leg, top - thick, leg, side * x, (top - thick) / 2, other * z, 'up'));
  }
  put(parent, mergeGeometries(parts), wood()).name = parent.name;
  if (!isRich()) return;
  const screws = twice.flatMap((side) => Array.from({ length: slats }, (_, i) => [side * (width / 2 - end / 2), -(-depth / 2 + (i + 0.5) * each), 0] as const));
  put(parent, heads(screws, 0.005).rotateX(-Math.PI / 2), nailHead(), 0, top + 0.0006, 0).name = parent.name;
}

/** Een stoel met armleuningen, een rug van latten en een kussen. Hij kijkt naar +z. */
function buildChair(parent: THREE.Group): void {
  const { width, depth, seat, back, arm, leg, lean } = seating.chair;
  const [x, z] = [width / 2 - leg / 2, depth / 2 - leg / 2];
  const parts: THREE.BufferGeometry[] = [];
  for (const side of twice) {
    parts.push(lath(leg, arm - 0.028, leg, side * x, (arm - 0.028) / 2, z, 'up'));
    parts.push(lath(leg, seat, leg, side * x, seat / 2, -z, 'up'));
    parts.push(lath(0.055, 0.028, depth + 0.02, side * x, arm - 0.014, 0));
    parts.push(lath(0.022, 0.055, z * 2 - leg, side * x, seat - 0.045, 0));
  }
  for (const side of twice) parts.push(lath(x * 2 - leg, 0.055, 0.022, 0, seat - 0.045, side * z));
  const slats = 6;
  for (let i = 0; i < slats; i++) parts.push(lath(width - leg * 2 - 0.006, 0.018, depth / slats - 0.012, 0, seat - 0.009, -depth / 2 + ((i + 0.5) * depth) / slats));

  // De rug scharniert op de zitting en helt naar achteren.
  const tall = back - seat;
  const rest = [...twice.map((side) => lath(leg, tall, 0.032, side * x, tall / 2, 0, 'up')), lath(x * 2 - leg, 0.06, 0.024, 0, tall - 0.035, 0), lath(x * 2 - leg, 0.045, 0.022, 0, 0.06, 0)];
  const bars = 6;
  for (let i = 0; i < bars; i++) rest.push(lath(0.038, tall - 0.14, 0.014, ((i + 0.5) / bars - 0.5) * (x * 2 - leg), tall / 2 + 0.01, 0, 'up'));
  parts.push(...rest.map((shape) => shape.rotateX(-lean).translate(0, seat - 0.005, -z)));
  put(parent, mergeGeometries(parts), wood()).name = parent.name;

  const [wide, deep, high] = [width - leg * 2 - 0.02, depth - 0.07, 0.05];
  const cushion = softBlock([wide, high, deep], isRich() ? [14, 4, 14] : [6, 2, 6], 0.02, (p) => {
    // Bol in het midden, plat aan de rand.
    if (p.y > 0) p.y += 0.012 * (1 - (2 * p.x / wide) ** 2) * (1 - (2 * p.z / deep) ** 2);
  });
  put(parent, cushion, surface('canvas', { tint: '#8d9a78' }), 0, seat + high / 2 + 0.005, 0.025).name = parent.name;
}
