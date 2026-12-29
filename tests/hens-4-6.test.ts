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

  it('telt één keer per seconde mee, op haar plek', () => {
    const test = new HenTest('tag', true).run(2);
    for (let left = 5; left > 0; left--) {
      test.world.count = left;
      test.run(1);
    }
    expect(count(test, 'tel')).toBe(5);
    expect(gapTo(test.hen.walker, layout.henSpot)).toBeLessThan(0.15);
  });

  it('rent rustiger en springt niet voor de lol voor wie weinig beweging wil', () => {
    const test = new HenTest('tag', true, { calm: true });
    test.run(60, ({ walker, rig }) => {
      expect(walker.speed).toBeLessThan(1.2);
      if (rig.air > 0.03) expect(gapTo(walker, layout.sandbox)).toBeLessThan(1.15);
    });
  });
});

/** Welke lamp er brandt. Dat staat nergens anders dan in de kip zelf. */
const lampOf = (hen: GameHen) => (hen as unknown as { lamp: 'rood' | 'oranje' | 'groen' }).lamp;
/** Waar ze staat, tot op de voet nauwkeurig. */
const stance = ({ walker, rig }: GameHen) => [walker.x, walker.z, walker.yaw, rig.air, ...['L', 'R'].flatMap((side) => rig.worldOf(side === 'L' ? 'footL' : 'footR', side === 'L' ? [-0.05, 0, 0] : [0.05, 0, 0]).toArray())];

describe('de stoplichtkip', () => {
  /** Kijkt elk beeld of ze stilstaat zolang het rood is, en telt hoe lang elke lamp achter elkaar brandt. */
  const watch = (test: HenTest, seconds: number) => {
    const spans: { lamp: string; seconds: number; moved: number }[] = [];
    let last: number[] | null = null;
    test.run(seconds, (hen) => {
      const [lamp, now] = [lampOf(hen), stance(hen)];
      if (spans.at(-1)?.lamp !== lamp) spans.push({ lamp, seconds: 0, moved: 0 });
      const span = spans.at(-1)!;
      span.seconds += 1 / 60;
      const step = last ? Math.max(...now.map((value, i) => Math.abs(value - last![i]!))) : 0;
      // Het eerste moment veren haar poten nog na van de pas waar ze in zat.
      if (span.seconds > 0.4) span.moved = Math.max(span.moved, step);
      if (lamp === 'rood') expect(Math.max(...now.slice(0, 4).map((value, i) => (span.seconds > 0.02 && last ? Math.abs(value - last[i]!) : 0)))).toBeLessThan(1e-9);
      last = now;
    });
    return spans;
  };

  it.each([false, true])('danst bij groen en staat stokstijf bij rood, ook rustig: %s', (calm) => {
    const spans = watch(new HenTest('light', true, { calm }), 60).slice(1, -1);
    const [red, green] = [spans.filter(({ lamp }) => lamp === 'rood'), spans.filter(({ lamp }) => lamp === 'groen')];
    expect(red.length).toBeGreaterThan(3);
    for (const { seconds, moved } of red) {
      expect(seconds).toBeGreaterThan(2);
      expect(moved).toBeLessThan(0.002);
    }
    for (const { seconds, moved } of green) {
      expect(seconds).toBeGreaterThan(4);
      expect(moved).toBeGreaterThan(0.003);
    }
    // Altijd groen, oranje, rood.
    spans.forEach(({ lamp }, i) => i > 0 && expect(lamp).toBe({ groen: 'oranje', oranje: 'rood', rood: 'groen' }[spans[i - 1]!.lamp]));
  });

  it('staat onderweg even stil voor rood en komt toch gewoon aan', () => {
    const test = new HenTest('light');
    test.run(1);
    test.chosen = true;
    let red = 0;
    test.run(6, (hen) => {
      if (hen.where === 'heen' && lampOf(hen) === 'rood') {
        red++;
        expect(hen.walker.speed).toBe(0);
      }
      if (hen.walker.speed > 0.01) expect(lampOf(hen)).not.toBe('rood');
    });
    expect(red / 60).toBeGreaterThan(0.5);
    expect(red / 60).toBeLessThan(1.5);
    expect(test.hen.where).toBe('start');
  });

  it('laat haar muziek alleen bij groen horen, elke vier tellen', () => {
    const test = new HenTest('light', true);
    let [heard, last] = [0, -9];
    test.run(60, (hen) => {
      if (count(test, 'dans') === heard) return;
      heard = count(test, 'dans');
      expect(lampOf(hen)).toBe('groen');
      expect(test.time - last).toBeGreaterThan(1.58);
      last = test.time;
    });
    expect(heard).toBeGreaterThan(10);
  });

  it('telt af met haar lampen: rood, oranje, groen', () => {
    const test = new HenTest('light', true).run(3);
    const seen: string[] = [];
    for (let left = 5; left > 0; left--) {
      test.world.count = left;
      test.run(1);
      seen.push(lampOf(test.hen));
    }
    expect(seen).toEqual(['rood', 'rood', 'rood', 'oranje', 'groen']);
    expect(count(test, 'tel')).toBe(5);
  });

  it('heeft groen als ze schrikt, vertrekt of naar huis gaat: nooit rood terwijl ze beweegt', () => {
    const test = new HenTest('light', true);
    const honest = (hen: GameHen) => (hen.walker.speed > 0.01 || hen.rig.air > 0.01) && expect(lampOf(hen), hen.where).not.toBe('rood');
    for (let i = 0; i < 24; i++) {
      test.run(1.1 + (i % 5) * 0.37, honest);
      if (i % 3 === 0) test.hen.startle(test.world, { x: 0.5, z: 0.6 });
      if (i % 4 === 1) test.world.ready++;
      if (i % 6 === 5) test.chosen = !test.chosen;
    }
    test.hen.dash([{ x: 0.2, z: 1.4 }]);
    test.run(3, honest);
    expect(gapTo(test.hen.walker, { x: 0.2, z: 1.4 })).toBeLessThan(0.1);
  });
});
