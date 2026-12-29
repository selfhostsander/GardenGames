import { afterEach, describe, expect, it, vi } from 'vitest';
import recording from '../src/audio/petryk.mp3?inline';
import { CALL_LENGTH, CALL_START } from '../src/audio/petrykCall';
import { petrykFalcon } from '../src/maps/falcon';
import { petrykOrchard } from '../src/maps/orchard';
import { mapOf } from '../src/maps/rounds';
import { petrykYard } from '../src/maps/yard';
import type { PetrykMap } from '../src/maps/types';
import type { ChildNews } from '../src/render/petrykChild';
import { childAt, walkTime } from '../src/sim/petrykWalk';
import { wrapAngle } from '../src/sim/pigeon';
import { isOver } from '../src/sim/shape';
import { fakeCanvas } from './fakeCanvas';

const gardens = [['boomgaard', petrykOrchard], ['schuurtjestuin', petrykYard], ['Valkentuin', petrykFalcon]] as const;
/** Alle tochten die het in een tuin kan maken. */
const trips = ({ petryk: { places } }: PetrykMap) => places.flatMap((_, from) => [...places.keys()].filter((to) => to !== from).map((to) => [from, to] as const));
const gap = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

describe.each(gardens)('het kindje loopt in de %s', (_, garden) => {
  const { places, away } = garden.petryk;

  it('tussen elk paar plekken nergens doorheen, en komt altijd aan', () => {
    for (const [from, to] of trips(garden)) {
      const name = `${from} naar ${to}`;
      const time = walkTime(places, from, to);
      const [start, end] = [places[from]!.petryk.child, places[to]!.petryk.child];
      expect(time, name).toBeLessThan(garden === petrykOrchard ? 17 : 26);
      let last = childAt(places, to, { from, time: 0 });
      expect(last, name).toEqual(start);
      for (let at = 0; at <= time; at += 1 / 60) {
        const now = childAt(places, to, { from, time: at });
        expect(gap(now, last) * 60, name).toBeLessThan(1.3);
        expect(Math.abs(wrapAngle(now.yaw - last.yaw)) * 60, name).toBeLessThan(5);
        const floor = away.terrain(now.x, now.z);
        const thing = away.colliders.find((c) => c.height > floor && (c.base ?? 0) < floor + 1.1 && isOver(c, now.x, now.z, 0.2));
        expect(thing, `${name}, op ${now.x.toFixed(2)}, ${now.z.toFixed(2)}`).toBeUndefined();
        last = now;
      }
      expect(gap(last, end), name).toBeLessThan(0.03);
      expect(childAt(places, to, { from, time: time + 5 })).toEqual(end);
      expect(childAt(places, to, null)).toEqual(end);
    }
  });

  it('en is dan nergens solide', () => {
    for (const { petryk, colliders } of places) {
      expect(petryk.away.colliders).toHaveLength(colliders.length - 1);
      expect(petryk.away.petryk).toBe(petryk);
    }
  });
});

it('de tuin van een ronde heeft zijn botsvorm alleen als het kindje er solide staat', () => {
  const round = { mode: 'petryk', child: 2 } as Parameters<typeof mapOf>[0];
  const place = petrykOrchard.petryk.places[2]!;
  expect(mapOf({ ...round, solid: true } as typeof round)).toBe(place);
  expect(mapOf({ ...round, solid: false } as typeof round)).toBe(place.petryk.away);
});

it('zit er in petryk.mp3 net iets meer dan de hele roep', () => {
  // Elk stukje mp3 duurt 24 milliseconde. Het eerste is geen geluid.
  const sound = Uint8Array.from(atob(recording.split(',')[1]!), (letter) => letter.charCodeAt(0));
  const RATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  let seconds = -0.024;
  for (let at = 0; at < sound.length; at += 3 * RATES[sound[at + 2]! >> 4]! + ((sound[at + 2]! >> 1) & 1)) {
    expect([sound[at], sound[at + 1]! & 0xfe]).toEqual([0xff, 0xfa]);
    seconds += 0.024;
  }
  expect(CALL_START).toBeGreaterThan(0.1);
  expect(seconds - CALL_START - CALL_LENGTH).toBeGreaterThan(0.1);
  expect(seconds).toBeLessThan(6);
});

describe('het kindje in beeld', () => {
  afterEach(() => vi.unstubAllGlobals());
  const make = async () => {
    vi.stubGlobal('document', { createElement: fakeCanvas });
    const { PetrykChild } = await import('../src/render/petrykChild');
    const child = new PetrykChild();
    child.enter(petrykOrchard);
    child.tell(null);
    child.update(1 / 60);
    return child;
  };
  const still: ChildNews = { child: 0, walk: null, leaving: false, callLeft: 0 };
  const { places } = petrykOrchard.petryk;

  it('loopt bij iedereen gelijk, ook bij wie later binnenkomt of haperend nieuws krijgt', async () => {
    const [first, late] = [await make(), await make()];
    const whole = walkTime(places, 0, 4);
    let joined = false;
    for (let frame = 0; frame / 60 < whole + 1; frame++) {
      const time = frame / 60;
      const news = { ...still, child: 4, walk: time < whole ? { from: 0, time } : null };
      // Elke seconde nieuws, en soms een tiende te laat.
      if (frame % 60 === 0) first.tell({ ...news, walk: news.walk && { from: 0, time: Math.max(0, time - (frame % 120 ? 0.1 : 0)) } });
      if (time > 6 && frame % 60 === 0) {
        late.tell(news);
        joined = true;
      }
      const before = first.root.position.clone();
      first.update(1 / 60);
      late.update(1 / 60);
      expect(first.root.position.distanceTo(before) * 60).toBeLessThan(1.7);
      if (joined) expect(gap(first.root.position, late.root.position)).toBeLessThan(0.25);
    }
    expect(gap(first.root.position, places[4]!.petryk.child)).toBeLessThan(1e-6);
    expect(gap(late.root.position, places[4]!.petryk.child)).toBeLessThan(1e-6);
    expect(first.root.rotation.y).toBeCloseTo(places[4]!.petryk.child.yaw);
  });

  it('zet echte stappen, zonder te glijden', async () => {
    const child = await make();
    const { boots } = child['baby'];
    child.tell({ ...still, child: 3, walk: { from: 0, time: 0 } });
    let steps = 0;
    const before = boots.map(({ x, z, from }) => ({ x, z, from }));
    for (let i = 0; i < walkTime(places, 0, 3) * 60; i++) {
      child.update(1 / 60);
      boots.forEach((boot, side) => {
        const was = before[side]!;
        if (!boot.from && !was.from) expect(gap(boot, was)).toBeLessThan(1e-6);
        if (was.from && !boot.from) steps++;
        before[side] = { x: boot.x, z: boot.z, from: boot.from };
      });
    }
    expect(steps).toBeGreaterThan(40);
  });

  it('beweegt zijn mond met de opname mee, twee keer in één roep, en is stil als hij niet roept', async () => {
    const child = await make();
    const { pose } = child['baby'];
    child.tell({ ...still, callLeft: 10 });
    const open: number[] = [];
    for (let i = 0; i < 600; i++) {
      child.update(1 / 60);
      if (pose.mouth > 0.5) open.push(i / 60);
    }
    // Per keer afspelen klinkt het twee keer, met stilte ertussen.
    for (const [from, to] of [[0, 1], [3, 4.7], [5.15, 6.2], [8.2, 9.9]] as const) expect(open.some((at) => at > from && at < to), `${from}`).toBe(true);
    for (const [from, to] of [[1.3, 2.9], [4.8, 5.1], [6.5, 8.1]] as const) expect(open.some((at) => at > from && at < to), `${from}`).toBe(false);
    child.tell(still);
    child.update(1 / 60);
    expect(pose.mouth).toBe(0);
  });
});
