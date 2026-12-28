import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { parkourCourse } from '../maps/parkourCourse';
import { fences, sail } from '../maps/sail';
import { sailLayout } from '../maps/sailLayout';
import { bakeGarden } from './bake';
import { buildCourse } from './course';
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
  /** Zet de parkourbaan neer of haalt hem weg, bijvoorbeeld voor het podium. */
  setCourse(shown: boolean): void;
}

/** De Zeiltuin, met alles wat stilstaat samengevoegd. */
export function buildSail(): SailView {
  const { fence, course, ...view } = buildSailParts();
  // De baan moet in één keer weg kunnen, dus die gaat apart.
  course.removeFromParent();
  bakeGarden(view.root, [fence]);
  bakeGarden(course, []);
  slice(view.root);
  slice(course);
  lighten(view.root, [fence]);
  view.root.add(course);
  return view;
}

/** Elk voorwerp nog los en met zijn naam, voor de tests. */
export function buildSailParts(): SailView & { fence: THREE.Group; course: THREE.Group } {
  const root = new THREE.Group();
  root.name = 'Zeiltuin';
  buildGround(root);
  buildHouse(root);
  buildCloth(root);
  buildGreen(root);
  buildSeating(root);
  const fence = buildGate(root);
  const course = buildCourse(sail, parkourCourse);
  course.visible = false;
  root.add(course);

  let wanted = 0;
  let sunk = 0;
  return {
    root, fence, course,
    setCourse: (shown) => (course.visible = shown),
    setDoor: (open) => (wanted = Number(open)),
    update: (dt) => {
      if (sunk === wanted) return;
      sunk = wanted > sunk ? Math.min(1, sunk + dt / GATE_TIME) : Math.max(0, sunk - dt / GATE_TIME);
      fence.position.y = -sunk * sunk * (sailLayout.gate.height + 0.1);
      fence.visible = sunk < 1;
    },
  };
}

/** Een laag hek van latjes om de start, op de vlonder. */
function buildGate(root: THREE.Object3D): THREE.Group {
  const { gate: { height }, deck } = sailLayout;
  const random = randomFrom(83);
  const fence = group(root, 'hek om de start', 0, 0, 0);
  const parts: THREE.BufferGeometry[] = [];
  const high = height - deck.height;
  for (const { minX, maxX, minZ, maxZ } of fences) {
    const isAcross = maxX - minX > maxZ - minZ;
    const long = Math.max(maxX - minX, maxZ - minZ);
    const add = (w: number, h: number, d: number, along: number, y: number, at: number) =>
      parts.push(toned(timber(w, h, d, w > h ? 'long' : 'up', 0.004), between(random, 0.85, 1.1)).translate(along, y + deck.height, at)
        .rotateY(isAcross ? 0 : Math.PI / 2).translate((minX + maxX) / 2, 0, (minZ + maxZ) / 2));
    for (let along = -long / 2 + 0.06; along < long / 2 - 0.03; along += 0.115) {
      const tall = high - 0.03 + between(random, -0.012, 0.012);
      add(0.07, tall, 0.018, along, tall / 2, -0.022);
    }
    for (const y of [0.24, 0.72]) add(long - 0.01, 0.06, 0.028, 0, y, 0.002);
    for (const share of [-0.5, 0, 0.5]) add(0.07, high, 0.05, share * (long - 0.07), high / 2, 0.012);
  }
  put(fence, mergeGeometries(parts), wood()).name = fence.name;
  return fence;
}
