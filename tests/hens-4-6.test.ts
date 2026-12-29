import { afterEach, describe, expect, it, vi } from 'vitest';
import { garden, layout } from '../src/maps/garden';
import type { GameHen } from '../src/render/hens/hen';
import { gapTo } from '../src/render/hens/mover';
import { isOver } from '../src/sim/shape';
import { HenTest } from './henWorld';

afterEach(() => vi.unstubAllGlobals());

const count = (test: HenTest, name: string) => test.sounds.filter(({ sound }) => sound === name).length;

/** Of haar lijf ergens in zit. Haar eigen kooi telt niet mee, en over een lage rand springen mag. */
const isInside = ({ id, walker: { x, z }, rig }: GameHen): boolean => {
  const own = layout.cages[id];
  const height = rig.floor + rig.air;
  return garden.colliders.some((c) => gapTo(c, own) > 0.05 && height < c.height - 0.02 && (c.base ?? 0) < height + 0.35 && isOver(c, x, z, 0.06));
};
const guest = (x: number, z: number) => ({ id: 1, x, y: 0, z, yaw: 0, pecks: 0, ready: false });

describe('de bokskip', () => {
  it('bokst bij Start, valt af en toe om en staat daarna weer rechtop op haar plek', () => {
    const test = new HenTest('ffa', true);
    let lowest = 0;
    test.run(90, ({ rig, walker }) => {
      lowest = Math.max(lowest, Math.abs(rig.tip));
      expect(gapTo(walker, layout.henSpot)).toBeLessThan(0.45);
    });
    expect(count(test, 'stoot')).toBeGreaterThan(25);
    expect(count(test, 'omver')).toBeGreaterThan(0);
    expect(count(test, 'omver')).toBeLessThan(6);
    expect(lowest).toBeGreaterThan(1);
    // Blijft ze hangen, dan ligt ze over tien seconden nog steeds.
    let upright = false;
    test.run(10, ({ rig }) => (upright ||= rig.tip === 0 && Math.abs(rig.whirl) < 0.01));
    expect(upright).toBe(true);
  });

  it('staat eerst op als ze weg moet terwijl ze ligt', () => {
    const test = new HenTest('ffa', true);
    for (let i = 0; i < 6000 && Math.abs(test.hen.rig.tip) < 1.2; i++) test.run(1 / 60);
    expect(Math.abs(test.hen.rig.tip)).toBeGreaterThan(1);
    test.chosen = false;
    test.run(0.8);
    expect(Math.abs(test.hen.rig.tip)).toBeLessThan(0.05);
    test.run(9);
    expect(test.hen.where).toBe('kooi');
  });

  it('valt niet om en springt niet voor wie weinig beweging wil', () => {
    const test = new HenTest('ffa', true, { calm: true });
    test.run(80, ({ rig }) => {
      expect(rig.tip).toBe(0);
      expect(rig.air).toBe(0);
    });
    expect(count(test, 'stoot')).toBeGreaterThan(5);
  });

  it('telt mee met één stoot en één tel per seconde', () => {
    const test = new HenTest('ffa', true);
    test.run(1);
    test.sounds.length = 0;
    for (const left of [5, 4, 3, 2, 1]) {
      Object.assign(test.world, { count: left });
      test.run(1);
    }
    expect(count(test, 'tel')).toBe(5);
    expect(count(test, 'stoot')).toBe(5);
  });

  it('raakt in de kooi haar bokszak', () => {
    const test = new HenTest('ffa').run(40);
    expect(count(test, 'raak')).toBeGreaterThan(5);
  });
});

describe('de tikkip', () => {
  it('rent rondjes om Start, springt over de rand van de zandbak en gaat nergens doorheen', () => {
    const test = new HenTest('tag', true);
    const { start } = layout.bowls;
    let [turned, last, sand] = [0, Math.atan2(layout.henSpot.x - start.x, layout.henSpot.z - start.z), 0];
    test.run(90, (hen) => {
      expect(isInside(hen), `${hen.walker.x.toFixed(2)}, ${hen.walker.z.toFixed(2)}`).toBe(false);
      const angle = Math.atan2(hen.walker.x - start.x, hen.walker.z - start.z);
      turned += Math.abs(Math.atan2(Math.sin(angle - last), Math.cos(angle - last)));
      last = angle;
      if (gapTo(hen.walker, layout.sandbox) < 0.4) sand++;
    });
    expect(turned / (Math.PI * 2)).toBeGreaterThan(8);
    expect(sand).toBeGreaterThan(20);
    expect(count(test, 'tik')).toBeGreaterThan(6);
    expect(count(test, 'hijg')).toBeGreaterThan(4);
  });

  it('komt van elke plek op haar rondje weer thuis', () => {
    for (let seconds = 1; seconds < 14; seconds += 0.7) {
      const test = new HenTest('tag', true).run(seconds);
      test.chosen = false;
      test.run(11, (hen) => expect(isInside(hen), `na ${seconds.toFixed(1)}`).toBe(false));
      expect(test.hen.where, `na ${seconds.toFixed(1)}`).toBe('kooi');
    }
  });

  it('tikt een speler die in de buurt van Start staat', () => {
    const test = new HenTest('tag', true, { guests: [guest(0.2, 1.3)] });
    let close = Infinity;
    let heard = 0;
    test.run(60, ({ walker }) => {
      if (count(test, 'tik') > heard) close = Math.min(close, gapTo(walker, { x: 0.2, z: 1.3 }));
      heard = count(test, 'tik');
    });
    expect(close).toBeLessThan(0.6);
  });
});
