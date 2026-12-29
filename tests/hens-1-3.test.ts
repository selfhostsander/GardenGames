import { afterEach, describe, expect, it, vi } from 'vitest';
import { layout } from '../src/maps/garden';
import { gapTo } from '../src/render/hens/mover';
import type { HenGuest } from '../src/render/hens/world';
import { HenTest } from './henWorld';

afterEach(() => vi.unstubAllGlobals());

const { henSpot } = layout;
const guest = (id: number, x: number, z: number, more: Partial<HenGuest> = {}): HenGuest => ({ id, x: henSpot.x + x, y: 0, z: henSpot.z + z, yaw: 0, pecks: 0, ready: false, ...more });
/** Loopt door tot dit klopt, of geeft op. */
const until = (test: HenTest, is: () => boolean, most = 60): boolean => {
  for (let time = 0; time < most && !is(); time += 1 / 60) test.run(1 / 60);
  return is();
};

describe('de speurkip', () => {
  const start = () => new HenTest('impostor', true, { guests: [guest(1, -0.4, 1.3), guest(2, 0.6, 1.5)] });
  /** De snor hangt in de tuin zolang hij niet op haar snavel zit. */
  const isOff = ({ hen }: HenTest) => hen.props.children.length > 0;

  it('raakt haar snor kwijt en plakt hem steeds weer op', () => {
    const test = start();
    for (let turn = 0; turn < 3; turn++) {
      expect(until(test, () => isOff(test))).toBe(true);
      expect(until(test, () => !isOff(test), 12)).toBe(true);
    }
    expect(test.sounds.filter(({ sound }) => sound === 'snor-plop').length).toBeGreaterThanOrEqual(3);
    expect(test.sounds.some(({ sound }) => sound === 'snor-plak')).toBe(true);
  });

  it('gaat nooit zonder snor weg', () => {
    for (const wait of [0.05, 0.4, 1, 2.2, 3]) {
      const test = start();
      until(test, () => isOff(test));
      test.run(wait);
      test.chosen = false;
      test.run(14);
      expect(test.hen.where).toBe('kooi');
      expect(isOff(test)).toBe(false);
    }
  });

  it('verliest haar snor als je haar laat schrikken, en is daarna weer de oude', () => {
    const test = start().run(0.2);
    test.hen.startle({ ...test.world, dt: 0 }, guest(1, 0, 0.4));
    test.run(0.1);
    expect(isOff(test)).toBe(true);
    expect(until(test, () => !isOff(test), 15)).toBe(true);
    test.run(20);
    expect(gapTo(test.hen.walker, henSpot)).toBeLessThan(1);
  });

  it('doet niet steeds hetzelfde', () => {
    const test = start().run(60);
    const looks = test.sounds.filter(({ sound }) => sound === 'speur').map(({ time }) => time);
    expect(looks.length).toBeGreaterThan(3);
    expect(looks.length).toBeLessThan(16);
  });
});
