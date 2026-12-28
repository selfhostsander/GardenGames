import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createAnimal } from '../src/render/animals';
import { RaceCar } from '../src/render/cars/car';
import { DESIGNS } from '../src/render/cars/designs';
import { Kit } from '../src/render/cars/kit';
import { CABIN, outsideCabin } from '../src/render/cars/shell';
import { ANIMALS, type AnimalKind } from '../src/sim/animals';
import { CAR_COLORS, CAR_SIZE, CARS, type CarKind } from '../src/sim/cars';
import { fakeCanvas } from './fakeCanvas';
import { skinnedPoints } from './skinned';

beforeAll(() => {
  vi.stubGlobal('document', { createElement: () => fakeCanvas() });
});

const make = (kind: CarKind, number = 1) => new RaceCar({ kind, color: CAR_COLORS[0], number });
const seated = (car: CarKind, animal: AnimalKind) => {
  const model = createAnimal(animal);
  const made = make(car);
  made.enter(model, animal);
  for (let i = 0; i < 20; i++) made.update(1 / 30);
  return { car: made, model };
};
const skinOf = (car: RaceCar) => car.root.children.find((part): part is THREE.SkinnedMesh => part instanceof THREE.SkinnedMesh)!;

describe("de RC-auto's", () => {
  it('hebben elk een eigen naam, en acht kleuren die verschillen', () => {
    expect(new Set(CARS.map(({ name }) => name)).size).toBe(CARS.length);
    expect(CARS.length).toBeGreaterThanOrEqual(6);
    expect(new Set(CAR_COLORS).size).toBe(8);
  });

  it.each(CARS.map(({ kind }) => kind))('%s past in de botsvorm en staat op de grond', (kind) => {
    const car = make(kind);
    const antenna = DESIGNS[kind].antenna.y;
    // Alleen de antenne steekt er hoog bovenuit, en die blijft binnen de lengte.
    const box = new THREE.Box3().setFromPoints(skinnedPoints(skinOf(car)));
    expect(box.min.y).toBeGreaterThan(-0.004);
    expect(box.min.y).toBeLessThan(0.004);
    expect(box.max.x - box.min.x).toBeLessThanOrEqual(CAR_SIZE.width + 0.02);
    expect(box.max.z - box.min.z).toBeLessThanOrEqual(CAR_SIZE.length + 0.02);
    expect(box.max.z - box.min.z).toBeGreaterThan(CAR_SIZE.length - 0.05);
    expect(box.max.y).toBeLessThan(antenna + 0.36);
    car.dispose();
  });

  it.each(ANIMALS.map(({ kind }) => kind))('%s zit in elke auto goed', (animal) => {
    for (const { kind } of CARS) {
      const { car, model } = seated(kind, animal);
      const design = DESIGNS[kind];
      const { shell } = design.build(new Kit(design, new THREE.Color()));
      const floor = design.rim - CABIN.deep;
      const points = skinnedPoints(model.root);
      const where = `${animal} in ${kind}`;
      const low = Math.min(...points.map(({ y }) => y));
      // Niet door de vloer, en niet zwevend boven de rand.
      expect(low, where).toBeGreaterThan(floor);
      expect(low, where).toBeLessThan(design.rim - 0.03);
      // Kijkt er ruim bovenuit.
      const high = Math.max(...points.map(({ y }) => y));
      expect(high, where).toBeGreaterThan(design.rim + 0.15);
      expect(points.filter(({ y }) => y > design.rim).length / points.length, where).toBeGreaterThan(0.45);
      // Wat onder de rand zit, blijft binnen de kuip. Een enkel haartje of veertje mag de wand raken.
      const width = (z: number, y: number) => shell.side(z, y);
      const through = points.filter(({ x, y, z }) => outsideCabin(x, z) > 1.03 && Math.abs(z) < 0.4 && Math.abs(x) < width(z, y) && y < shell.top(x, z) - 0.008);
      expect(through.length / points.length, `${where}: ${JSON.stringify(through.slice(0, 3))}`).toBeLessThan(0.004);
      car.dispose();
    }
  }, 60_000);

  it('zet met dezelfde stand altijd hetzelfde neer, en gaat weer terug', () => {
    const car = make('buggy');
    const still = skinnedPoints(skinOf(car));
    const bend = { steer: 0.3, roll: 1.7, tilt: 0.08, bounce: 0.02, boost: 1, brake: true, time: 2 };
    car.pose(bend);
    const [first] = [skinnedPoints(skinOf(car))];
    car.pose({});
    expect(skinnedPoints(skinOf(car)).every((point, i) => point.distanceTo(still[i]!) < 1e-6)).toBe(true);
    car.pose(bend);
    expect(skinnedPoints(skinOf(car)).every((point, i) => point.distanceTo(first![i]!) < 1e-6)).toBe(true);
    expect(first!.some((point, i) => point.distanceTo(still[i]!) > 0.05)).toBe(true);
    car.dispose();
  });

  it('stuurt naar links, rolt vooruit en helt naar rechts', () => {
    const car = make('racer');
    const wheel = car['bones'][2]!;
    car.pose({ steer: 0.4, roll: 0.05, tilt: 0.1 });
    car.root.updateMatrixWorld(true);
    // Vooraan wijst het wiel naar links, en de bovenkant draait naar voren.
    expect(new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(0, wheel.rotation.y, 0)).x).toBeLessThan(0);
    expect(new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(wheel.rotation.x, 0, 0)).z).toBeLessThan(0);
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(car['bones'][1]!.getWorldQuaternion(new THREE.Quaternion())).x).toBeGreaterThan(0);
    car.dispose();
  });

  it('laat vlammen alleen zien bij de turbo', () => {
    const car = make('monster');
    const exhaust = car['exhaust'];
    expect(exhaust.visible).toBe(false);
    car.pose({ boost: 1 });
    expect(exhaust.visible).toBe(true);
    car.pose({ boost: 0 });
    expect(exhaust.visible).toBe(false);
    exhaust.traverse((part) => { if (part instanceof THREE.Mesh) expect(part.userData.loose).toBe('flame'); });
    car.dispose();
  });

  it('geeft het dier heel terug als het uitstapt', () => {
    const { car, model } = seated('pickup', 'hedgehog');
    expect(car.leave()).toBe(model);
    expect(model.root.parent).toBeNull();
    model.update({ x: 1, y: 0, z: 2, yaw: 0.5, speed: 0, pecks: 0 }, 0, 1 / 30);
    expect(model.root.position.x).toBeCloseTo(1);
    expect(car.leave()).toBeNull();
    car.dispose();
  });

  it.each(CARS.map(({ kind }) => kind))('%s geeft alles vrij wat van hem alleen is', (kind) => {
    const { car, model } = seated(kind, 'frog');
    const scene = new THREE.Scene().add(car.root);
    car.pose({ boost: 1 });
    // Wat een tweede auto ook gebruikt, is van alle auto's samen en blijft.
    const { car: other } = seated(kind, 'frog');
    const used = (root: THREE.Object3D) => {
      const found = new Set<THREE.EventDispatcher<{ dispose: object }>>();
      root.traverse((part) => {
        if (!(part instanceof THREE.Mesh)) return;
        const material = part.material as THREE.MeshStandardMaterial;
        for (const thing of [part.geometry, material, material.map]) if (thing) found.add(thing as never);
      });
      return found;
    };
    const riderOwns = used(model.root);
    const shared = used(other.root);
    const own = [...used(car.root)].filter((thing) => !shared.has(thing) && !riderOwns.has(thing));
    expect(own.length).toBeGreaterThanOrEqual(5);
    const gone = new Set<unknown>();
    for (const thing of [...own, ...riderOwns, ...shared]) thing.addEventListener('dispose', () => gone.add(thing));
    car.dispose();
    expect(own.filter((thing) => !gone.has(thing))).toEqual([]);
    expect(gone.size).toBe(own.length);
    expect(scene.children).toHaveLength(0);
    other.dispose();
  });
});
