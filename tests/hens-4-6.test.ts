import { afterEach, describe, expect, it, vi } from 'vitest';
import { layout } from '../src/maps/garden';
import { gapTo } from '../src/render/hens/mover';
import { HenTest } from './henWorld';

afterEach(() => vi.unstubAllGlobals());

const count = (test: HenTest, name: string) => test.sounds.filter(({ sound }) => sound === name).length;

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
