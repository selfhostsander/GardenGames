import { afterEach, describe, expect, it, vi } from 'vitest';
import { isRattle } from '../src/audio/rattleSounds';
import { CAGE, layout } from '../src/maps/layout';
import { garden } from '../src/maps/garden';
import { roundMaps } from '../src/maps/rounds';
import { CHOICES, type GameChoice, type RoundInfo } from '../src/sim/modes';
import { RUN_SPEED } from '../src/sim/pigeon';
import { seeded } from './seeded';
import { skinnedPoints } from './skinned';
import { along, back, burst, homeIn, Row } from './uproarRow';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('het rammelen stoort niets', () => {
  it('bij het aftellen gilt er niemand, en telt de losse kip gewoon door', () => {
    const row = new Row();
    burst(row);
    row.said.length = 0;
    for (let count = 5; count > 0; count--) {
      row.state = { ...row.state, count };
      row.run(1);
    }
    expect(row.said[0]!.sound).toBe('stilte');
    row.go(1, along(), RUN_SPEED);
    expect(row.cries).toEqual([]);
    expect(row.times('tel')).toBe(5);
    expect(row.times('spijl')).toBeGreaterThan(0);
  });

  it.each(CHOICES)('een ander spel kiezen midden in het kabaal werkt gewoon (%s)', (to) => {
    const from = to === 'tag' ? 'ffa' : 'tag';
    const row = new Row(from);
    burst(row);
    row.run(0.4);
    row.state = { ...row.state, choice: to };
    row.run(10);
    expect(row.chosen.where).toBe('start');
    expect(row.coop.hens.get(from)!.where).toBe('kooi');
    row.run(20);
    for (const hen of row.coop.hens.values()) expect(hen.heeds).toBeNull();
  });

  it('gebeurt nooit in een ronde, en niet in een andere tuin', () => {
    const row = new Row();
    burst(row);
    row.said.length = 0;
    row.state = { ...row.state, round: { mode: 'hide', phase: 'playing' } as unknown as RoundInfo };
    row.go(1, along(), RUN_SPEED);
    row.go(1, back(), RUN_SPEED);
    row.go(1, along(), RUN_SPEED);
    row.map = roundMaps.tag;
    row.go(1, back(), RUN_SPEED);
    expect(row.said.filter(({ sound }) => isRattle(sound))).toEqual([]);
    expect(row.mood).toBe('rustig');
    expect(row.coop.uproar.straw.mesh.visible).toBe(false);
    // Terug in de lobby is alles vergeten.
    row.map = garden;
    row.state = { ...row.state, round: null };
    row.run(0.5);
    row.said.length = 0;
    row.go(1, along(), RUN_SPEED);
    expect(row.cries).toEqual(homeIn('tournament'));
  });

  it.each([1, 2, 3])('iedereen past daarbij nog in haar kooi, en staat er daarna gewoon weer bij (%i)', (seed) => {
    vi.spyOn(Math, 'random').mockImplementation(seeded(seed));
    const row = new Row();
    const most: Record<string, string> = {};
    const measure = () => {
      for (const id of homeIn('tournament')) {
        const hen = row.coop.hens.get(id)!;
        const { x, z, turn } = layout.cages[id];
        for (const point of skinnedPoints(hen.rig.stand)) {
          const [dx, dz] = [point.x - x, point.z - z];
          const side = Math.abs(dx * Math.cos(turn) - dz * Math.sin(turn));
          const front = Math.abs(dx * Math.sin(turn) + dz * Math.cos(turn));
          const high = point.y - garden.terrain(x, z);
          // Haar schaduw op de bodem telt niet, en op haar kop komt de parkourkip altijd al een stukje naar voren.
          if (high < 0.1) continue;
          if (side > CAGE.width / 2 + 0.02 || (id !== 'parkour' && front > CAGE.depth / 2 + 0.05) || high > CAGE.height) most[id] = `${side.toFixed(3)} ${front.toFixed(3)} ${high.toFixed(3)}`;
        }
      }
    };
    burst(row);
    while (row.mood === 'kabaal') {
      row.run(0.05);
      measure();
    }
    expect(most).toEqual({});
    row.run(15);
    // Sommige kippen staan uit zichzelf al eens bol. Bolder dan in een rij waar niemand langskwam is het daarna niet meer.
    const puffs = (one: Row) => {
      const top = new Map<GameChoice, number>();
      for (let i = 0; i < 300; i++) {
        one.run(0.1);
        for (const id of homeIn('tournament')) top.set(id, Math.max(top.get(id) ?? 0, one.coop.hens.get(id)!.rig.now.puff));
      }
      return top;
    };
    const [after, usual] = [puffs(row), puffs(new Row())];
    for (const id of homeIn('tournament')) {
      expect(row.coop.hens.get(id)!.heeds).toBeNull();
      expect(after.get(id)!, id).toBeLessThan(usual.get(id)! + 0.1);
    }
  }, 60_000);

  it('wie weinig beweging wil, hoort hetzelfde en ziet geen gespring of stro', () => {
    const row = new Row();
    row.calm = true;
    const jumps = new Set<GameChoice>();
    row.go(1, along(), RUN_SPEED);
    for (let i = 0; i < 40; i++) {
      row.step();
      // De parkourkip staat vanzelf al vaak op haar kop.
      for (const id of homeIn('tournament')) if (id !== 'parkour' && row.coop.hens.get(id)!.rig.air > 0.02) jumps.add(id);
    }
    expect(row.cries).toEqual(homeIn('tournament'));
    expect([...jumps]).toEqual([]);
    expect(row.coop.uproar.straw.mesh.visible).toBe(false);
  });
});
