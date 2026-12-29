import * as THREE from 'three';
import { skeletonOf } from './animals/pelt';
import type { Gradual } from './animals/steps';
import { EYE, HINGE, childEyes, childSkin, eyeFabric, handShape, headParts, headShape } from './childHead';
import { childHair, childHat, hairFabric, hatFabric, hatParts } from './childHat';
import { ELBOW, SHOULDER, WRIST, clothFabrics, clothParts, sleeveClothes, type Garment } from './childClothes';
import { ABOVE_SHADOW } from './groundShadow';
import { createLeaf } from './leaf';
import { quality } from './quality';
import { shareCasters } from './shadowShaders';

const NECK = { y: 0.782, z: 0 };
/** Een kindje heeft een groot hoofd voor zijn lijf. */
const HEAD = 1.2;
/** Verder weg dan dit volstaat een eenvoudiger kindje. In meters. */
const FAR = 6;

interface Arm {
  shoulder: THREE.Group;
  elbow: THREE.Group;
  wrist: THREE.Group;
}

/** Hangt iets ergens aan, met een eenvoudiger versie voor veraf. Met een skelet buigt het mee. */
type Hang = (parent: THREE.Object3D, make: (isFine: boolean) => readonly Garment[], skeleton?: THREE.Skeleton) => THREE.Mesh[];

/** Kleedt een kindje aan. Alle kindjes delen dezelfde vormen en stoffen. */
export const hang: Hang = (parent, make, skeleton) => {
  const meshes: THREE.Mesh[] = [];
  const level = (isFine: boolean) => {
    const whole = new THREE.Object3D();
    for (const { shape, material } of make(isFine)) {
      const mesh = skeleton ? new THREE.SkinnedMesh(shape, material) : new THREE.Mesh(shape, material);
      if (mesh instanceof THREE.SkinnedMesh) mesh.bind(skeleton!, new THREE.Matrix4());
      mesh.name = 'kindje';
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.renderOrder = ABOVE_SHADOW;
      whole.add(mesh);
      meshes.push(mesh);
    }
    return whole;
  };
  const lod = new THREE.LOD();
  if (quality().tier === 'laag') lod.addLevel(level(false));
  else lod.addLevel(level(true)).addLevel(level(false), FAR, 0.08);
  shareCasters(lod);
  parent.add(lod);
  return meshes;
};

/**
 * Van elke stof een snippertje dat te klein is om te zien. De videokaart maakt een stof pas klaar als hij er iets van ziet. Een
 * kindje dat pas na een tijdje verschijnt, laat dit alvast zien, en dan hapert er straks niets.
 */
export function snippets(): THREE.Group {
  const root = new THREE.Group();
  const speck = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['skinWeight', 4]] as const) speck.setAttribute(name, new THREE.BufferAttribute(new Float32Array(size * 3).fill(name === 'position' ? 0 : 1), size));
  speck.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(12), 4));
  const cut = (materials: readonly THREE.Material[]) => () => materials.map((material): Garment => ({ shape: speck, material }));
  const skin = childSkin();
  hang(root, cut([skin, ...clothFabrics()]), skeletonOf(root, [root], []));
  hang(root, cut([skin, eyeFabric(), hatFabric()]));
  for (const hair of hang(root, cut([hairFabric()]))) hair.castShadow = false;
  const leaf = createLeaf();
  leaf.scale.setScalar(0.001);
  root.add(leaf);
  return root;
}

/** Al het rekenwerk voor een kindje. Wie dit eerst in stukjes laat doen, heeft het daarna in een paar milliseconden staan. */
export const childParts: readonly Gradual<unknown>[] = [...headParts, ...clothParts, ...hatParts];

/** Beide armen gebruiken dezelfde vormen. */
function shared(make: (isFine: boolean) => Garment): (isFine: boolean) => Garment {
  const made = new Map<boolean, Garment>();
  return (isFine) => {
    if (!made.has(isFine)) made.set(isFine, make(isFine));
    return made.get(isFine)!;
  };
}

export function joint(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  parent.add(group);
  return group;
}

export interface ChildTop { head: THREE.Group; jaw: THREE.Group; lids: THREE.Group; arms: [Arm, Arm] }

/** Alles wat aan de romp vastzit: het hoofd met de muts, en twee armen met handen. Links staat vooraan. */
export function headAndArms(parent: THREE.Object3D): ChildTop {
  const skin = childSkin();
  const head = new THREE.Group();
  const jaw = joint(head, ...HINGE);
  const lids = joint(head, 0, EYE.at[1], EYE.at[2]);
  hang(head, (isFine) => [{ shape: headShape(isFine), material: skin }], skeletonOf(head, [head, jaw, lids], []));
  hang(head, (isFine) => [childEyes(isFine), childHat(isFine)]);
  // Lokken die op elkaar schaduw geven, worden vlekkerig. Het hoofd eronder geeft al schaduw.
  for (const hair of hang(head, (isFine) => [childHair(isFine)])) hair.castShadow = false;
  head.position.set(0, NECK.y, NECK.z);
  head.scale.setScalar(HEAD);
  parent.add(head);

  const [sleeve, hand] = [shared(sleeveClothes), shared((isFine) => ({ shape: handShape(isFine), material: skin }))];
  const arms = [-1, 1].map((side) => {
    const shoulder = new THREE.Group();
    const elbow = joint(shoulder, ...ELBOW);
    const wrist = joint(elbow, WRIST[0] - ELBOW[0], WRIST[1] - ELBOW[1], WRIST[2] - ELBOW[2]);
    hang(shoulder, (isFine) => [sleeve(isFine)], skeletonOf(shoulder, [shoulder, elbow], []));
    hang(wrist, (isFine) => [hand(isFine)]);
    // De linkerarm is het spiegelbeeld van de rechter.
    const mirror = joint(parent, SHOULDER.x * side, SHOULDER.y, 0.004);
    mirror.scale.x = side;
    mirror.add(shoulder);
    return { shoulder, elbow, wrist };
  }) as [Arm, Arm];
  return { head, jaw, lids, arms };
}
