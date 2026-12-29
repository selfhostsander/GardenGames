import * as THREE from 'three';
import type { RaceMap } from '../maps/types';
import type { AnimalKind } from '../sim/animals';
import { CAR_COLORS, type CarKind } from '../sim/cars';
import { moleAt, type RaceInfo } from '../sim/race';
import { TOP_SPEED, isBoosted, type CarState } from '../sim/raceCar';
import { pickupsOf } from '../sim/raceCourse';
import { THING_TIME } from '../sim/raceItems';
import { createAnimal } from './animals';
import type { AnimalModel } from './animals/animal';
import { forgetBones } from './bones';
import { RaceCar } from './cars/car';
import { LooseAccu, NestBox, ThingView, potOver, sheetSail } from './raceItems';

/** Wat het beeld van één auto moet weten. */
export interface CarView {
  id: number;
  kind?: AnimalKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  life?: number;
  car?: CarState;
}

interface Driver {
  animal: AnimalKind;
  kind: CarKind;
  color: number;
  model: AnimalModel;
  car: RaceCar;
  pot: THREE.Group;
  sail: ReturnType<typeof sheetSail>;
  roll: number;
  speed: number;
  boost: number;
  brake: number;
}

/** Zo hoog wipt een mol je op. */
const MOLE_JUMP = 0.42;
const BLINKS = 6;
/** Zoveel meter van tevoren krijg je een waarschuwing. */
const MOLE_WARNING = 16;
/** Dichter dan zoveel meter bij de camera staat een auto in de weg. */
const IN_THE_WAY = 1.45;

/** De auto's met hun rijders, de nestkastjes en alles wat er op de baan ligt. Er staat alleen iets als er een race is. */
export class RaceStage {
  readonly root = new THREE.Group();
  private readonly drivers = new Map<number, Driver>();
  private readonly things = new Map<number, { view: ThingView; born: number; info: RaceInfo['things'][number] }>();
  private readonly boxes: { index: number; box: NestBox }[] = [];
  private readonly accus: { index: number; accu: LooseAccu }[] = [];
  private map: RaceMap | null = null;
  private race: RaceInfo | null = null;
  private time = 0;

  constructor() {
    this.root.name = 'race';
  }

  /** Alles wat er nu op de baan hoort te staan. Null als er geen race is. */
  show(race: RaceInfo | null, map: RaceMap): void {
    this.race = race;
    if (!race) return this.clear();
    if (this.map !== map) this.furnish(map);
    for (const info of race.things) if (!this.things.has(info.id)) {
      const view = new ThingView(info.kind, map, info.x, info.z, info.yaw);
      this.things.set(info.id, { view, born: this.time - info.age, info });
      this.root.add(view.root);
    }
    for (const [id, { view }] of this.things) if (!race.things.some((thing) => thing.id === id)) view.leave();
  }

  private furnish(map: RaceMap): void {
    this.clear();
    this.map = map;
    pickupsOf(map.track).forEach(({ x, z, isAccu }, index) => {
      const item = isAccu ? new LooseAccu() : new NestBox();
      item.root.position.set(x, map.terrain(x, z), z);
      this.root.add(item.root);
      if (item instanceof LooseAccu) this.accus.push({ index, accu: item });
      else {
        // Het deurtje kijkt tegen de rijrichting in.
        item.root.rotation.y = nearestYaw(map, x, z);
        this.boxes.push({ index, box: item });
      }
    });
  }

  update(cars: readonly CarView[], dt: number, isCalm: boolean): void {
    this.time += dt;
    const { race, map, time } = this;
    for (const [id, driver] of this.drivers) if (!cars.some((car) => car.id === id)) this.remove(id, driver);
    if (!race || !map) return;
    for (const view of cars) this.place(view, race, map, dt, isCalm);
    for (const { index, box } of this.boxes) box.update(race.taken.includes(index), dt);
    for (const { index, accu } of this.accus) accu.update(race.taken.includes(index), isCalm ? 0.8 : time);
    for (const [id, { view, born, info }] of this.things) {
      if (info.kind === 'mol' && !view.isLeaving) {
        const { x, z, yaw } = moleAt(map, info, Math.min(THING_TIME.mol, time - born));
        view.place(x, z, yaw);
      }
      if (view.update(dt)) continue;
      view.dispose();
      this.things.delete(id);
    }
  }

  private place(view: CarView, race: RaceInfo, map: RaceMap, dt: number, isCalm: boolean): void {
    const racer = race.racers.find(({ body }) => body === view.id);
    const { id, kind = 'pigeon', x, y, z, yaw, speed, car: state } = view;
    if (!racer || !state) return;
    let driver = this.drivers.get(id);
    if (driver && (driver.kind !== racer.car || driver.color !== racer.color || driver.animal !== kind)) {
      this.remove(id, driver);
      driver = undefined;
    }
    if (!driver) {
      const model = createAnimal(kind);
      const car = new RaceCar({ kind: racer.car, color: CAR_COLORS[racer.color]!, number: racer.color + 1 });
      car.enter(model, kind);
      driver = { animal: kind, kind: racer.car, color: racer.color, model, car, pot: potOver(), sail: sheetSail(), roll: 0, speed, boost: 0, brake: 0 };
      car.root.rotation.order = 'YXZ';
      car.root.add(driver.pot, driver.sail.root);
      this.drivers.set(id, driver);
      this.root.add(car.root);
    }
    const { car, pot, sail, model } = driver;
    const { time } = this;
    const pace = dt > 0 ? (speed - driver.speed) / dt : 0;
    driver.speed = speed;
    driver.roll += speed * dt;
    driver.boost += (Number(isBoosted(state)) - driver.boost) * Math.min(1, dt * 9);
    driver.brake = Math.max(0, pace < -5 ? 0.18 : driver.brake - dt);
    const share = Math.min(1, Math.abs(speed) / TOP_SPEED);
    // Een mol wipt je op, en op een slakkenspoor zwabbert je achterkant.
    const jump = state.hit === 'mol' ? Math.sin(Math.min(1, (1 - state.hitLeft) / 0.55) * Math.PI) * MOLE_JUMP : 0;
    const wobble = state.hit === 'slak' ? Math.sin(time * 15) * 0.28 : 0;
    car.root.position.set(x, y + jump, z);
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    const slope = (dx: number, dz: number) => Math.atan((map.terrain(x + dx * 0.3, z + dz * 0.3) - map.terrain(x - dx * 0.3, z - dz * 0.3)) / 0.6);
    car.root.rotation.set(slope(-sin, -cos) + jump * 0.5, yaw + wobble, slope(cos, -sin));
    const rattle = isCalm ? 0 : Math.sin(time * 41 + id) * 0.004 * share;
    car.pose({ steer: state.steer * 0.42, roll: driver.roll, tilt: state.steer * share * 0.09, bounce: rattle, boost: driver.boost, brake: driver.brake > 0, time });
    car.update(dt);
    pot.visible = state.pot > 0;
    model.root.visible = !pot.visible;
    sail.root.visible = state.laken > 0;
    if (sail.root.visible) sail.wave(isCalm ? 0 : time);
    // Knipperen begint als het effect van de treffer voorbij is.
    const blinks = state.safe > 0 && state.hitLeft === 0 && !isCalm;
    car.root.visible = !blinks || (state.safe * BLINKS) % 1 < 0.62;
  }

  /** Of er vlak achter deze auto een mol van een ander aankomt. */
  hasMoleBehind({ id, x, z, yaw }: { id: number; x: number; z: number; yaw: number }): boolean {
    return [...this.things.values()].some(({ view, info }) => {
      if (info.kind !== 'mol' || info.owner === id || view.isLeaving) return false;
      const [dx, dz] = [view.root.position.x - x, view.root.position.z - z];
      return Math.hypot(dx, dz) < MOLE_WARNING && Math.sin(yaw) * dx + Math.cos(yaw) * dz > 0;
    });
  }

  /** Waar een auto staat, voor een naam erboven. */
  positionOf(id: number): THREE.Vector3 | null {
    return this.drivers.get(id)?.car.root.position ?? null;
  }

  /** Een andere auto vlak voor de lens zou alles bedekken, dus die laat de camera even weg. */
  clearView(camera: THREE.Vector3, own: { x: number; z: number }): void {
    for (const { car: { root } } of this.drivers.values()) {
      if (Math.hypot(root.position.x - own.x, root.position.z - own.z) > 0.05 && root.position.distanceTo(camera) < IN_THE_WAY) root.visible = false;
    }
  }

  get roots(): THREE.Object3D[] {
    return [...this.drivers.values()].map(({ car }) => car.root);
  }

  clear(): void {
    for (const [id, driver] of [...this.drivers]) this.remove(id, driver);
    for (const { view } of this.things.values()) view.dispose();
    this.things.clear();
    for (const { box } of this.boxes.splice(0)) box.root.removeFromParent();
    for (const { accu } of this.accus.splice(0)) accu.root.removeFromParent();
    this.map = null;
  }

  private remove(id: number, { car, model, sail }: Driver): void {
    model.root.visible = true;
    forgetBones(model.root);
    sail.dispose();
    car.dispose();
    this.drivers.delete(id);
  }
}

function nearestYaw({ track }: RaceMap, x: number, z: number): number {
  let best = { away: Infinity, yaw: 0 };
  for (let i = 1; i < track.line.length; i++) {
    const [a, b] = [track.line[i - 1]!, track.line[i]!];
    const away = Math.hypot(a.x - x, a.z - z);
    if (away < best.away) best = { away, yaw: Math.atan2(a.x - b.x, a.z - b.z) };
  }
  return best.yaw;
}
