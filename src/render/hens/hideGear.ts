import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { henShape } from '../animals/chicken';
import { JOINT } from '../animals/bird';
import { lerp, smooth } from '../animals/flesh';
import { inMetres, slab } from '../metric';
import { quality } from '../quality';
import { plain, surface } from '../surface';
import type { HenRig } from './rig';

const [CARD, FLAP, TAPE, INK, COMB, SKIN] = ['#ffe2b0', '#ffedc8', '#5a875e', '#54402c', '#a8332c', '#9b3f34'];
/** De doos om een kip die staat: halve breedte, onderrand, bovenrand, voorkant en achterkant. */
export const BOX = { half: 0.17, low: 0.104, high: 0.45, front: -0.192, back: 0.16 } as const;
const THICK = 0.006;
const DEPTH = BOX.back - BOX.front;
const [MID_Y, MID_Z] = [(BOX.low + BOX.high) / 2, (BOX.front + BOX.back) / 2];
/** De kijkspleet. */
const SLIT = { y: 0.356, wide: 0.17, high: 0.05 } as const;

const mesh = (parent: THREE.Object3D, shape: THREE.BufferGeometry, material: THREE.Material, casts = true) => {
  const made = new THREE.Mesh(shape, material);
  made.castShadow = casts;
  made.receiveShadow = true;
  parent.add(made);
  return made;
};

let legs: THREE.BufferGeometry | null = null;

/**
 * Van de kip zelf tekenen we alleen de poten: de rest zit in de doos en ziet niemand. Alle veren weglaten scheelt meer dan
 * de doos kost. De hoekpunten blijven gedeeld met de andere kippen, alleen de lijst met driehoekjes is van haar.
 */
export function onlyLegs(rig: HenRig): void {
  const bird = rig.root.children.find((part): part is THREE.SkinnedMesh => part instanceof THREE.SkinnedMesh)!;
  if (!legs) {
    const { geometry, ranges } = henShape('white');
    const [start, count] = ranges[quality().tier === 'laag' ? 'far' : 'near'];
    const index = geometry.index!;
    const { skinIndex, skinWeight, position } = geometry.attributes as Record<string, THREE.BufferAttribute>;
    const mine = new Set<number>([...JOINT.legs, ...JOINT.shanks, ...JOINT.feet]);
    const isLeg = (i: number) => {
      let share = 0;
      for (let k = 0; k < 4; k++) if (mine.has(skinIndex!.getComponent(i, k))) share += skinWeight!.getComponent(i, k);
      return share > 0.6 && position!.getY(i) < 0.15;
    };
    const kept: number[] = [];
    for (let i = start; i < Math.min(start + count, index.count); i += 3) {
      const corners = [0, 1, 2].map((k) => index.getX(i + k));
      if (corners.every(isLeg)) kept.push(...corners);
    }
    legs = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes)) legs.setAttribute(name, attribute);
    legs.morphAttributes = geometry.morphAttributes;
    legs.morphTargetsRelative = geometry.morphTargetsRelative;
    legs.setIndex(kept);
  }
  bird.geometry = legs;
  // Haar voeten zijn de grap. In de schaduw van de doos zou je ze amper zien.
  bird.receiveShadow = false;
  // Die van een gewone kip kiezen hoe fijn de veren zijn. Zij heeft er geen.
  bird.onBeforeRender = bird.onBeforeShadow = () => {};
}

/** Een platte tekening op een zijkant van de doos. */
function print(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const shape = (points: readonly (readonly [number, number])[]) => new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const side of [-1, 1]) {
    const put = (flat: THREE.BufferGeometry, z: number, y: number) => parts.push(inMetres(flat.rotateY((side * Math.PI) / 2).translate(side * (BOX.half + 0.0008), y, z)));
    // Deze kant boven. Ze draagt hem dus op zijn kop.
    for (const z of [-0.012, 0.042]) put(new THREE.ShapeGeometry(shape([[-0.006, 0.036], [0.006, 0.036], [0.006, -0.008], [0.02, -0.008], [0, -0.036], [-0.02, -0.008], [-0.006, -0.008]])), z + MID_Z, 0.205);
    put(new THREE.PlaneGeometry(0.11, 0.004), MID_Z + 0.015, 0.157);
    // Het handvat.
    const grip = new THREE.Shape();
    grip.absarc(-0.03, 0, 0.012, Math.PI / 2, -Math.PI / 2);
    grip.absarc(0.03, 0, 0.012, -Math.PI / 2, Math.PI / 2);
    put(new THREE.ShapeGeometry(grip, 8), MID_Z, 0.37);
  }
  return mergeGeometries(parts);
}

export interface Hideout {
  /** Alles wat met de doos meebeweegt. Draait en veert om het midden van haar lijf. */
  root: THREE.Group;
  /** Voor, achter, links en rechts. Nul is hoe ze normaal staan, positief is verder naar buiten. */
  flap(which: 0 | 1 | 2 | 3, angle: number): void;
  /** De kam boven de rand: hoogte erbij, en hoe hij hangt. */
  comb: THREE.Group;
  /** Haar ogen: hoogte in de spleet (0 is te zien, 1 is helemaal weg), waar ze naar kijken, en hoe ver ze dicht zijn. */
  peep(hidden: number, left: number, up: number, shut: number): void;
}

/** Zo staan de kleppen: voor en achter half naar binnen, opzij als vleugeltjes naar buiten. */
const FLAPS = [
  { at: [0, BOX.high, BOX.front], turn: 0, wide: BOX.half * 2 - 0.006, long: 0.082, lean: 0.95 },
  { at: [0, BOX.high, BOX.back], turn: Math.PI, wide: BOX.half * 2 - 0.006, long: 0.082, lean: -0.55 },
  { at: [-BOX.half, BOX.high, MID_Z], turn: Math.PI / 2, wide: DEPTH - 0.01, long: 0.088, lean: 1.12 },
  { at: [BOX.half, BOX.high, MID_Z], turn: -Math.PI / 2, wide: DEPTH - 0.01, long: 0.088, lean: 0.98 },
] as const;

/** Een kartonnen doos over haar heen, met een spleet om door te kijken en haar kam eruit. */
export function wearBox(rig: HenRig): Hideout {
  const root = rig.wear('body', new THREE.Group());
  const card = surface('karton', { tint: CARD, side: THREE.DoubleSide, alive: 'lijf' });
  const lighter = surface('karton', { tint: FLAP, side: THREE.DoubleSide, alive: 'lijf' });
  const tape = plain(TAPE, 0.42, 0, { side: THREE.DoubleSide, alive: 'lijf' });
  const ink = plain(INK, 0.95, 0, { alive: 'lijf' });
  const dark = plain('#0d0907', 1, 0, { side: THREE.DoubleSide, patches: 0, alive: 'lijf' });
  const height = BOX.high - BOX.low;

  const front = new THREE.Shape([[-BOX.half, BOX.low], [BOX.half, BOX.low], [BOX.half, BOX.high], [-BOX.half, BOX.high]].map(([x, y]) => new THREE.Vector2(x, y)));
  // Uitgeknipt met de keukenschaar, dus niet helemaal recht.
  const [w, h, y] = [SLIT.wide / 2, SLIT.high / 2, SLIT.y];
  front.holes.push(new THREE.Path([[-w, y - h * 0.8], [-w + 0.008, y + h * 0.9], [-0.03, y + h * 1.06], [0.02, y + h * 0.94], [w - 0.006, y + h * 1.05], [w, y - h * 0.9], [0.035, y - h * 1.06], [-0.04, y - h * 0.95]].map(([a, b]) => new THREE.Vector2(a, b))));
  mesh(root, mergeGeometries([
    inMetres(new THREE.ExtrudeGeometry(front, { depth: THICK, bevelEnabled: false }).translate(0, 0, BOX.front)),
    slab(BOX.half * 2, height, THICK, 'flat', 0.0012).translate(0, MID_Y, BOX.back - THICK / 2),
    ...[-1, 1].map((side) => slab(THICK, height, DEPTH - THICK * 2, 'flat', 0.0012).translate(side * (BOX.half - THICK / 2), MID_Y, MID_Z)),
  ].map((part) => (part.index ? part.toNonIndexed() : part))), card);
  mesh(root, print(), ink, false);
  // Binnenin is het donker: achter de spleet, onder de kleppen en van onderen.
  mesh(root, mergeGeometries([
    new THREE.PlaneGeometry(SLIT.wide + 0.05, 0.13).rotateY(Math.PI).translate(0, SLIT.y - 0.01, BOX.front + 0.05),
    new THREE.PlaneGeometry(BOX.half * 2 - THICK, DEPTH - THICK).rotateX(-Math.PI / 2).translate(0, BOX.high - 0.032, MID_Z),
    new THREE.PlaneGeometry(BOX.half * 2 - THICK, DEPTH - THICK).rotateX(Math.PI / 2).translate(0, BOX.low + 0.014, MID_Z),
  ]), dark, false);

  // Groen plakband: over de rand onderlangs, en een pleister op een scheur.
  const strip = (long: number, wide: number) => slab(long, wide, 0.0012, 'flat', 0.0004);
  mesh(root, mergeGeometries([
    strip(0.036, 0.13).translate(0.012, BOX.low + 0.066, BOX.front - 0.0008),
    strip(0.036, height + 0.001).translate(0, MID_Y, BOX.back + 0.0008),
    strip(0.036, 0.075).rotateX(Math.PI / 2).translate(0.012, BOX.low - 0.0008, BOX.front + 0.034),
    strip(0.085, 0.03).rotateZ(0.6).translate(-0.115, 0.19, BOX.front - 0.0008),
    strip(0.08, 0.03).rotateZ(-0.7).translate(-0.115, 0.19, BOX.front - 0.0014),
    // Om de hoek, waar de zijkant had losgelaten.
    ...[0.27, 0.145].map((at) => mergeGeometries([strip(0.05, 0.034).translate(BOX.half - 0.0245, at, BOX.front - 0.0008), strip(0.06, 0.034).rotateY(Math.PI / 2).translate(BOX.half + 0.0008, at, BOX.front + 0.029)])),
  ]), tape, false);

  const flaps = FLAPS.map(({ at, turn, wide, long }) => {
    const hinge = new THREE.Group();
    hinge.position.set(at[0], at[1], at[2]);
    hinge.rotation.set(0, turn, 0, 'YXZ');
    // Loopt een beetje taps toe, en de punt krult om.
    const shape = inMetres(new THREE.BoxGeometry(wide, long, 0.0045, 6, 8, 1).translate(0, long / 2, 0));
    const spots = shape.attributes.position!;
    for (let i = 0; i < spots.count; i++) {
      const t = spots.getY(i) / long;
      spots.setX(i, spots.getX(i) * lerp(1, 0.9, t));
      spots.setZ(i, spots.getZ(i) - smooth(0.25, 1.3, t) * 0.02 + Math.sin(spots.getX(i) * 24 + turn) * 0.002 * t);
    }
    shape.computeVertexNormals();
    mesh(hinge, shape, lighter);
    root.add(hinge);
    return hinge;
  });

  // Een flinke, zachte kam die boven de rand uitsteekt.
  const comb = new THREE.Group();
  comb.position.set(0, BOX.high - 0.034, -0.068);
  const teeth = new THREE.Shape();
  teeth.moveTo(-0.045, 0);
  teeth.quadraticCurveTo(-0.066, 0.06, -0.05, 0.082);
  teeth.quadraticCurveTo(-0.034, 0.088, -0.03, 0.068);
  teeth.quadraticCurveTo(-0.028, 0.102, -0.01, 0.112);
  teeth.quadraticCurveTo(0.008, 0.11, 0.009, 0.077);
  teeth.quadraticCurveTo(0.014, 0.1, 0.03, 0.1);
  teeth.quadraticCurveTo(0.044, 0.094, 0.037, 0.068);
  teeth.quadraticCurveTo(0.052, 0.08, 0.06, 0.066);
  teeth.quadraticCurveTo(0.064, 0.044, 0.05, 0);
  // De kam staat in de lengte, dus de tekening draait een kwartslag.
  const flesh = toCreasedNormals(new THREE.ExtrudeGeometry(teeth, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.0055, bevelSize: 0.005, bevelOffset: -0.004, bevelSegments: 4, curveSegments: 10 }).translate(0, 0, -0.002).rotateY(Math.PI / 2), 1.2);
  mesh(comb, flesh, plain(COMB, 0.55, 0, { alive: 'lijf' }));
  root.add(comb);

  const [RADIUS, APART, EYE_Z] = [0.0215, 0.028, BOX.front + 0.03];
  const eyes = new THREE.Group();
  const ball = new THREE.SphereGeometry(RADIUS, 24, 18);
  // De pool van een bol met rijen wijst naar voren, dus iris en pupil worden precies rond.
  const cap = (angle: number, size: number) => new THREE.SphereGeometry(RADIUS * size, 24, 8, 0, Math.PI * 2, 0, angle).rotateX(-Math.PI / 2);
  const paint = (shape: THREE.BufferGeometry, color: string) => {
    const { r, g, b } = new THREE.Color(color);
    const many = shape.attributes.position!.count;
    return shape.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: many }, () => [r, g, b]).flat(), 3));
  };
  const glint = new THREE.SphereGeometry(RADIUS * 0.17, 10, 8).translate(RADIUS * 0.3, RADIUS * 0.38, -RADIUS * 0.93);
  const look = mergeGeometries([paint(ball, '#f6f1e4'), paint(cap(0.78, 1.012), '#d98a2b'), paint(cap(0.47, 1.024), '#120c08'), paint(glint, '#ffffff')]);
  const shiny = plain('#ffffff', 0.16, 0, { vertexColors: true, patches: 0, alive: 'lijf' });
  const skin = plain(SKIN, 0.7, 0, { side: THREE.DoubleSide, alive: 'lijf' });
  // Een half schaaltje over elk oog. Ze klappen samen dicht, dus dat is één vorm.
  const shells = mergeGeometries([-1, 1].map((side) => new THREE.SphereGeometry(RADIUS * 1.09, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(side * APART, 0, 0)));
  const [lids, unders] = [mesh(eyes, shells, skin, false), mesh(eyes, shells, skin, false)];
  const globes = [-1, 1].map((side) => {
    const eye = new THREE.Group();
    eye.position.x = side * APART;
    eyes.add(eye);
    return mesh(eye, look, shiny, false);
  });
  root.add(eyes);

  return {
    root,
    comb,
    flap: (which, angle) => (flaps[which]!.rotation.x = -(FLAPS[which]!.lean + angle)),
    peep: (hidden, left, up, shut) => {
      eyes.position.set(left * 0.014, SLIT.y - 0.002 - hidden * 0.062, EYE_Z);
      eyes.visible = hidden < 0.97;
      for (const globe of globes) globe.rotation.set(up, left, 0, 'YXZ');
      // Het bovenste lid doet het meeste werk, het onderste komt er een stukje bij.
      lids.rotation.x = lerp(0.62, -0.95, shut);
      unders.rotation.x = Math.PI + lerp(-0.7, 0.42, shut);
    },
  };
}
