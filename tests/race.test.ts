import type * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { race } from '../src/maps/race';
import { raceLayout } from '../src/maps/raceLayout';
import { raceThings } from '../src/maps/raceThings';
import { nearestOn, placeOn, spotAt, type TrackPoint } from '../src/maps/track';
import type { GameMap } from '../src/maps/types';
import { NO_INPUT, PIGEON_RADIUS, STEP, resolveCollisions, spawnPigeon, stepPigeon, type PigeonState } from '../src/sim/pigeon';
import { CROWD, Ceremony, DEPTH, WIDEST, placeAt, shootPodium } from '../src/sim/podium';
import { isOver } from '../src/sim/shape';
import { fakeCanvas } from './fakeCanvas';
import { findGaps } from './gaps';
import { seeded } from './seeded';

const { track, bounds } = race;
const { pool } = raceLayout;
/** Een autootje is 0,85 meter lang en 0,55 breed. */
const CAR = { long: 0.85, wide: 0.55, turn: 1.6 };
const lines: readonly (readonly [string, readonly TrackPoint[]])[] = [['de baan', track.line], ['de korte weg', track.shortcut!.line]];
/** Deze ondergrond ligt op de baan zelf of hangt erboven, dus daar bots je niet tegenaan. */
const blocks = (x: number, z: number, margin: number) => race.colliders.filter((c) => (c.base ?? 0) < race.terrain(x, z) + 1 && c.height > race.terrain(x, z) + 0.03 && isOver(c, x, z, margin));

describe('de racebaan', () => {
  it('is een gesloten rondje van 120 tot 150 meter', () => {
    const [first, last] = [track.line[0]!, track.line.at(-1)!];
    expect(Math.hypot(first.x - last.x, first.z - last.z)).toBeLessThan(1e-6);
    expect(track.length).toBeGreaterThan(120);
    expect(track.length).toBeLessThan(150);
    for (const [, line] of lines) for (let i = 1; i < line.length; i++) expect(line[i]!.at - line[i - 1]!.at).toBeLessThan(0.3);
  });

  it.each(lines)('%s is breed genoeg, vrij van obstakels en binnen de tuin', (_, line) => {
    for (const { at, width } of line) {
      expect(width).toBeGreaterThanOrEqual(line === track.line ? 3 : 2.4);
      for (let aside = -width / 2; aside <= width / 2 + 1e-6; aside += width / 10) {
        const { x, z } = spotAt(line, at, aside);
        expect(blocks(x, z, 0.02), `${at.toFixed(1)} m, ${x.toFixed(2)}, ${z.toFixed(2)}`).toEqual([]);
        expect(x > bounds.minX + 0.5 && x < bounds.maxX - 0.5 && z > bounds.minZ + 0.5 && z < bounds.maxZ - 0.5).toBe(true);
      }
    }
  });

  it.each(lines)('%s heeft nergens een bocht die een autootje niet haalt', (_, line) => {
    for (let at = 0.5; at < line.at(-1)!.at - 0.5; at += 0.2) {
      const [a, b] = [spotAt(line, at - 0.5).yaw, spotAt(line, at + 0.5).yaw];
      const turn = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
      // Een meter verder, dus de straal is een gedeeld door de hoek.
      expect(1 / turn, `${at.toFixed(1)} m`).toBeGreaterThan(CAR.turn + 0.2);
    }
  });

  it('laat de voortgang netjes oplopen, over de baan en over de korte weg', () => {
    for (const [name, line] of lines) {
      let before = placeOn(track, line[0]!.x, line[0]!.z).at;
      for (const { x, z, at } of line.slice(0, -1)) {
        const place = placeOn(track, x, z);
        expect(place.isOn).toBe(true);
        expect(place.at, `${name} ${at}`).toBeGreaterThan(before - 0.05);
        expect(place.at - before).toBeLessThan(1.5);
        expect(place.share).toBeLessThan(1);
        before = place.at;
      }
    }
    const { from, to, line } = track.shortcut!;
    expect(line.at(-1)!.at).toBeLessThan(to - from);
  });

  it('weet of je links of rechts zit, en wanneer je van de baan bent', () => {
    for (let at = 1; at < track.length; at += 3) {
      const { x, z } = spotAt(track.line, at, 0.8);
      const place = placeOn(track, x, z);
      if (!place.isShortcut) expect(place.aside).toBeCloseTo(0.8, 1);
    }
    expect(placeOn(track, -10, 11).isOn).toBe(false);
    expect(placeOn(track, -10, 11).room).toBeLessThan(-1);
  });

  it.each(lines)('vindt op %s het dichtstbijzijnde punt van de hele lijn, waar je ook staat', (_, line) => {
    const random = seeded(4);
    for (let i = 0; i < 4000; i++) {
      const [x, z] = [bounds.minX - 2 + random() * (bounds.maxX - bounds.minX + 4), bounds.minZ - 2 + random() * (bounds.maxZ - bounds.minZ + 4)];
      let [away, at] = [Infinity, 0];
      for (let k = 1; k < line.length; k++) {
        const [a, b] = [line[k - 1]!, line[k]!];
        const share = Math.min(1, Math.max(0, ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / (b.at - a.at) ** 2));
        const far = Math.hypot(x - a.x - (b.x - a.x) * share, z - a.z - (b.z - a.z) * share);
        if (far < away) [away, at] = [far, a.at + (b.at - a.at) * share];
      }
      const found = nearestOn(line, x, z);
      if (found.away !== away || found.at !== at) expect.fail(`op ${x}, ${z}: ${found.at} in plaats van ${at}`);
    }
  });

  it('gaat door zand en over hout', () => {
    const grounds = track.line.map(({ x, z }) => placeOn(track, x, z).ground);
    for (const ground of ['zand', 'hout', 'gewoon'] as const) expect(grounds.filter((one) => one === ground).length).toBeGreaterThan(15);
  });

  it('heeft controlepunten op volgorde, met genoeg baan ertussen', () => {
    expect(track.checkpoints[0]!.at).toBe(0);
    expect(track.checkpoints.length).toBeGreaterThanOrEqual(8);
    track.checkpoints.forEach(({ at, x, z, yaw }, i) => {
      if (i) expect(at).toBeGreaterThan(track.checkpoints[i - 1]!.at + 8);
      const place = placeOn(track, x, z);
      expect(place.room).toBeGreaterThan(1.4);
      expect(Math.cos(place.yaw - yaw)).toBeGreaterThan(0.95);
      // De korte weg slaat geen controlepunt over.
      expect(at > track.shortcut!.from && at < track.shortcut!.to).toBe(false);
    });
  });

  it('heeft een startvak voor 8 auto\'s, achter de finish en los van elkaar', () => {
    expect(track.slots).toHaveLength(8);
    for (const { x, z, yaw } of track.slots) {
      const place = placeOn(track, x, z);
      expect(place.room).toBeGreaterThan(CAR.wide / 2);
      expect(place.at).toBeGreaterThan(track.length - 8);
      expect(place.at).toBeLessThan(track.length - CAR.long / 2);
      expect(yaw).toBeCloseTo(track.checkpoints[0]!.yaw);
      for (const other of track.slots) if (other.x !== x || other.z !== z) expect(Math.abs(other.x - x) > CAR.long + 0.2 || Math.abs(other.z - z) > CAR.wide + 0.2).toBe(true);
    }
  });

  it('heeft vijf rijen van drie itemdozen op de baan', () => {
    expect(track.items).toHaveLength(5);
    for (const row of track.items) {
      expect(row).toHaveLength(3);
      for (const { x, z } of row) expect(placeOn(track, x, z).room).toBeGreaterThan(0.4);
    }
  });
});

describe('de Racetuin', () => {
  const at = (x: number, z: number): PigeonState => ({ ...spawnPigeon(race, 0), x, z, y: race.terrain(x, z) });

  it('laat iedereen uit de schuur lopen als de deur opengaat', () => {
    for (const map of [race, race.start.open]) for (const slot of race.start.slots) {
      const free = resolveCollisions(slot.x, slot.z, PIGEON_RADIUS, race, 0);
      expect(Math.hypot(free.x - slot.x, free.z - slot.z)).toBeLessThan(1e-9);
      let self = at(slot.x, slot.z);
      for (const target of race.start.exit) for (let i = 0; i < 4 / STEP && Math.hypot(target.x - self.x, target.z - self.z) > 0.15; i++) self = stepPigeon(self, { ...NO_INPUT, moveX: target.x - self.x, moveZ: target.z - self.z }, map);
      expect(self.z > raceLayout.shed.maxZ).toBe(map !== race);
    }
  });

  it('laat elk dier weer uit het zwembad springen', () => {
    for (let i = 0; i < 8; i++) {
      const [moveX, moveZ] = [Math.sin((i * Math.PI) / 4), Math.cos((i * Math.PI) / 4)];
      let self = at(-17.4, -14.5);
      for (let k = 0; k < 6 / STEP; k++) self = stepPigeon(self, { ...NO_INPUT, moveX, moveZ, jump: k % 20 === 0 }, race);
      expect(self.x < pool.minX || self.x > pool.maxX || self.z < pool.minZ || self.z > pool.maxZ, `richting ${i}`).toBe(true);
    }
  });

  it('heeft een vrije plek voor het podium, met publiek en een vrije camera', () => {
    for (let side = -WIDEST / 2; side <= WIDEST / 2; side += 0.1) for (let front = -DEPTH / 2; front <= DEPTH / 2; front += 0.1) {
      const { x, z } = placeAt(race.podium, { side, front });
      expect(race.colliders.some((c) => isOver(c, x, z, 0.05))).toBe(false);
    }
    const scores = [1, 2, 3, 4, 5].map((place, player) => ({ player, place, points: 10 - place }));
    const ceremony = new Ceremony(race as GameMap, race.podium, scores, (player) => ({ name: `Dier ${player}`, animal: 'frog' }));
    expect(ceremony.creatures.filter(({ place }) => !place).length).toBeGreaterThanOrEqual(CROWD - 2);
    for (let time = 0; time < 44; time += 4) {
      const { wanted, distance } = shootPodium(ceremony, { width: 1600, height: 900, tall: Math.tan((65 * Math.PI) / 360), free: { left: 0, top: 0, right: 1240, bottom: 900 } }, time, false);
      expect(distance).toBeCloseTo(wanted, 2);
    }
  });
});

describe('het beeld van de Racetuin', () => {
  let root: THREE.Object3D;
  beforeAll(async () => {
    vi.stubGlobal('document', { createElement: fakeCanvas });
    const { buildRaceParts } = await import('../src/render/race');
    ({ root } = buildRaceParts());
  }, 120000);
  afterAll(() => vi.unstubAllGlobals());

  it('is overal solide', () => {
    expect(findGaps(root, race).join('\n')).toBe('');
  }, 120000);

  it('merkt elk voorwerp zonder botsvorm op', () => {
    const missing = findGaps(root, { ...race, colliders: [] }).join('\n');
    for (const name of new Set(raceThings.map(({ name }) => name))) expect(missing, name).toContain(name);
    for (const name of ['schuur', 'huis van de buren', 'zwembadrand', 'struikgewas']) expect(missing, name).toContain(name);
  }, 120000);
});
