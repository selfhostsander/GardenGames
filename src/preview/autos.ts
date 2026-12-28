// Vaste plekken om de RC-auto's te bekijken. Hoort bij foto.ts.
import * as THREE from 'three';
import { garden } from '../maps/garden';
import { createAnimal } from '../render/animals';
import { RaceCar, type CarPose } from '../render/cars/car';
import { ANIMALS, type AnimalKind } from '../sim/animals';
import { CAR_COLORS, CARS, type CarKind } from '../sim/cars';

type Place = readonly [x: number, y: number, z: number];
export interface CarShot { from: Place; to: Place; view?: number; stage: () => THREE.Object3D; inGarden: true }
interface Parked { kind: CarKind; animal: AnimalKind; color: number; x: number; z: number; yaw: number; pose?: CarPose }

/** Zet auto's met een dier erin op het gras. */
function park(...cars: readonly Parked[]): THREE.Object3D {
  const stage = new THREE.Group();
  for (const { kind, animal, color, x, z, yaw, pose = {} } of cars) {
    const car = new RaceCar({ kind, color: CAR_COLORS[color % CAR_COLORS.length]!, number: color + 1 });
    car.enter(createAnimal(animal), animal);
    car.root.position.set(x, garden.terrain(x, z) + 0.02, z);
    car.root.rotation.y = yaw;
    car.pose({ time: 1.3 + color, ...pose });
    for (let i = 0; i < 20; i++) car.update(1 / 30);
    stage.add(car.root);
  }
  return stage;
}
const shot = (from: Place, to: Place, view: number, ...cars: readonly Parked[]): CarShot => ({ from, to, view, inGarden: true, stage: () => park(...cars) });

const RIDERS: Record<CarKind, AnimalKind> = { buggy: 'rabbit-brown', monster: 'rooster', oldtimer: 'chicken-white', racer: 'pigeon', pickup: 'hedgehog', tractor: 'frog' };
const Z = 2.3;

export const CAR_SHOTS: Record<string, CarShot> = {
  autos: shot([0, 1.25, 4.9], [0, 0.32, Z], 60, ...CARS.map(({ kind }, i) => ({ kind, animal: RIDERS[kind], color: i, x: (i - 2.5) * 0.82, z: Z, yaw: Math.PI - 0.55 }))),
  // Zoals een speler zijn eigen auto straks ziet.
  'autos-achter': shot([0, 1.0, 4.7], [0, 0.32, Z - 0.6], 55,
    { kind: 'pickup', animal: 'rabbit-lop', color: 0, x: 0, z: Z + 0.5, yaw: 0 }, { kind: 'racer', animal: 'chicken-brown', color: 1, x: -0.95, z: Z - 0.2, yaw: 0 },
    { kind: 'oldtimer', animal: 'pigeon', color: 2, x: 0.85, z: Z - 0.4, yaw: 0 }, { kind: 'monster', animal: 'hedgehog', color: 3, x: -0.2, z: Z - 1, yaw: 0 }),
  'autos-bocht': shot([1.05, 0.62, 3.65], [0, 0.24, Z], 38,
    { kind: 'buggy', animal: 'rabbit-brown', color: 4, x: -0.1, z: Z + 0.15, yaw: 0.35, pose: { steer: 0.38, tilt: 0.1, boost: 1, bounce: 0.012, roll: 0.4 } },
    { kind: 'racer', animal: 'rooster', color: 1, x: -0.75, z: Z - 0.75, yaw: 0.7, pose: { steer: 0.38, tilt: 0.1, boost: 0.8, roll: 0.2 } }),
  // Alle acht spelers tegelijk, om te meten of een telefoon het redt.
  'autos-acht': shot([0, 1.1, 4.9], [0, 0.3, Z - 0.4], 60, ...CAR_COLORS.map((_, i): Parked => ({ kind: CARS[i % CARS.length]!.kind, animal: ANIMALS[(i * 3) % ANIMALS.length]!.kind, color: i, x: ((i % 4) - 1.5) * 0.85, z: Z + 0.2 - Math.floor(i / 4) * 1.1, yaw: 0, pose: { boost: i % 2 } }))),
  'autos-remmen': shot([0.7, 0.6, 3.6], [0, 0.22, Z], 34, { kind: 'tractor', animal: 'rabbit-white', color: 2, x: 0, z: Z, yaw: -0.3, pose: { steer: -0.38, tilt: -0.08, brake: true } }),
  'autos-dieren': shot([0, 1.55, 4.9], [0, 0.22, Z - 0.1], 60, ...ANIMALS.map(({ kind }, i): Parked => {
    const back = i >= 6;
    return { kind: 'pickup', animal: kind, color: i, x: back ? (i - 8) * 0.86 : (i - 2.5) * 0.8, z: back ? Z - 0.95 : Z + 0.15, yaw: Math.PI - 0.5 };
  })),
};
for (const [i, { kind }] of CARS.entries()) {
  const car: Parked = { kind, animal: RIDERS[kind], color: i, x: 0, z: Z, yaw: 0 };
  CAR_SHOTS[`auto-${kind}`] = shot([-0.75, 0.68, 3.45], [0, 0.22, Z], 36, { ...car, yaw: Math.PI });
  CAR_SHOTS[`auto-${kind}-achter`] = shot([0.55, 0.72, 3.5], [0, 0.24, Z], 36, car);
}
/** Elk dier van opzij en van achteren, in de laagste auto. */
for (const { kind } of ANIMALS) {
  CAR_SHOTS[`auto-dier-${kind}`] = shot([1.35, 0.62, 3.6], [0, 0.27, Z], 38, { kind: 'racer', animal: kind, color: 1, x: -0.38, z: Z, yaw: 0.6 }, { kind: 'oldtimer', animal: kind, color: 2, x: 0.45, z: Z, yaw: Math.PI });
}
