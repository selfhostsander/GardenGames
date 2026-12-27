import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { wheat } from '../src/maps/wheat';
import { wheatLayout } from '../src/maps/wheatLayout';
import type { WheatView } from '../src/render/wheat';
import { NO_INPUT, PIGEON_RADIUS, STEP, resolveCollisions, spawnPigeon, stepPigeon, type PigeonState } from '../src/sim/pigeon';
import { CROWD, Ceremony, DEPTH, TURN_ROOM, WIDEST, placeAt } from '../src/sim/podium';
import { isOver } from '../src/sim/shape';
import { freshStamina } from '../src/sim/stamina';
import { fakeCanvas } from './fakeCanvas';
import { findGaps } from './gaps';

const { bounds, startLine, finishLine, girl } = wheatLayout;
const at = (x: number, z: number): PigeonState => ({ ...spawnPigeon(wheat, 0), x, z, y: 0 });
const isFree = (map: typeof wheat | typeof wheat.start.open, x: number, z: number) => {
  const free = resolveCollisions(x, z, PIGEON_RADIUS, map, 0);
  return Math.hypot(free.x - x, free.z - z) < 1e-9;
};

/** Gaat rechtdoor naar het meisje, en rent zo veel als het balkje toelaat. Geeft het aantal seconden. */
function runTime(sprints: boolean): number {
  let self: PigeonState = { ...at(startLine, 5), stamina: freshStamina() };
  for (let i = 0; i < 90 / STEP; i++) {
    self = stepPigeon(self, { ...NO_INPUT, yaw: Math.PI / 2, moveX: -1, sprint: sprints }, wheat.start.open);
    if (self.x <= finishLine) return i * STEP;
  }
  return Infinity;
}

describe('de Tarwetuin', () => {
  it('zet alle vijftien naast elkaar achter de startlijn, met ruimte ertussen', () => {
    const { slots } = wheat.start;
    expect(slots).toHaveLength(15);
    for (const slot of slots) {
      expect(isFree(wheat, slot.x, slot.z)).toBe(true);
      expect(slot.x - PIGEON_RADIUS).toBeGreaterThan(startLine);
      for (const other of slots) if (other !== slot) expect(Math.hypot(other.x - slot.x, other.z - slot.z)).toBeGreaterThan(1);
    }
  });

  it('houdt iedereen achter het hek, ook wie springt, tot het zakt', () => {
    for (const map of [wheat, wheat.start.open]) {
      let self = at(31.4, 0);
      for (let i = 0; i < 5 / STEP; i++) self = stepPigeon(self, { ...NO_INPUT, yaw: Math.PI / 2, moveX: -1, sprint: true, jump: i % 20 === 0 }, map);
      if (map === wheat) expect(self.x).toBeGreaterThan(startLine);
      else expect(self.x).toBeLessThan(startLine - 5);
    }
  });

  it('heeft een vlakke baan zonder iets in de weg', () => {
    for (let x = finishLine; x <= startLine; x += 0.25) for (let z = bounds.minZ + 0.3; z <= bounds.maxZ - 0.3; z += 0.25) expect(isFree(wheat.start.open, x, z), `${x}, ${z}`).toBe(true);
  });

  it('is zo lang dat je met wachten bij rood 60 tot 90 seconden bezig bent', () => {
    // Ongeveer 40 procent van de tijd is het groen.
    for (const time of [runTime(true), runTime(false)]) {
      expect(time / 0.4).toBeGreaterThan(60);
      expect(time / 0.4).toBeLessThan(91);
    }
  });

  it('heeft een vrije plek voor het podium met publiek', () => {
    for (let side = -WIDEST / 2; side <= WIDEST / 2; side += 0.1) for (let front = -DEPTH / 2; front <= DEPTH / 2; front += 0.1) {
      const { x, z } = placeAt(wheat.podium, { side, front });
      expect(wheat.colliders.some((c) => isOver(c, x, z, 0.05))).toBe(false);
    }
    const scores = [1, 2, 3, 4, 5].map((place, player) => ({ player, place, points: 10 - place }));
    const { creatures, map } = new Ceremony(wheat, wheat.podium, scores, (player) => ({ name: `Dier ${player}`, animal: 'frog' }));
    const crowd = creatures.filter(({ place }) => !place);
    expect(crowd.length).toBeGreaterThanOrEqual(CROWD - 2);
    for (const { x, z } of crowd) expect(map.colliders.some((c) => isOver(c, x, z, TURN_ROOM - 0.01))).toBe(false);
  });
});

describe('het beeld van de Tarwetuin', () => {
  let view: WheatView;
  beforeAll(async () => {
    vi.stubGlobal('document', { createElement: fakeCanvas });
    const { buildWheatParts } = await import('../src/render/wheat');
    view = buildWheatParts();
  }, 60000);
  afterAll(() => vi.unstubAllGlobals());

  it('is overal solide', () => {
    expect(findGaps(view.root, wheat).join('\n')).toBe('');
  }, 60000);

  it('merkt het meisje, de boom, het hek en de rand op als hun botsvorm ontbreekt', () => {
    const missing = findGaps(view.root, { ...wheat, colliders: [] }).join('\n');
    for (const name of ['meisje', 'boom', 'starthek', 'rand']) expect(missing, name).toContain(name);
  }, 60000);

  it('laat het meisje van de boom naar de spelers draaien, met haar hoofd voorop', () => {
    const head = view.girl.root.children[0]!.children.find(({ position }) => position.y > 2)!;
    const way = (share: number, object: THREE.Object3D) => {
      view.girl.turn(share);
      view.root.updateMatrixWorld(true);
      return new THREE.Vector3(0, 0, -1).transformDirection(object.matrixWorld);
    };
    const chest = view.girl.root.children[0]!;
    expect(way(0, head).x).toBeCloseTo(-1);
    expect(way(1, head).x).toBeCloseTo(1);
    expect(way(1, chest).x).toBeCloseTo(1);
    expect(way(0.4, head).x).toBeGreaterThan(way(0.4, chest).x);
    // Haar nek draait nooit verder dan een mens kan.
    for (let share = 0; share <= 1; share += 0.05) expect(way(share, head).angleTo(way(share, chest))).toBeLessThan(1.1);
    view.girl.turn(0);
  });

  it('is ook halverwege het draaien nergens buiten haar botsvorm', () => {
    for (const share of [0.25, 0.5, 0.75]) {
      view.girl.turn(share);
      expect(findGaps(view.girl.root, wheat).join('\n')).toBe('');
    }
    view.girl.turn(0);
    expect(girl.r).toBeLessThan(1.6);
  }, 60000);

  it('laat het starthek in de grond zakken en weer opkomen', () => {
    const fence = view.root.getObjectByName('starthek')!;
    view.setDoor(true);
    for (let i = 0; i < 60; i++) view.update(1 / 30);
    expect(new THREE.Box3().setFromObject(fence).max.y).toBeLessThan(0);
    view.setDoor(false);
    for (let i = 0; i < 60; i++) view.update(1 / 30);
    expect(fence.position.y).toBeCloseTo(0);
  });
});
