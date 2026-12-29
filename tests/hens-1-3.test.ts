import { afterEach, describe, expect, it, vi } from 'vitest';
import { Mesh, SkinnedMesh, Vector3 } from 'three';
import type { PetrykHen } from '../src/render/hens/petryk';
import { layout } from '../src/maps/garden';
import { garden } from '../src/maps/garden';
import { CAGE } from '../src/maps/layout';
import { DOOR } from '../src/render/cages';
import { gapTo } from '../src/render/hens/mover';
import { isFree } from '../src/render/hens/route';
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

describe('Petryk', () => {
  const childOf = ({ hen }: HenTest) => (hen as PetrykHen).child;
  const apart = (test: HenTest) => gapTo(test.hen.walker, childOf(test).walker);
  const calls = (test: HenTest, from = 0) => test.sounds.filter(({ sound, time }) => sound === 'roep' && time >= from);
  /** Hoe vaak hij opnieuw begon te roepen. */
  const shouts = (test: HenTest, from = 0) => calls(test, from).filter(({ time }, i, all) => i === 0 || time - all[i - 1]!.time > 0.3).length;
  /** Van haar kooi naar Start, een tijd spelen, en weer terug. */
  const trip = (test: HenTest, each: () => void) => {
    test.run(5, each);
    test.chosen = true;
    test.run(90, each);
    test.chosen = false;
    return test.run(30, each);
  };

  it('het kindje loopt nergens doorheen, ook niet door haar', () => {
    for (const calm of [false, true]) {
      const test = new HenTest('petryk', false, { calm });
      trip(test, () => {
        const { walker } = childOf(test);
        expect(isFree(walker, garden, 0.1), `${walker.x.toFixed(2)}, ${walker.z.toFixed(2)}`).toBe(true);
        expect(apart(test)).toBeGreaterThan(0.4);
      });
    }
  });

  it('zijn laarsjes glijden niet', () => {
    const test = new HenTest('petryk', false);
    const { boots } = childOf(test).baby;
    const before = boots.map(({ x, z, from }) => ({ x, z, from }));
    let steps = 0;
    trip(test, () => boots.forEach((boot, i) => {
      const was = before[i]!;
      if (!boot.from && !was.from) expect(gapTo(boot, was)).toBeLessThan(1e-6);
      if (was.from && !boot.from) steps++;
      // En hij doet geen reuzenstappen.
      if (!boot.from) expect(gapTo(boot, childOf(test).walker)).toBeLessThan(0.3);
      Object.assign(was, { x: boot.x, z: boot.z, from: boot.from });
    }));
    expect(steps).toBeGreaterThan(60);
  });

  it('hij gaat achter haar aan als ze los is, en gaat weer zitten als ze thuis is', () => {
    const test = new HenTest('petryk', false).run(1);
    const child = childOf(test);
    const nest = { x: child.walker.x, z: child.walker.z };
    expect(child.doing).toBe('zit');
    test.chosen = true;
    expect(until(test, () => apart(test) < 0.75 && test.hen.where === 'start', 25)).toBe(true);
    test.run(40);
    expect(gapTo(child.walker, henSpot)).toBeLessThan(3);
    test.chosen = false;
    expect(until(test, () => child.isHome && child.doing === 'zit', 25)).toBe(true);
    expect(gapTo(child.walker, nest)).toBeLessThan(0.12);
  });

  it('hij loopt in één keer om de rij kooien heen, zonder terug te keren', () => {
    const test = new HenTest('petryk', false).run(1);
    const { walker } = childOf(test);
    test.chosen = true;
    let walked = 0;
    let last = { x: walker.x, z: walker.z };
    until(test, () => {
      walked += gapTo(walker, last);
      last = { x: walker.x, z: walker.z };
      return walker.x > -2;
    }, 25);
    expect(walker.x).toBeGreaterThan(-2);
    expect(walked).toBeLessThan(5.6);
  });

  it('hij zit stil achter haar kooi, buiten de tralies', () => {
    const test = new HenTest('petryk', false);
    const { walker } = childOf(test);
    const start = { x: walker.x, z: walker.z };
    test.run(30, () => expect(gapTo(walker, start)).toBeLessThan(0.001));
    const cage = layout.cages.petryk;
    const [dx, dz] = [walker.x - cage.x, walker.z - cage.z];
    expect(-(dx * Math.sin(cage.turn) + dz * Math.cos(cage.turn))).toBeGreaterThan(CAGE.depth / 2 + 0.1);
  });

  it('ze snoept ervan, in haar kooi en bij Start, maar niet de hele tijd', () => {
    for (const chosen of [false, true]) {
      const test = new HenTest('petryk', chosen).run(60);
      const bites = test.sounds.filter(({ sound }) => sound === 'knabbel').length;
      expect(bites).toBeGreaterThan(5);
      expect(bites).toBeLessThan(90);
    }
  });

  it('ze laat zich steeds weer achternazitten', () => {
    const test = new HenTest('petryk', true);
    let walked = 0;
    let last = { x: test.hen.walker.x, z: test.hen.walker.z };
    test.run(90, ({ walker }) => {
      walked += gapTo(walker, last);
      last = { x: walker.x, z: walker.z };
      expect(gapTo(walker, henSpot)).toBeLessThan(2.6);
    });
    expect(walked).toBeGreaterThan(8);
  });

  it('hij roept alleen als ze los is', () => {
    const test = new HenTest('petryk', false).run(40);
    expect(calls(test)).toEqual([]);
    test.chosen = true;
    test.run(60);
    expect(shouts(test)).toBeGreaterThanOrEqual(5);
    expect(shouts(test)).toBeLessThanOrEqual(9);
    test.chosen = false;
    until(test, () => test.hen.where === 'kooi');
    const home = test.time + 0.05;
    test.run(20);
    expect(calls(test, home)).toEqual([]);
  });

  it('na een paar minuten roept hij zachter en minder vaak, maar hij houdt nooit op', () => {
    const loud: { time: number; strength: number }[] = [];
    const test: HenTest = new HenTest('petryk', true, { play: (sound, _at, strength) => void (sound === 'roep' && loud.push({ time: test.time, strength: strength ?? 1 })) });
    test.run(420);
    const starts = loud.filter(({ time }, i) => i === 0 || time - loud[i - 1]!.time > 0.3);
    const [fresh, late] = [starts.filter(({ time }) => time < 60), starts.filter(({ time }) => time > 360)];
    expect(late.length).toBeGreaterThan(2);
    expect(late.length).toBeLessThan(fresh.length);
    expect(late.at(-1)!.strength).toBeLessThan(fresh[0]!.strength * 0.7);
    expect(late.at(-1)!.strength).toBeGreaterThan(0.3);
  });

  it('steeds wisselen brengt ze niet in de war', () => {
    const test = new HenTest('petryk', false);
    for (const wait of [0.3, 1, 2.5, 0.6, 4, 7, 1.5]) {
      test.chosen = !test.chosen;
      test.run(wait, () => expect(isFree(childOf(test).walker, garden, 0.1)).toBe(true));
    }
    test.chosen = false;
    test.run(35);
    expect(test.hen.where).toBe('kooi');
    expect(childOf(test).doing).toBe('zit');
  });

  it('schrikt zij, dan valt hij op zijn billen, en staat hij daarna weer op', () => {
    const test = new HenTest('petryk', true);
    until(test, () => childOf(test).doing === 'staat' && apart(test) < 1);
    test.hen.startle({ ...test.world, dt: 0 }, guest(1, 0, 0.4));
    test.run(1);
    expect(childOf(test).doing).toBe('zit');
    expect(until(test, () => childOf(test).doing === 'staat', 8)).toBe(true);
  });

  it('bij rustig beeld valt hij nooit', () => {
    const test = new HenTest('petryk', true, { calm: true });
    test.run(90, () => expect(childOf(test).doing).not.toBe('valt'));
  });

  it('rent achter haar aan als het spel begint', () => {
    const test = new HenTest('petryk', true).run(3);
    const { walker } = childOf(test);
    const from = { x: walker.x, z: walker.z };
    test.hen.dash([{ x: -1.2, z: 1.5 }, { x: -2.6, z: 1.6 }]);
    test.run(4);
    expect(gapTo(walker, from)).toBeGreaterThan(1);
  });

  it('doet niet mee in een andere tuin', () => {
    const test = new HenTest('petryk', true, { map: { ...garden, id: 'shed' } }).run(12);
    expect(test.hen.props.visible).toBe(false);
    expect(calls(test)).toEqual([]);
  });
});

describe('de kip van verstoppertje', () => {
  const at = ({ hen: { walker } }: HenTest) => ({ x: walker.x, z: walker.z, yaw: walker.yaw });

  it('staat doodstil zolang je kijkt', () => {
    const test = new HenTest('hide', true).run(1);
    const before = at(test);
    test.run(60);
    expect(at(test)).toEqual(before);
  });

  it('is ergens anders als je even wegkijkt, maar nooit ver en nooit ergens doorheen', () => {
    let isWatched = false;
    const test = new HenTest('hide', true, { sees: () => isWatched });
    const places = new Set<string>();
    for (let i = 0; i < 12; i++) {
      isWatched = false;
      test.run(5, ({ walker }) => {
        expect(gapTo(walker, henSpot)).toBeLessThan(1);
        expect(isFree(walker, garden, 0.2)).toBe(true);
      });
      isWatched = true;
      test.run(1 / 60);
      const caught = at(test);
      places.add(`${caught.x.toFixed(1)} ${caught.z.toFixed(1)}`);
      test.run(2);
      // Vanaf het eerste beeld dat je weer kijkt.
      expect(at(test)).toEqual(caught);
    }
    expect(places.size).toBeGreaterThan(6);
  });

  it('heeft haar voeten onder de doos zodra je kijkt', () => {
    let isWatched = false;
    const test = new HenTest('hide', true, { sees: () => isWatched });
    until(test, () => test.hen.walker.speed > 0.6);
    expect(test.hen.rig.now.lift).toBeGreaterThan(-0.05);
    isWatched = true;
    test.run(1 / 60);
    expect(test.hen.rig.now.lift).toBeLessThan(-0.09);
    expect(test.hen.walker.speed).toBe(0);
  });

  it('loopt gewoon naar Start en terug als je kijkt', () => {
    const test = new HenTest('hide').run(1);
    test.chosen = true;
    test.run(8);
    expect(gapTo(test.hen.walker, henSpot)).toBeLessThan(0.1);
    test.chosen = false;
    test.run(8);
    expect(test.hen.where).toBe('kooi');
  });

  it('laat van schrik de doos vallen en blijft waar ze is', () => {
    const test = new HenTest('hide', true).run(1);
    const before = at(test);
    test.hen.startle({ ...test.world, dt: 0 }, guest(1, 0, 0.4));
    test.run(4);
    expect(at(test)).toEqual(before);
    expect(test.sounds.filter(({ sound }) => sound === 'doos-plof')).toHaveLength(1);
  });
});

describe.each(['impostor', 'petryk', 'hide'] as const)('de spullen van %s', (id) => {
  it('blijven binnen de tralies en passen door het deurtje', () => {
    const cage = layout.cages[id];
    const spot = new Vector3();
    /** Hoe ver alles wat ze draagt opzij en naar voren steekt, vanuit het midden van haar kooi, en hoe hoog en breed het is waar het deurtje zit. */
    const reach = ({ hen }: HenTest) => {
      hen.rig.stand.updateWorldMatrix(true, true);
      const most = { side: 0, front: 0, doorSide: 0, doorTop: 0 };
      hen.rig.stand.traverseVisible((part) => {
        // De veren en de kleren zelf rekt de videokaart uit, dus alleen de losse stukken.
        if (!(part instanceof Mesh) || part instanceof SkinnedMesh || part.geometry.type === 'PlaneGeometry') return;
        const { position } = part.geometry.attributes;
        for (let i = 0; i < position!.count; i += 3) {
          spot.fromBufferAttribute(position!, i).applyMatrix4(part.matrixWorld);
          const [dx, dz] = [spot.x - cage.x, spot.z - cage.z];
          const [side, front] = [Math.abs(dx * Math.cos(cage.turn) - dz * Math.sin(cage.turn)), dx * Math.sin(cage.turn) + dz * Math.cos(cage.turn)];
          most.side = Math.max(most.side, side);
          most.front = Math.max(most.front, Math.abs(front));
          if (Math.abs(front - CAGE.depth / 2 + 0.01) > 0.02) continue;
          most.doorSide = Math.max(most.doorSide, side);
          most.doorTop = Math.max(most.doorTop, spot.y - garden.terrain(cage.x, cage.z));
        }
      });
      return most;
    };
    const test = new HenTest(id, false, { guests: [{ ...guest(1, 0, 0), x: cage.x + 0.1, z: cage.z + 0.9 }] });
    for (let i = 0; i < 160; i++) {
      test.run(0.2);
      const { side, front } = reach(test);
      expect(side, `opzij na ${test.time.toFixed(1)} s`).toBeLessThan(CAGE.width / 2 - 0.02);
      expect(front, `naar voren na ${test.time.toFixed(1)} s`).toBeLessThan(CAGE.depth / 2 - 0.02);
    }
    for (const chosen of [true, false]) {
      test.chosen = chosen;
      test.run(9, () => {
        const { doorSide, doorTop } = reach(test);
        expect(doorSide).toBeLessThan(DOOR.width / 2);
        expect(doorTop).toBeLessThan(CAGE.tray + DOOR.height);
      });
    }
  });
});
