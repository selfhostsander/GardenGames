import { afterEach, describe, expect, it, vi } from 'vitest';
import { Mesh, SkinnedMesh, Vector3 } from 'three';
import { layout } from '../src/maps/garden';
import { garden } from '../src/maps/garden';
import { CAGE } from '../src/maps/layout';
import { DOOR } from '../src/render/cages';
import { gapTo, headingTo } from '../src/render/hens/mover';
import { isFree } from '../src/render/hens/route';
import type { HenGuest } from '../src/render/hens/world';
import { wrapAngle } from '../src/sim/pigeon';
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
  /** Hoe ver ze van iemand afgekeerd staat: 0 is recht aankijken, pi is precies met haar rug naar hem toe. */
  const turnedFrom = ({ hen: { walker } }: HenTest, at: HenGuest) => Math.abs(wrapAngle(headingTo(walker, at) - walker.yaw));
  const leafGap = ({ hen }: HenTest) => {
    const leaf = hen.rig.stand.getObjectByName('slablaadje')!;
    hen.rig.stand.updateWorldMatrix(true, true);
    const at = leaf.getWorldPosition(new Vector3());
    return Math.hypot(at.x - hen.walker.x, at.z - hen.walker.z);
  };

  it('keert je de rug toe als je dichtbij komt, ook als je om haar heen loopt', () => {
    const visitor = guest(1, 0, 1);
    const test = new HenTest('petryk', true, { guests: [visitor] }).run(1.5);
    let angle = 0;
    test.run(14, () => {
      angle += 0.5 / 60;
      Object.assign(visitor, { x: henSpot.x + Math.sin(angle), z: henSpot.z + Math.cos(angle) });
      // Als ze gluurt, draait ze een stukje bij, maar nooit zo ver dat je het blaadje ziet.
      expect(turnedFrom(test, visitor)).toBeGreaterThan(1.9);
    });
    expect(test.sounds.some(({ sound }) => sound === 'mijn')).toBe(true);
  });

  it('gluurt over haar schouder of je er nog bent', () => {
    const visitor = guest(1, 0.2, 1);
    const test = new HenTest('petryk', true, { guests: [visitor] }).run(1);
    let looked = 0;
    test.run(12, ({ rig, walker }) => {
      const off = Math.abs(wrapAngle(headingTo(walker, visitor) - walker.yaw - rig.now.twist - rig.now.look));
      if (off < 0.5) looked++;
    });
    expect(looked).toBeGreaterThan(40);
  });

  it('gaat weer gewoon staan als je weg bent', () => {
    const guests = [guest(1, 0, 1)];
    const test = new HenTest('petryk', true, { guests }).run(4);
    guests.length = 0;
    test.run(5);
    expect(Math.abs(wrapAngle(test.hen.walker.yaw - henSpot.yaw))).toBeLessThan(0.1);
  });

  it('laat haar blaadje nooit los, niet onderweg en niet van schrik', () => {
    const test = new HenTest('petryk', false, { guests: [guest(1, 0, 1)] });
    const holds = () => expect(leafGap(test)).toBeLessThan(0.34);
    test.run(4, holds);
    test.chosen = true;
    test.run(7, holds);
    test.hen.startle({ ...test.world, dt: 0 }, guest(1, 0, 0.4));
    test.run(3, holds);
    test.chosen = false;
    test.run(8, holds);
    expect(test.hen.where).toBe('kooi');
  });

  it('snoept ervan, maar niet de hele tijd', () => {
    const test = new HenTest('petryk', true).run(60);
    const bites = test.sounds.filter(({ sound }) => sound === 'knabbel').length;
    expect(bites).toBeGreaterThan(5);
    expect(bites).toBeLessThan(90);
    expect(test.sounds.some(({ sound }) => sound === 'knuffel')).toBe(true);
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
