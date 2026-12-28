import * as THREE from 'three';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { roundMaps } from '../src/maps/rounds';
import { LOOSE } from '../src/maps/loose';
import { RaceRound } from '../src/sim/race';
import { freshCar } from '../src/sim/raceCar';
import { fakeCanvas } from './fakeCanvas';
import { seeded } from './seeded';

const map = roundMaps.race;
let RaceStage: typeof import('../src/render/raceStage').RaceStage;
beforeAll(async () => {
  vi.stubGlobal('document', { createElement: fakeCanvas });
  ({ RaceStage } = await import('../src/render/raceStage'));
}, 30_000);
afterAll(() => vi.unstubAllGlobals());

it('zet elke auto met zijn dier neer, markeert alles wat los is en ruimt alles weer op', () => {
  const round = new RaceRound(map, [{ id: 0, animal: 'frog' }], seeded(2));
  const stage = new RaceStage();
  const info = { ...round.info(0), things: (['slak', 'kabouter', 'mol'] as const).map((kind, id) => ({ id, kind, owner: 0, x: 0, z: 9, yaw: 0, age: 0, short: false, from: 40, aside: 0 })) };
  stage.show(info, map);
  const cars = round.bodies.map(({ id, kind, state }, i) => ({ id, kind, x: state.x, y: state.y, z: state.z, yaw: state.yaw, speed: 3, car: { ...freshCar(), pot: i === 1 ? 3 : 0, laken: i === 2 ? 3 : 0, safe: i === 3 ? 2 : 0 } }));
  for (let i = 0; i < 30; i++) stage.update(cars, 1 / 30, false);
  expect(stage.roots).toHaveLength(8);
  for (const { id, x, z } of cars) expect(stage.positionOf(id)).toMatchObject({ x, z });
  // Negen kastjes, vier accu's, drie dingen en acht auto's.
  expect(stage.root.children).toHaveLength(24);
  for (const part of stage.root.children) if (!stage.roots.includes(part)) part.traverse((object) => object instanceof THREE.Mesh && expect(object.userData.loose).toBe('race'));
  expect(LOOSE).toHaveProperty('race');
  // Geraakte dingen verdwijnen even later.
  stage.show({ ...info, things: [] }, map);
  for (let i = 0; i < 60; i++) stage.update(cars, 1 / 30, false);
  expect(stage.root.children).toHaveLength(21);
  stage.show(null, map);
  expect(stage.root.children).toHaveLength(0);
}, 60_000);
