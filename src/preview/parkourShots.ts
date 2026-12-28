import * as THREE from 'three';
import { obstacleOf, topOf } from '../maps/course';
import { parkourCourse } from '../maps/parkourCourse';
import { bakeGarden } from '../render/bake';
import { buildCourse } from '../render/course';
import { inMetres, slab } from '../render/metric';
import { surface } from '../render/surface';
import type { AnimalKind } from '../sim/animals';
import { emptyField, parkourField } from './parkourField';

/** Foto's van de parkourbaan op een kaal testveld, zolang de echte tuin er nog niet is. */
function stage(): THREE.Object3D {
  const root = new THREE.Group();
  const grass = new THREE.PlaneGeometry(40, 40, 160, 160).rotateX(-Math.PI / 2);
  const { position } = grass.attributes;
  for (let i = 0; i < position!.count; i++) position!.setY(i, emptyField.terrain(position!.getX(i), position!.getZ(i)));
  grass.computeVertexNormals();
  root.add(new THREE.Mesh(inMetres(grass), surface('grasgrond')));
  const deck = new THREE.Mesh(slab(7, 0.15, 3.5, 'long'), surface('houtOud'));
  deck.position.set(0.5, 0.075, -8.25);
  const terrace = new THREE.Mesh(slab(12, 0.02, 4), surface('tegel'));
  terrace.position.set(0, 0.005, 8);
  root.add(deck, terrace);
  root.traverse((object) => (object.receiveShadow = true));
  const course = buildCourse(emptyField, parkourCourse);
  bakeGarden(course, []);
  root.add(course);
  return root;
}

/** Een dier op een ding, met zijn kop naar het volgende. */
function standing(kind: AnimalKind, id: string, to: string) {
  const [here, next] = [obstacleOf(parkourCourse, id), obstacleOf(parkourCourse, to)];
  const y = topOf(emptyField, here);
  return { kind, x: here.x, z: here.z, yaw: Math.atan2(here.x - next.x, here.z - next.z), doing: () => ({ y }) };
}
const base = { map: parkourField, stage };
const seen = (kind: AnimalKind, id: string, to: string) => ({ ...base, follow: { pitch: 0.3, side: 1 as const }, animals: [standing(kind, id, to)] });

export const PARKOUR = {
  'parkour-boven': { ...base, from: [0, 21, 6] as const, to: [0, 0, 0.3] as const, view: 55, animals: [] },
  'parkour-overzicht': { ...base, from: [-7.5, 4.2, -9] as const, to: [0.5, 0.4, 0.5] as const, view: 60, animals: [standing('rabbit-white', 'regenton', 'compostbak'), standing('pigeon', 'plank1', 'oppottafel')] },
  'parkour-start': { ...base, from: [-2.9, 1.5, -9.6] as const, to: [2.5, 0.6, -7.4] as const, view: 60, animals: [standing('chicken-brown', 'krat', 'tuintafel')] },
  'parkour-baan1': { ...base, from: [1.2, 1.9, -7.4] as const, to: [-0.3, 0.7, -4.4] as const, view: 75, animals: [standing('pigeon', 'pot2', 'plank1')] },
  'parkour-baan2': { ...base, from: [0.2, 2.1, -5] as const, to: [0.1, 0.7, -2] as const, view: 85, animals: [standing('frog', 'rondetafel', 'muurtje')] },
  'parkour-baan3': { ...base, from: [0.4, 2.2, -2.2] as const, to: [0.1, 0.8, 0.7] as const, view: 85, animals: [standing('hedgehog', 'balk1', 'houtstapel')] },
  'parkour-baan4': { ...base, from: [0, 2.4, 0.4] as const, to: [0, 0.9, 3.2] as const, view: 85, animals: [standing('rabbit-brown', 'paal3', 'paal4')] },
  'parkour-toren': { ...base, from: [0.6, 2.7, 3.2] as const, to: [-3, 1.5, 7] as const, view: 65, animals: [standing('rooster', 'stam4', 'balk3')] },
  'parkour-speler-plank': seen('pigeon', 'plank1', 'oppottafel'),
  'parkour-speler-keuze': seen('rabbit-white', 'houtstapel', 'hok'),
  'parkour-speler-paal': seen('chicken-brown', 'paal2', 'paal3'),
  'parkour-speler-einde': seen('rabbit-brown', 'balk3', 'speeltoren'),
};
