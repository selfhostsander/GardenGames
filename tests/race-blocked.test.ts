import { afterEach, describe, expect, it, vi } from 'vitest';
import { garden, layout } from '../src/maps/garden';
import { LOCK, beforeCage } from '../src/maps/layout';
import type { RaceHen } from '../src/render/hens/race';
import { CAR, Planner } from '../src/render/hens/raceDrive';
import type { HenGuest } from '../src/render/hens/world';
import { wrapAngle } from '../src/sim/pigeon';
import type { Spot } from '../src/sim/walker';
import { HenTest } from './henWorld';

afterEach(() => vi.unstubAllGlobals());

const DT = 1 / 60;
const cage = layout.cages.race;
/** Een plek voor haar kooi: zoveel naar rechts, en zo ver voor het midden. */
const before = (right: number, front: number): Spot => {
  const { x, z } = beforeCage(cage, front);
  return { x: x + Math.cos(cage.turn) * right, z: z - Math.sin(cage.turn) * right };
};
const guests = (spots: readonly Spot[]): HenGuest[] => spots.map(({ x, z }, id) => ({ id, x, y: 0, z, yaw: 0, pecks: 0, ready: false }));

/** Let erop dat ze blijft rijden als een auto: nooit opzij, nooit met een sprong, en nooit door een voorwerp. */
function watch(hen: RaceHen): () => void {
  const planner = new Planner();
  const axle = () => {
    const { x, z, yaw } = hen.walker;
    return { x: x + Math.sin(yaw) * CAR.back, z: z + Math.cos(yaw) * CAR.back, yaw, rolled: hen.drive.rolled, slip: hen.drive.slip };
  };
  let last = axle();
  return () => {
    const now = axle();
    const [dx, dz, middle] = [now.x - last.x, now.z - last.z, last.yaw + wrapAngle(now.yaw - last.yaw) / 2];
    expect(Math.hypot(dx, dz), 'een sprong').toBeLessThan(0.05);
    if (now.slip === 0 && last.slip === 0) {
      expect(Math.abs(Math.cos(middle) * dx - Math.sin(middle) * dz) / DT, 'opzij').toBeLessThan(0.002);
      expect(now.rolled - last.rolled, 'draaiende wielen').toBeCloseTo(-Math.sin(middle) * dx - Math.cos(middle) * dz, 4);
    }
    expect(planner.short(hen.drive, garden), 'in een voorwerp').toBeLessThan(0.02);
    last = now;
  };
}

/** Zoveel seconden doet ze over haar rit, en zo vaak toetert ze. `move` verzet de spelers elk beeld. */
function ride(way: 'heen' | 'terug', spots: readonly Spot[], move: (guest: HenGuest, hen: RaceHen, time: number) => void = () => {}, world = {}) {
  const goal = way === 'heen' ? 'start' : 'kooi';
  const test = new HenTest('race', way === 'terug', world).run(1);
  const hen = test.hen as RaceHen;
  const check = watch(hen);
  const all = guests(spots);
  test.world.guests = all;
  test.chosen = way === 'heen';
  test.sounds.length = 0;
  let [frames, rocked, sign] = [0, 0, 0];
  let taken = Infinity;
  test.run(16, () => {
    frames++;
    check();
    if (hen.where === goal) taken = Math.min(taken, frames * DT);
    if (taken < Infinity) return;
    const now = Math.sign(Math.round(hen.drive.speed * 10));
    if (now && sign && now !== sign) rocked++;
    sign = now || sign;
    for (const guest of all) move(guest, hen, test.time);
  });
  const honks = test.sounds.filter(({ sound, time }) => sound === 'toeter' && time < 1 + taken).length;
  return { taken, honks, rocked };
}

const SPOTS: Record<string, readonly Spot[]> = {
  'bij het slotje': [before(0, LOCK.away)],
  'pal voor het deurtje': [before(0, 0.58)],
  'schuin voor het deurtje': [before(-0.3, LOCK.away)],
  'met zijn drieën voor de kooi': [before(-0.35, 0.75), before(0, 0.75), before(0.35, 0.75)],
  'in een rij dwars over het gras': [-0.8, -0.4, 0, 0.4, 0.8].map((right) => before(right, 1.2)),
  'midden op haar weg': [{ x: 0.4, z: -0.9 }],
  'op haar plek bij Start': [layout.henSpot],
};

/** Rent, net zo snel als een speler kan, steeds naar een plek vlak voor haar bumper. */
const tease = (guest: HenGuest, { walker, drive }: RaceHen, time: number) => {
  const far = (Math.floor(time * 2) % 2 ? 0.5 : 0.8) * (drive.back ? -1 : 1);
  const [dx, dz] = [walker.x - Math.sin(walker.yaw) * far - guest.x, walker.z - Math.cos(walker.yaw) * far - guest.z];
  const step = Math.min(1, (3 * DT) / Math.max(1e-6, Math.hypot(dx, dz)));
  guest.x += dx * step;
  guest.z += dz * step;
};

describe('de racekip met spelers in de weg', () => {
  for (const [name, spots] of Object.entries(SPOTS)) {
    it(`komt altijd aan als er iemand staat: ${name}`, () => {
      const out = ride('heen', spots);
      expect(out.taken).toBeLessThan(6.5);
      expect(out.honks).toBeGreaterThan(0);
      expect(out.honks).toBeLessThan(6);
      const home = ride('terug', spots);
      expect(home.taken).toBeLessThan(8.5);
      expect(home.honks).toBeLessThan(6);
    });
  }

  it('wipt heen en weer als ze er niet uit kan, maar niet voor wie weinig beweging wil', () => {
    expect(ride('heen', SPOTS['bij het slotje']!).rocked).toBeGreaterThan(1);
    const calm = ride('heen', SPOTS['bij het slotje']!, undefined, { calm: true });
    expect(calm.rocked).toBe(0);
    expect(calm.taken).toBeLessThan(6.5);
  });

  it('laat zich ook niet ophouden door wie steeds voor haar gaat staan', () => {
    for (const from of [before(0, 0.7), before(0.5, 1.5), { x: 0.4, z: -0.3 }, { x: -1.2, z: 0.5 }]) {
      const out = ride('heen', [from], tease);
      expect(out.taken).toBeLessThan(7);
      expect(out.honks).toBeLessThan(8);
      expect(ride('terug', [from], tease).taken).toBeLessThan(12);
    }
  });

  it('rijdt om wie op het gras staat heen, met ruimte ertussen', () => {
    const [guest] = SPOTS['midden op haar weg']!;
    let nearest = Infinity;
    ride('heen', [guest!], (_, { walker: { x, z, yaw } }) => {
      const [dx, dz] = [guest!.x - x, guest!.z - z];
      const [far, side] = [-Math.sin(yaw) * dx - Math.cos(yaw) * dz, Math.cos(yaw) * dx - Math.sin(yaw) * dz];
      nearest = Math.min(nearest, Math.hypot(Math.max(0, Math.abs(far) - CAR.long), Math.max(0, Math.abs(side) - CAR.half)));
    });
    expect(nearest).toBeGreaterThan(0.1);
  });

  it('blijft bij Start nooit voorgoed staan, en toetert dan ook niet eindeloos', () => {
    const test = new HenTest('race', true).run(1);
    const hen = test.hen as RaceHen;
    const check = watch(hen);
    let [waits, longest] = [0, 0];
    test.run(90, () => {
      check();
      const { track, done } = hen.drive;
      // Zodra ze op gang is, stapt er iemand pal voor haar, en die blijft daar tot ze klaar is.
      if (!track) test.world.guests = [];
      else if (test.world.guests.length === 0 && hen.drive.speed > 0.6) test.world.guests = guests([track.at(Math.min(track.length, done + 1.1))]);
      waits = hen.drive.track && Math.abs(hen.drive.speed) < 0.05 ? waits + DT : 0;
      longest = Math.max(longest, waits);
    });
    expect(longest).toBeGreaterThan(1);
    expect(longest).toBeLessThan(6);
    expect(test.sounds.filter(({ sound }) => sound === 'toeter').length).toBeLessThan(60);
  });
});
