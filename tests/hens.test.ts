import { afterEach, describe, expect, it, vi } from 'vitest';
import { garden, layout } from '../src/maps/garden';
import type { GameHen } from '../src/render/hens/hen';
import { gapTo } from '../src/render/hens/mover';
import { GuestRoom } from '../src/net/guestRoom';
import { HostRoom } from '../src/net/hostRoom';
import { CHOICES, choiceOf } from '../src/sim/modes';
import { NO_INPUT, STEP, resolveCollisions, spawnPigeon } from '../src/sim/pigeon';
import { isOver } from '../src/sim/shape';
import { CoopTest, HenTest } from './henWorld';
import { line } from './line';
import { walkTo } from './walk';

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

describe('alle kippen samen', () => {
  /** Hoe dicht twee losse kippen bij elkaar zijn, vergeleken met hoe breed ze samen zijn. Een kip in haar kooi telt niet mee. */
  const tightest = ({ coop }: CoopTest): number => {
    const loose = [...coop.hens.values()].filter((hen) => hen.isLoose);
    return Math.min(Infinity, ...loose.flatMap((a, i) => loose.slice(i + 1).map((b) => gapTo(a.walker, b.walker) / (a.girth + b.girth))));
  };

  it('lopen bij het wisselen om elkaar heen', () => {
    const tight: string[] = [];
    const all: number[] = [];
    for (const from of CHOICES) {
      for (const to of CHOICES) {
        if (from === to) continue;
        const test = new CoopTest(from).run(1.5);
        test.state = { ...test.state, choice: to };
        let least = Infinity;
        test.run(9, () => {
          least = Math.min(least, tightest(test));
          for (const hen of test.coop.hens.values()) expect(hits(hen)).toBeUndefined();
        }, 1 / 30);
        all.push(least);
        if (least < 1.05) tight.push(`${from} > ${to}: ${least.toFixed(2)}`);
        expect(test.chosen.where, `${from} > ${to}`).toBe('start');
        expect(test.coop.hens.get(from)!.where, `${from} > ${to}`).toBe('kooi');
      }
    }
    // Meestal lopen er echt twee tegelijk los.
    expect(all.filter(Number.isFinite).length).toBeGreaterThan(50);
    expect(tight).toEqual([]);
  }, 60_000);

  it('laten er na heel snel kiezen precies één los', () => {
    const test = new CoopTest('impostor').run(1.5);
    for (let i = 0; i < 45; i++) {
      test.state = { ...test.state, choice: CHOICES[(i * 4) % 9]! };
      test.run(0.08 + (i % 5) * 0.17, () => {
        for (const hen of test.coop.hens.values()) expect(hits(hen)).toBeUndefined();
      });
    }
    test.run(12);
    expect([...test.coop.hens.values()].filter(({ where }) => where !== 'kooi')).toEqual([test.chosen]);
    expect(CHOICES.filter((id) => test.doors[id].wants)).toEqual([test.state.choice]);
  });

  it('draait om als je haar vlak voor haar deurtje of half in haar kooi weer kiest', () => {
    for (const near of [1.1, 0.75, 0.5, 0.25]) {
      const test = new CoopTest('ffa').run(1.5);
      test.state = { ...test.state, choice: 'tag' };
      const hen = test.coop.hens.get('ffa')!;
      let left = 1200;
      while (left-- > 0 && gapTo(hen.walker, layout.cages.ffa) > near) test.step();
      expect(left, `${near}`).toBeGreaterThan(0);
      test.state = { ...test.state, choice: 'ffa' };
      test.run(9, () => expect(hits(hen)).toBeUndefined());
      expect(hen.where, `${near}`).toBe('start');
      expect(test.coop.hens.get('tag')!.where, `${near}`).toBe('kooi');
    }
  });

  it('lopen ook na een lange hapering nergens doorheen', () => {
    for (const dt of [0.1, 0.4, 2]) {
      const test = new CoopTest('light').run(1.5);
      test.state = { ...test.state, choice: 'hide' };
      test.run(14, () => {
        for (const hen of test.coop.hens.values()) expect(hits(hen)).toBeUndefined();
      }, dt);
      expect(test.chosen.where, `${dt}`).toBe('start');
    }
  });

  it('staan meteen goed bij wie binnenkomt, ook als de keuze iets later binnen is', () => {
    const test = new CoopTest('impostor');
    test.step();
    expect(test.chosen.where).toBe('start');
    test.run(0.3);
    test.state = { ...test.state, choice: 'petryk' };
    test.run(0.05);
    expect(test.chosen.where).toBe('start');
    expect(gapTo(test.chosen.walker, layout.henSpot)).toBeLessThan(0.3);
    expect(test.coop.hens.get('impostor')!.where).toBe('kooi');
  });

  it('staan in de tuin van een ander meteen op hun nieuwe plek', () => {
    const test = new CoopTest('impostor').run(3);
    test.coop.arrive();
    expect(test.coop.visible).toEqual([]);
    test.state = { ...test.state, choice: 'race' };
    test.step();
    expect(test.chosen.where).toBe('start');
    expect(test.coop.hens.get('impostor')!.where).toBe('kooi');
    expect(test.coop.visible).toHaveLength(9);
  });

  it('komen er vanzelf bij als hun veren later klaar zijn dan de tuin', () => {
    const test = new CoopTest('tag');
    const counts: number[] = [];
    test.run(0.2, () => counts.push(test.coop.hens.size));
    expect(counts.slice(0, 9)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(test.chosen.where).toBe('start');
  });

  it('schrikken als je pikt, en gaan daarna weer verder', () => {
    const test = new CoopTest('petryk').run(2);
    const { x, z } = test.chosen.walker;
    const guest = (pecks: number) => [{ id: 1, x, z: z + 0.4, y: 0, yaw: 0, pecks, ready: false }];
    test.state = { ...test.state, guests: guest(0) };
    test.run(1.5);
    test.state = { ...test.state, guests: guest(1) };
    let far = 0;
    test.run(1.5, () => { far = Math.max(far, gapTo(test.chosen.walker, { x, z })); });
    expect(far).toBeGreaterThan(0.15);
    test.run(10, () => expect(hits(test.chosen)).toBeUndefined());
    expect(test.chosen.where).toBe('start');
  });
});

describe('wie er kiest', () => {
  /** Een host met één gast, die allebei hun eigen kippen zien. */
  const together = async () => {
    const host = new HostRoom(garden, 'Host');
    const [hostSide, guestSide] = line();
    host.accept(hostSide);
    const guest = await GuestRoom.join(guestSide, garden, 'Gast', 'frog', 'Gast');
    const [forHost, forGuest] = [new CoopTest(choiceOf(host.lobby)), new CoopTest(choiceOf(guest.lobby))];
    let time = 0;
    const run = (seconds: number) => {
      for (let i = 0; i < seconds / STEP; i++) {
        time += STEP;
        guest.step(NO_INPUT, time);
        host.step(NO_INPUT, time);
        for (const [test, room] of [[forHost, host], [forGuest, guest]] as const) {
          test.state = { ...test.state, choice: choiceOf(room.lobby) };
          test.step(STEP);
        }
      }
    };
    run(2);
    return { host, guest, forHost, forGuest, run };
  };
  const loose = ({ coop }: CoopTest) => [...coop.hens.values()].filter(({ where }) => where !== 'kooi').map(({ id }) => id);

  it('laat bij iedereen dezelfde kip los als de host kiest, ook bij Toernooi', async () => {
    const { host, forHost, forGuest, run } = await together();
    for (const choice of ['tag', 'parkour', 'tournament', 'hide'] as const) {
      if (choice === 'tournament') host.setTournament(['tag', 'ffa', 'impostor']);
      else host.setMode(choice);
      run(11);
      expect(loose(forHost)).toEqual([choice]);
      expect(loose(forGuest)).toEqual([choice]);
      expect(forGuest.chosen.where).toBe('start');
    }
  }, 30_000);

  it('laat een gast niets kiezen', async () => {
    const { host, guest, forHost, forGuest, run } = await together();
    const before = choiceOf(host.lobby);
    guest.setMode();
    guest.setTournament();
    run(3);
    expect(choiceOf(host.lobby)).toBe(before);
    expect([loose(forHost), loose(forGuest)]).toEqual([[before], [before]]);
  });
});

it('de losse kip houdt niemand tegen', () => {
  // Ze staat er alleen op het beeld: op haar plek ligt niets waar je tegenaan loopt.
  const { x, z } = layout.henSpot;
  expect(resolveCollisions(x, z, 0.16, garden, garden.terrain(x, z))).toEqual({ x, z });
  expect(walkTo(garden, { ...spawnPigeon(garden, 0), x: x - 1.2, z: z + 0.5 }, { x, z }, (at) => gapTo(at, { x, z }) < 0.1)?.metres).toBeLessThan(1.5);
});
