import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { onCloth, parkourGarden, sail } from '../src/maps/sail';
import { sailLayout } from '../src/maps/sailLayout';
import { seating } from '../src/maps/sailSeating';
import type { GameMap } from '../src/maps/types';
import type { SailView } from '../src/render/sail';
import { JUMP_HEIGHT, NO_INPUT, PIGEON_RADIUS, STEP, groundHeight, resolveCollisions, spawnPigeon, stepPigeon, type PigeonState } from '../src/sim/pigeon';
import { CROWD, Ceremony, DEPTH, TURN_ROOM, WIDEST, placeAt, shootPodium } from '../src/sim/podium';
import { isOver } from '../src/sim/shape';
import { fakeCanvas } from './fakeCanvas';
import { findGaps } from './gaps';

const { bounds, deck, terrace, stones } = sailLayout;
const { open } = sail.start;
const at = (x: number, z: number, y = sail.terrain(x, z)): PigeonState => ({ ...spawnPigeon(sail, 0), x, z, y });
const isFree = (map: GameMap, x: number, z: number, y = 0) => {
  const free = resolveCollisions(x, z, PIGEON_RADIUS, map, y);
  return Math.hypot(free.x - x, free.z - z) < 1e-9;
};
/** Loopt een tijd één kant op. */
function walk(self: PigeonState, moveX: number, moveZ: number, seconds: number, jumps = false, map: GameMap = open): PigeonState[] {
  return Array.from({ length: Math.round(seconds / STEP) }, (_, i) => (self = stepPigeon(self, { ...NO_INPUT, yaw: 0, moveX, moveZ, jump: jumps && i % 20 === 0 }, map)));
}

describe('de Zeiltuin', () => {
  it('glooit zacht, en is vlak waar het gras iets anders raakt', () => {
    let highest = 0;
    for (let x = bounds.minX; x <= bounds.maxX; x += 0.1) for (let z = bounds.minZ; z <= bounds.maxZ; z += 0.1) {
      const y = sail.terrain(x, z);
      highest = Math.max(highest, y);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(Math.hypot(sail.terrain(x + 0.1, z) - y, sail.terrain(x, z + 0.1) - y) / 0.1).toBeLessThan(0.22);
      if (z <= deck.maxZ || z >= terrace.minZ || Math.abs(x) > 5.7) expect(y, `${x}, ${z}`).toBeLessThan(0.01);
    }
    expect(highest).toBeGreaterThan(0.25);
    expect(highest).toBeLessThanOrEqual(0.35);
  });

  it('laat het gras, de vlonder en het terras leeg, op de tuinset na', () => {
    for (let x = -5; x <= 5.2; x += 0.2) for (let z = deck.maxZ + 0.2; z <= 9.6; z += 0.2) {
      if (Math.abs(x - seating.x) < 1.5 && Math.abs(z - seating.z) < 1.5) continue;
      if (Math.hypot(x - sailLayout.sail.poles[0].x, z - sailLayout.sail.poles[0].z) > 0.4) expect(isFree(open, x, z), `${x}, ${z}`).toBe(true);
    }
    for (let x = deck.minX + 0.2; x <= deck.maxX - 0.2; x += 0.2) for (let z = -9.8; z < deck.maxZ; z += 0.2) expect(groundHeight(x, z, deck.height, open)).toBe(deck.height);
    expect(stones).toHaveLength(9);
  });

  it('laat je op de vlonder springen en eraf lopen', () => {
    const jumped = walk(at(0, -5.8), 0, -1, 1.5, true).at(-1)!;
    expect(walk(jumped, 0, 0, 1).at(-1)!.y).toBeCloseTo(deck.height);
    expect(walk(at(0, -7, deck.height), 0, 1, 1).at(-1)!.y).toBeLessThan(0.1);
  });

  it('zet alle vijftien vrij op de vlonder, achter een hek waar niemand overheen springt', () => {
    const { slots } = sail.start;
    expect(slots).toHaveLength(15);
    for (const slot of slots) {
      expect(isFree(sail, slot.x, slot.z, deck.height)).toBe(true);
      for (const other of slots) if (other !== slot) expect(Math.hypot(other.x - slot.x, other.z - slot.z)).toBeGreaterThan(3 * PIGEON_RADIUS - 0.01);
    }
    const { gate } = sailLayout;
    for (const [moveX, moveZ] of [[1, 0], [-1, 0], [0, 1]] as const) {
      const start = at(-1.6, -8.25, deck.height);
      const held = walk(start, moveX, moveZ, 4, true, sail).at(-1)!;
      expect(held.x > gate.minX && held.x < gate.maxX && held.z < gate.maxZ).toBe(true);
      const free = walk(start, moveX, moveZ, 4, true).at(-1)!;
      expect(free.x > gate.minX && free.x < gate.maxX && free.z < gate.maxZ).toBe(false);
    }
  });

  it('heeft een tuinset waar je op de tafel en op alle zes de stoelen kunt staan', () => {
    const { x, z, table, chair, chairs } = seating;
    expect(groundHeight(x, z, 2, open)).toBeCloseTo(table.top);
    expect(chairs).toHaveLength(6);
    for (const place of chairs) {
      const height = groundHeight(x + place.x, z + place.z, 0.6, open);
      expect(Math.abs(height - chair.seat)).toBeLessThan(0.08);
    }
  });

  it('laat je onder het schaduwdoek door springen', () => {
    const path = walk(at(-1, 8), 1, 0, 3, true);
    expect(path.at(-1)!.x).toBeGreaterThan(3.5);
    expect(Math.max(...path.map(({ y }) => y))).toBeGreaterThan(JUMP_HEIGHT * 0.8);
  });

  it('draagt wie er bovenop staat, in elke richting', () => {
    const { x, z } = onCloth([1 / 3, 1 / 3, 1 / 3]);
    for (const [moveX, moveZ] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const path = walk(at(x, z, 2.9), moveX, moveZ, 0.7);
      const last = path.at(-1)!;
      expect(last.y).toBeGreaterThan(2.2);
      expect(Math.hypot(last.x - x, last.z - z)).toBeGreaterThan(0.8);
      expect(Math.abs(last.y - onCloth([1 / 3, 1 / 3, 1 / 3]).y)).toBeLessThan(0.15);
    }
  });

  it('heeft een vrije plek voor het podium met publiek en camera', () => {
    const scores = [1, 2, 3, 4, 5].map((place, player) => ({ player, place, points: 10 - place }));
    const ceremony = new Ceremony(sail, sail.podium, scores, (player) => ({ name: `Dier ${player}`, animal: 'frog' }));
    const { creatures, map, ground } = ceremony;
    for (let side = -WIDEST / 2; side <= WIDEST / 2; side += 0.1) for (let front = -DEPTH / 2; front <= DEPTH / 2; front += 0.1) {
      const { x, z } = placeAt(sail.podium, { side, front });
      expect(sail.colliders.some((c) => isOver(c, x, z, 0.05))).toBe(false);
      expect(Math.abs(sail.terrain(x, z) - ground)).toBeLessThan(0.15);
    }
    const crowd = creatures.filter(({ place }) => !place);
    expect(crowd.length).toBeGreaterThanOrEqual(CROWD - 2);
    for (const { x, z } of crowd) expect(map.colliders.some((c) => isOver(c, x, z, TURN_ROOM - 0.01))).toBe(false);
    const frame = { width: 1600, height: 900, tall: Math.tan((65 * Math.PI) / 360), free: { left: 0, top: 0, right: 1240, bottom: 900 } };
    for (let time = 0; time < 44; time += 4) {
      const { distance, wanted } = shootPodium(ceremony, frame, time, false);
      expect(distance).toBeCloseTo(wanted, 2);
    }
  });
});

describe('het beeld van de Zeiltuin', () => {
  let view: SailView;
  beforeAll(async () => {
    vi.stubGlobal('document', { createElement: fakeCanvas });
    const { buildSailParts } = await import('../src/render/sail');
    view = buildSailParts();
  }, 60000);
  afterAll(() => vi.unstubAllGlobals());

  it('is overal solide', () => {
    expect(findGaps(view.root, parkourGarden).join('\n')).toBe('');
  }, 60000);

  it('merkt elk voorwerp op waarvan de botsvorm ontbreekt', () => {
    const missing = findGaps(view.root, { ...sail, colliders: [] }).join('\n');
    for (const name of ['vlonder', 'schaduwdoek', 'paal van het doek', 'struik', 'heg', 'pot', 'tuintafel', 'tuinstoel', 'hek om de start', 'dak']) expect(missing, name).toContain(name);
  }, 60000);

  it('laat het hek in de grond zakken en weer opkomen', () => {
    const fence = view.root.getObjectByName('hek om de start')!;
    view.setDoor(true);
    for (let i = 0; i < 60; i++) view.update(1 / 30);
    expect(new THREE.Box3().setFromObject(fence).max.y).toBeLessThan(0);
    view.setDoor(false);
    for (let i = 0; i < 60; i++) view.update(1 / 30);
    expect(fence.position.y).toBeCloseTo(0);
  });
});
