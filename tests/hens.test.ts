import { afterEach, describe, expect, it, vi } from 'vitest';
import { garden, layout } from '../src/maps/garden';
import type { GameHen } from '../src/render/hens/hen';
import { gapTo } from '../src/render/hens/mover';
import { CHOICES } from '../src/sim/modes';
import { isOver } from '../src/sim/shape';
import { HenTest } from './henWorld';

afterEach(() => vi.unstubAllGlobals());

/** Waar ze doorheen gaat, of undefined als dat nergens is. Over een lage rand springen mag, haar eigen kooi in en uit ook. */
function hits(hen: GameHen): string | undefined {
  const own = layout.cages[hen.id];
  const { x, z } = hen.walker;
  const height = hen.rig.floor + hen.rig.air;
  const hit = garden.colliders.find((c) => !(Math.hypot(c.x - own.x, c.z - own.z) < 0.05) && height < c.height - 0.02 && (c.base ?? 0) < height + 0.35 && isOver(c, x, z, 0.06));
  return hit && `${hen.where} op ${x.toFixed(2)}, ${z.toFixed(2)} in ${hit.x.toFixed(2)}, ${hit.z.toFixed(2)}`;
}

describe.each(CHOICES)('de kip van %s', (id) => {
  it('loopt naar Start en weer naar huis, zonder ergens doorheen te gaan', () => {
    const test = new HenTest(id);
    const free = (hen: GameHen) => expect(hits(hen)).toBeUndefined();
    test.run(6, free);
    expect(test.hen.where).toBe('kooi');
    test.chosen = true;
    test.run(9, free);
    expect(test.hen.where).toBe('start');
    expect(gapTo(test.hen.walker, layout.henSpot)).toBeLessThan(2.6);
    test.run(25, free);
    test.chosen = false;
    test.run(10, free);
    expect(test.hen.where).toBe('kooi');
    expect(gapTo(test.hen.walker, layout.cages[id])).toBeLessThan(0.3);
    expect(test.door.open).toBe(0);
  });

  it('kan tegen heel snel wisselen', () => {
    const test = new HenTest(id);
    for (let i = 0; i < 40; i++) {
      test.chosen = !test.chosen;
      test.run(0.13 + (i % 7) * 0.21, (hen) => expect(hits(hen)).toBeUndefined());
    }
    test.chosen = true;
    test.run(9);
    expect(test.hen.where).toBe('start');
    test.chosen = false;
    test.run(10);
    expect(test.hen.where).toBe('kooi');
  });

  it('staat meteen bij Start voor wie later binnenkomt', () => {
    const { hen } = new HenTest(id, true).run(0.05);
    expect(hen.where).toBe('start');
    expect(gapTo(hen.walker, layout.henSpot)).toBeLessThan(0.3);
  });

  it('verspringt nooit', () => {
    const test = new HenTest(id);
    let last = { ...test.hen.walker, y: test.hen.rig.floor + test.hen.rig.air };
    const smooth = (hen: GameHen) => {
      const now = { x: hen.walker.x, z: hen.walker.z, y: hen.rig.floor + hen.rig.air };
      expect(gapTo(now, last), `${hen.where} opzij`).toBeLessThan(3.4 / 60);
      expect(Math.abs(now.y - last.y), `${hen.where} omhoog`).toBeLessThan(0.09);
      last = { ...test.hen.walker, y: now.y };
    };
    for (const [chosen, seconds] of [[false, 3], [true, 12], [false, 8], [true, 1.7], [false, 6]] as const) {
      test.chosen = chosen;
      test.run(seconds, smooth);
    }
  });
});
