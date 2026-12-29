import * as THREE from 'three';
import { GOODBYE_TIME } from '../sim/petryk';
import { mix } from './animals/clay';
import { skeletonOf } from './animals/pelt';
import type { Gradual } from './animals/steps';
import { BLINK, EYE, HINGE, SHUT, childEyes, childSkin, eyeFabric, handShape, headParts, headShape } from './childHead';
import { childHair, childHat, hairFabric, hatFabric, hatParts } from './childHat';
import { ELBOW, SHOULDER, WRIST, bodyClothes, clothFabrics, sleeveClothes, walkParts, type Garment } from './childClothes';
import { ABOVE_SHADOW, groundShadow, groundShadowMaterial } from './groundShadow';
import { quality } from './quality';

/** Hoe ver de bovenarm omhoog gaat bij het zwaaien, in radialen vanaf recht naar beneden. */
const WAVE = 2.45;
export const NECK = { y: 0.782, z: 0 };
/** Een kindje heeft een groot hoofd voor zijn lijf. */
const HEAD = 1.2;
/** Verder weg dan dit volstaat een eenvoudiger kindje. In meters. */
const FAR = 6;

/** Zoveel seconden duurt het vervagen, en het verschijnen op een nieuwe plek. */
const FADE_TIME = 0.7;

export interface ChildView {
  root: THREE.Group;
  /** `calling` is waar zolang het kindje roept. Met `leaving` zwaait het gedag, en daarna vervaagt het. */
  update(dt: number, calling: boolean, leaving?: boolean): void;
  /** Het staat net op een nieuwe plek, en komt daar langzaam tevoorschijn. */
  arrive(): void;
}

/** Zoveel is er van een kindje te zien, van 0 tot 1. */
type Solid = { value: number };
type Hooks = Pick<THREE.Material, 'onBeforeCompile' | 'customProgramCacheKey'>;
/** Hoe een materiaal eruitzag voordat het meedeed met vervagen. */
const plainly = new WeakMap<THREE.Material, Hooks>();

/** Laat een materiaal meedoen met het vervagen: er vallen steeds meer beeldpunten uit, net als bij een dier vlak voor de camera. */
function fades<M extends THREE.Material>(material: M, solid: Solid): M {
  if (plainly.has(material)) return material;
  const { onBeforeCompile, customProgramCacheKey } = material;
  plainly.set(material, { onBeforeCompile, customProgramCacheKey });
  material.onBeforeCompile = (shader, renderer) => {
    onBeforeCompile.call(material, shader, renderer);
    shader.uniforms.childSolid = solid;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float childSolid;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if ( childSolid < 1.0 && fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) >= childSolid ) discard;`);
  };
  material.customProgramCacheKey = () => `${customProgramCacheKey.call(material)} vervaagt`;
  return material;
}

/** Dezelfde stof nog een keer, los van de eerste. De plaatjes en de shader blijven gedeeld. */
function twinOf<M extends THREE.Material>(material: M): M {
  const { onBeforeCompile, customProgramCacheKey } = plainly.get(material) ?? material;
  const { defines, onBeforeRender } = material as M & { defines?: Record<string, unknown> };
  return Object.assign(material.clone() as M, { onBeforeCompile, customProgramCacheKey, onBeforeRender, ...(defines && { defines: { ...defines } }) });
}

interface Arm {
  shoulder: THREE.Group;
  elbow: THREE.Group;
  wrist: THREE.Group;
}

/** Hangt iets ergens aan, met een eenvoudiger versie voor veraf. Met een skelet buigt het mee. */
type Hang = (parent: THREE.Object3D, make: (isFine: boolean) => readonly Garment[], skeleton?: THREE.Skeleton) => THREE.Mesh[];

/** Eén kindje kleedt zich aan. Alles wat hiermee hangt, vervaagt samen met `solid`. */
function dressing(solid: Solid, own: <M extends THREE.Material>(material: M) => M): Hang {
  /** Hiermee tekent de zon zijn schaduw, zodat die tegelijk vervaagt. */
  const shade = fades(new THREE.MeshDepthMaterial(), solid);
  return (parent, make, skeleton) => {
    const meshes: THREE.Mesh[] = [];
    const level = (isFine: boolean) => {
      const whole = new THREE.Object3D();
      for (const { shape, material } of make(isFine)) {
        const cloth = fades(own(material), solid);
        const mesh = skeleton ? new THREE.SkinnedMesh(shape, cloth) : new THREE.Mesh(shape, cloth);
        mesh.customDepthMaterial = shade;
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
    parent.add(lod);
    return meshes;
  };
}

/** Het kindje in de ronde vervaagt als het verhuist. Een ander kindje heeft daar geen last van: dat krijgt zijn eigen stoffen. */
const SOLID: Solid = { value: 1 };
const inRound = dressing(SOLID, (material) => material);
export const dressTwin = (): Hang => {
  const twins = new Map<THREE.Material, THREE.Material>();
  return dressing({ value: 1 }, <M extends THREE.Material>(material: M) => {
    if (!twins.has(material)) twins.set(material, twinOf(material));
    return twins.get(material) as M;
  });
};

/**
 * Van elke stof een snippertje dat te klein is om te zien. De videokaart maakt een stof pas klaar als hij er iets van ziet. Een
 * kindje dat pas na een tijdje verschijnt, laat dit alvast zien, en dan hapert er straks niets.
 */
export function snippets(hang: Hang): THREE.Group {
  const root = new THREE.Group();
  const speck = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['skinWeight', 4]] as const) speck.setAttribute(name, new THREE.BufferAttribute(new Float32Array(size * 3).fill(name === 'position' ? 0 : 1), size));
  speck.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(12), 4));
  const cut = (materials: readonly THREE.Material[]) => () => materials.map((material): Garment => ({ shape: speck, material }));
  const skin = childSkin();
  hang(root, cut([skin, ...clothFabrics()]), skeletonOf(root, [root], []));
  hang(root, cut([skin, eyeFabric(), hatFabric()]));
  for (const hair of hang(root, cut([hairFabric()]))) hair.castShadow = false;
  return root;
}

/** Al het rekenwerk voor een kindje dat loopt. Wie dit eerst in stukjes laat doen, heeft het daarna in een paar milliseconden staan. */
export const childParts: readonly Gradual<unknown>[] = [...headParts, ...walkParts, ...hatParts];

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
export function headAndArms(parent: THREE.Object3D, hang: Hang): ChildTop {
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

/** Het kindje dat om het slablaadje roept, in een trui, een tuinbroek en laarsjes. Kijkt net als de dieren naar -z. */
export function createChild(): ChildView {
  const root = new THREE.Group();
  root.name = 'kindje';
  const underneath = groundShadowMaterial(0.5);
  const { opacity } = underneath;
  const shadow = groundShadow(new THREE.PlaneGeometry(0.75, 0.75).rotateX(-Math.PI / 2), underneath);
  shadow.position.y = 0.012;
  const body = new THREE.Group();
  root.add(shadow, body);
  inRound(body, bodyClothes);
  const { head, jaw, lids, arms: [left, right] } = headAndArms(body, inRound);

  let time = 0;
  let excited = 0;
  let waving = 0;
  let solid = 1;
  /** Hoelang het al gedag zwaait. */
  let goodbye = 0;
  return {
    root,
    arrive() {
      solid = 0;
    },
    update(dt, calling, leaving = false) {
      time += dt;
      goodbye = leaving ? goodbye + dt : 0;
      const isGoing = goodbye > GOODBYE_TIME - FADE_TIME;
      solid = Math.min(1, Math.max(0, solid + (isGoing ? -dt : dt) / FADE_TIME));
      SOLID.value = solid;
      body.visible = solid > 0;
      underneath.opacity = opacity * solid;
      waving += (Number(calling || leaving) - waving) * Math.min(1, dt * 8);
      excited += (Number(calling) - excited) * Math.min(1, dt * 8);
      body.position.y = Math.abs(Math.sin(time * 7)) * 0.045 * excited;
      right.shoulder.rotation.z = mix(0.17, WAVE + Math.sin(time * 11) * 0.06, waving);
      right.elbow.rotation.z = (0.3 + Math.sin(time * 11 + 0.4) * 0.38) * waving;
      // Bij het zwaaien draait de handpalm naar voren.
      right.wrist.rotation.y = mix(0.35, Math.PI / 2, waving);
      left.shoulder.rotation.z = 0.17 + Math.sin(time * 1.6) * 0.03;
      left.wrist.rotation.y = 0.35;
      head.rotation.z = Math.sin(time * 1.3) * 0.05 + Math.sin(time * 7) * 0.06 * excited;
      head.rotation.y = Math.sin(time * 0.7) * 0.25 * (1 - excited);
      // Op een kier is een glimlach, open is roepen.
      const open = mix(0.26, 0.45 + 0.55 * Math.abs(Math.sin(time * 9)), excited);
      jaw.rotation.x = SHUT * (1 - open);
      // Om de paar seconden even knipperen.
      const since = (time * 0.29 + Math.sin(time * 0.11) * 0.3 + 0.3) % 1;
      const shut = Math.max(0, 1 - Math.abs(since - 0.03) / 0.025);
      lids.rotation.x = -BLINK * shut;
      // Halverwege rekken buigt een ooglid anders door de oogbol heen.
      lids.scale.set(1, 1 + 0.1 * shut, 1 + 0.1 * shut);
    },
  };
}
