import * as THREE from 'three';
import { JOINT } from '../animals/bird';
import { Coat, ink, spineOf } from '../animals/coat';
import { lerp, type V3 } from '../animals/flesh';
import { plumageMaterial } from '../animals/plumage';
import { atOnce } from '../animals/steps';
import { quality } from '../quality';
import { seededRandom } from '../textures';
import type { HenRig } from './rig';

/** Hier groeien de pluimen uit haar kop, vlak bij haar oren. Dit is de rechterkant. */
const ROOT: V3 = [0.0225, 0.4245, -0.134];
/** Van haar staart blijft alleen een bol pluimpje over. */
const RUMP = 0.3;

/** De oorpluim aan één kant. De lange veren zitten los van de korte, zodat de punten later zijn dan de rest. */
export interface Tuft { short: THREE.Group; long: THREE.Group }

const shapes = new Map<string, THREE.BufferGeometry>();

/** Losse veren die vanuit één punt schuin omhoog en opzij waaieren, en aan het eind omkrullen. Met de wortel op nul. */
function plume(side: number, isLong: boolean): THREE.BufferGeometry {
  const key = `${side} ${isLong}`;
  const known = shapes.get(key);
  if (known) return known;
  const rich = quality().tier !== 'laag';
  const coat = new Coat(seededRandom(isLong ? 12 : 29), rich);
  const random = seededRandom(isLong ? 5 : 8);
  const count = isLong ? (rich ? 11 : 6) : (rich ? 22 : 9);
  for (let i = 0; i < count; i++) {
    const a = (i + 0.5) / count;
    // Van schuin naar voren, via recht omhoog, tot plat naar achteren.
    const around = lerp(-0.85, 1.05, a) + (random() - 0.5) * 0.25;
    const rise = isLong ? lerp(1.22, 0.86, Math.abs(a - 0.45) * 2) + (random() - 0.5) * 0.2 : lerp(1.05, -0.25, (i * 0.618) % 1);
    const along: V3 = [side * Math.cos(rise) * Math.cos(around), Math.sin(rise), Math.cos(rise) * Math.sin(around) + 0.12];
    const length = isLong ? lerp(0.205, 0.145, Math.abs(a - 0.45) * 2) * (0.92 + random() * 0.16) : lerp(0.05, 0.088, random());
    // Buiten is de kant van haar kop, dus ze krullen ervan af.
    const line = spineOf({ at: [side * random() * 0.004, (random() - 0.5) * 0.006, (random() - 0.5) * 0.012], along, up: [-side * 0.75, 0.6, -around * 0.3], length, bend: isLong ? 1.05 + random() * 0.6 : 1 + random() * 0.8, sweep: side * (random() - 0.5) * 0.7 }, rich ? 9 : 5);
    const shade = 0.82 + random() * 0.18;
    coat.vane(line, {
      cell: 'sickle', width: isLong ? 0.022 : 0.017, taper: 0.7, camber: 0.35, columns: 2, loose: true, mirror: side < 0, level: 'solid', pull: [[0, 1]],
      // Diep in de pluim is het donkerder, en iets roomgeel.
      dab: (t) => ({ base: ink('#c9c3b6'), accent: ink('#cfcabf'), soft: 0.6, open: lerp(0.55, shade, Math.min(1, t * 2.5)) }),
    });
  }
  const { geometry } = atOnce(coat.build());
  geometry.morphAttributes = {};
  for (const name of ['skinIndex', 'skinWeight']) geometry.deleteAttribute(name);
  geometry.computeBoundingSphere();
  shapes.set(key, geometry);
  return geometry;
}

/** Aan elke kant een pluim die twee keer zo lang is als haar kop, zoals bij een araucana. Links en dan rechts. */
export function growTufts(rig: HenRig): readonly [Tuft, Tuft] {
  const grow = (side: number): Tuft => {
    const base = rig.wear('head', new THREE.Group());
    base.position.set(side * ROOT[0], ROOT[1], ROOT[2]);
    const [short, long] = [false, true].map((isLong) => {
      const group = new THREE.Group();
      const mesh = new THREE.Mesh(plume(side, isLong), plumageMaterial());
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
      base.add(group);
      return group;
    }) as [THREE.Group, THREE.Group];
    return { short, long };
  };
  return [grow(-1), grow(1)];
}

/** Een araucana heeft geen staart: de staartveren krimpen tot een pluimpje dat in het dons verdwijnt. */
export function dropTail(rig: HenRig): void {
  rig.root.traverse((part) => {
    if (part instanceof THREE.SkinnedMesh) part.skeleton.bones[JOINT.tail]!.scale.setScalar(RUMP);
  });
}
