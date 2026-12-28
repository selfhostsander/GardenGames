import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sailLayout } from '../maps/sailLayout';
import { bakeGarden } from './bake';
import { buildCloth } from './sailCloth';
import { buildGreen } from './sailGreen';
import { buildGround } from './sailGround';
import { buildHouse } from './sailHouse';
import { buildSeating } from './sailSeating';
import { between, group, lighten, put, randomFrom, slice, timber, toned, wood } from './yard/kit';

/** Zoveel seconden doet het hek erover om in de grond te zakken. */
const GATE_TIME = 0.7;

export interface SailView {
  root: THREE.Group;
  /** Laat het hek zakken, of zet het weer neer. */
  setDoor(open: boolean): void;
  update(dt: number): void;
}

/** De Zeiltuin, met alles wat stilstaat samengevoegd. */
export function buildSail(): SailView {
  const { fence, ...view } = buildSailParts();
  bakeGarden(view.root, [fence]);
  slice(view.root);
  lighten(view.root, [fence]);
  return view;
}

/** Elk voorwerp nog los en met zijn naam, voor de tests. */
export function buildSailParts(): SailView & { fence: THREE.Group } {
  const root = new THREE.Group();
  root.name = 'Zeiltuin';
  buildGround(root);
  buildHouse(root);
  buildCloth(root);
  buildGreen(root);
  buildSeating(root);
  const fence = buildGate(root);

  let wanted = 0;
  let sunk = 0;
  return {
    root, fence,
    setDoor: (open) => (wanted = Number(open)),
    update: (dt) => {
      if (sunk === wanted) return;
      sunk = wanted > sunk ? Math.min(1, sunk + dt / GATE_TIME) : Math.max(0, sunk - dt / GATE_TIME);
      fence.position.y = -sunk * sunk * (sailLayout.gate.height + 0.1);
      fence.visible = sunk < 1;
    },
  };
}

/** Een laag hek van latjes, over de hele breedte voor het terras. */
function buildGate(root: THREE.Object3D): THREE.Group {
  const { bounds: { minX, maxX }, gate: { z, height } } = sailLayout;
  const random = randomFrom(83);
  const fence = group(root, 'hek voor het terras', 0, 0, z);
  const parts: THREE.BufferGeometry[] = [];
  const add = (w: number, h: number, d: number, x: number, y: number, at: number) =>
    parts.push(toned(timber(w, h, d, w > h ? 'long' : 'up', 0.004), between(random, 0.85, 1.1)).translate(x, y, at));
  for (let x = minX + 0.05; x < maxX; x += 0.115) {
    const tall = height - 0.03 + between(random, -0.012, 0.012);
    add(0.07, tall, 0.018, x, tall / 2, -0.022);
  }
  const bays = 6;
  const wide = (maxX - minX) / bays;
  for (let i = 0; i < bays; i++) for (const y of [0.24, 0.72]) add(wide - 0.004, 0.06, 0.028, minX + (i + 0.5) * wide, y, 0.002);
  for (let i = 0; i <= bays; i++) add(0.07, height, 0.05, Math.min(maxX - 0.04, Math.max(minX + 0.04, minX + i * wide)), height / 2, 0.012);
  put(fence, mergeGeometries(parts), wood()).name = fence.name;
  return fence;
}
