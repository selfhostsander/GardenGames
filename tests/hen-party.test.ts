import { afterEach, describe, expect, it, vi } from 'vitest';
import { garden, layout } from '../src/maps/garden';
import { LOCK, beforeCage } from '../src/maps/layout';
import type { GameHen } from '../src/render/hens/hen';
import { PLACES, lineSpot } from '../src/render/hens/party';
import { CRATE } from '../src/render/hens/tournamentGear';
import type { HenGuest } from '../src/render/hens/world';
import { CHOICES, type GameChoice, type GameMode } from '../src/sim/modes';
import { isOver } from '../src/sim/shape';
import { gapTo } from '../src/sim/walker';
import { CoopTest } from './henWorld';

afterEach(() => vi.unstubAllGlobals());

/** Samen zit elke kip hierin, en elk lastig duo ook. */
const LONGEST: readonly (readonly GameMode[])[] = [
  ['race', 'impostor', 'tag', 'petryk', 'ffa'],
  ['parkour', 'light', 'hide', 'tag', 'petryk'],
];
const at = (games: readonly GameMode[]) => ({ choice: 'tournament' as const, games });
const looseIn = ({ coop }: CoopTest): GameChoice[] => CHOICES.filter((id) => coop.hens.get(id)!.where !== 'kooi');
const gold = (test: CoopTest): GameHen => test.coop.hens.get('tournament')!;
const guest = (id: number, x: number, z: number): HenGuest => ({ id, x, z, y: 0, yaw: 0, speed: 0, pecks: 0, ready: false });

/** Kijkt elk beeld of er geen kip vastzit, nergens doorheen gaat, en of er niemand anders op de plek naast Start blijft. */
class Watch {
  private readonly since = new Map<GameHen, { x: number; z: number; time: number }>();
  /** Het langst dat een kip onderweg was zonder op te schieten, en dat een ander op het kistje stond. */
  stuck = 0;
  squatted = 0;
  private squats = 0;

  look = (test: CoopTest): void => {
    let isTaken = false;
    for (const hen of test.coop.hens.values()) {
      const { walker: { x, z }, where } = hen;
      const own = layout.cages[hen.id];
      const height = hen.rig.floor + hen.rig.air;
      const hit = garden.colliders.find((c) => !(Math.hypot(c.x - own.x, c.z - own.z) < 0.05) && height < c.height - 0.02 && (c.base ?? 0) < height + 0.35 && isOver(c, x, z, 0.06));
      expect(hit && `${hen.id} ${where} op ${x.toFixed(2)}, ${z.toFixed(2)}`).toBeUndefined();
      if (hen.isExtra && gapTo(hen.walker, layout.henSpot) < CRATE.depth / 2) isTaken = true;
      const last = this.since.get(hen);
      if (!last || (where !== 'heen' && where !== 'terug') || gapTo(last, hen.walker) > 0.3) this.since.set(hen, { x, z, time: test.time });
      else this.stuck = Math.max(this.stuck, test.time - last.time);
    }
    this.squats = isTaken ? this.squats + 1 / 60 : 0;
    this.squatted = Math.max(this.squatted, this.squats);
  };
}

/** Telt af zoals de host dat doet. */
function countDown(test: CoopTest, each: () => void = () => {}): void {
  for (let count = 5; count > 0; count--) {
    test.state = { ...test.state, count };
    test.run(1, each);
  }
}

describe('een toernooi in de tuin', () => {
  it('tikt de kooien van links naar rechts open, in welke volgorde de spellen ook staan', () => {
    for (const games of [['race', 'impostor', 'tag'], ['tag', 'race', 'impostor']] as const) {
      const test = new CoopTest('ffa').run(1.5);
      test.state = { ...test.state, ...at(games) };
      const opened: GameChoice[] = [];
      test.run(14, () => {
        for (const id of CHOICES) {
          if (!test.doors[id].wants || opened.includes(id) || id === 'ffa') continue;
          // Ze staat er zelf voor als er een opengaat.
          if (id !== 'tournament') expect(gapTo(gold(test).walker, layout.cages[id])).toBeLessThan(1.1);
          opened.push(id);
        }
      });
      expect(opened).toEqual(['tournament', 'impostor', 'tag', 'race']);
      expect(looseIn(test)).toEqual(['impostor', 'tag', 'race', 'tournament']);
      expect(gold(test).where).toBe('start');
    }
  });

  it.each(LONGEST)('loopt niet vast en laat het kistje vrij: %s, %s, %s, %s, %s', (...games) => {
    const test = new CoopTest('tag').run(1.5);
    test.state = { ...test.state, ...at(games), guests: games.map((id, i) => ({ ...guest(i, 0, 0), ...beforeCage(layout.cages[id], LOCK.away) })) };
    const watch = new Watch();
    test.run(14, () => watch.look(test));
    expect(looseIn(test).toSorted()).toEqual([...games, 'tournament'].toSorted());
    expect(gapTo(gold(test).walker, layout.henSpot)).toBeLessThan(0.1);
    expect(gold(test).rig.floor).toBeCloseTo(CRATE.height, 1);
    test.run(25, () => watch.look(test));
    expect(watch.stuck).toBeLessThan(4);
    expect(watch.squatted).toBeLessThan(0.6);
    countDown(test, () => watch.look(test));
    expect(watch.stuck).toBeLessThan(4);
  }, 30_000);

  it.each(LONGEST)('staat voor de laatste tel op een rij naast de gouden kip: %s, %s, %s, %s, %s', (...games) => {
    for (const waits of [2, 5.5, 8, 20]) {
      const test = new CoopTest('tag').run(1.5);
      test.state = { ...test.state, ...at(games) };
      test.run(waits);
      for (let count = 5; count > 1; count--) {
        test.state = { ...test.state, count };
        test.run(1);
      }
      expect(gapTo(gold(test).walker, layout.henSpot), `${waits}`).toBeLessThan(waits < 8 ? 1 : 0.2);
      const extras = games.map((id) => test.coop.hens.get(id)!).filter(({ where }) => where !== 'kooi');
      if (waits > 5) expect(extras.length, `${waits}`).toBeGreaterThan(0);
      // Alleen de racekip mag nog rijden: een auto die de verkeerde kant op staat, moet eerst keren.
      const late = extras.filter(({ id, walker }) => id !== 'race' && !extras.some((_, i) => gapTo(walker, lineSpot(i)) < 0.45));
      expect(late.map(({ id, where, walker }) => `${id} ${where} ${walker.x.toFixed(2)} ${walker.z.toFixed(2)}`), `${waits}`).toEqual([]);
      // Op de laatste tel rent iedereen weg.
      test.state = { ...test.state, count: 1 };
      test.run(1);
      expect(extras.every(({ where }) => where === 'weg')).toBe(true);
    }
  }, 30_000);

  it('gaat allemaal naar huis bij een gewoon spel, met die kip naast Start', () => {
    for (const choice of ['ffa', 'hide'] as const) {
      const test = new CoopTest('light').run(1.5);
      test.state = { ...test.state, ...at(LONGEST[0]!) };
      test.run(20);
      test.state = { ...test.state, choice, games: [] };
      const watch = new Watch();
      test.run(11, () => watch.look(test));
      expect(looseIn(test)).toEqual([choice]);
      expect(CHOICES.filter((id) => test.doors[id].wants)).toEqual([choice]);
      expect(gapTo(test.chosen.walker, layout.henSpot)).toBeLessThan(0.6);
      expect([...test.coop.hens.values()].some(({ isExtra }) => isExtra)).toBe(false);
      // Vanaf nu is het weer een gewone kip bij Start.
      test.run(20, () => expect(looseIn(test)).toEqual([choice]));
    }
  }, 30_000);

  it('wisselt alleen wie er verandert', () => {
    const test = new CoopTest('light').run(1.5);
    test.state = { ...test.state, ...at(['impostor', 'ffa', 'tag']) };
    test.run(14);
    test.state = { ...test.state, ...at(['ffa', 'tag', 'parkour']) };
    test.run(14, () => {
      for (const id of ['ffa', 'tag', 'tournament'] as const) expect(test.coop.hens.get(id)!.where).not.toBe('kooi');
    });
    expect(looseIn(test)).toEqual(['ffa', 'tag', 'parkour', 'tournament']);
    expect(gold(test).where).toBe('start');
  });

  it('houdt het bij heel snel wisselen vol', () => {
    const test = new CoopTest('light').run(1.5);
    const watch = new Watch();
    const turns = [at(LONGEST[0]!), { choice: 'race' as const, games: [] }, at(LONGEST[1]!), at(['race', 'ffa', 'light']), { choice: 'tag' as const, games: [] }];
    for (let i = 0; i < 40; i++) {
      test.state = { ...test.state, ...turns[(i * 3) % turns.length]! };
      test.run(0.1 + (i % 7) * 0.33, () => watch.look(test));
    }
    test.state = { ...test.state, ...at(LONGEST[1]!) };
    test.run(20, () => watch.look(test));
    expect(watch.stuck).toBeLessThan(5);
    expect(looseIn(test).toSorted()).toEqual([...LONGEST[1]!, 'tournament'].toSorted());
    test.state = { ...test.state, choice: 'ffa', games: [] };
    test.run(13);
    expect(looseIn(test)).toEqual(['ffa']);
  }, 30_000);

  it('staat meteen goed voor wie later binnenkomt, ook tijdens het aftellen en na een ronde', () => {
    const games = LONGEST[0]!;
    const late = new CoopTest('tournament', at(games));
    while (!late.coop.isComplete) late.step(0);
    late.run(0.05);
    expect(gapTo(gold(late).walker, layout.henSpot)).toBeLessThan(0.05);
    for (const id of games) expect(gapTo(late.coop.hens.get(id)!.walker, PLACES[id]), id).toBeLessThan(0.1);

    const counting = new CoopTest('tournament', { ...at(games), count: 4 });
    while (!counting.coop.isComplete) counting.step(0);
    counting.run(0.05);
    const spots = games.map((id) => counting.coop.hens.get(id)!.walker);
    expect(games.map((_, i) => spots.some((spot) => gapTo(spot, lineSpot(i)) < 0.1))).toEqual(games.map(() => true));

    late.state = { ...late.state, round: { game: 'tag' } as never };
    late.run(1);
    expect(looseIn(late)).toEqual([]);
    late.state = { ...late.state, round: null };
    late.run(0.05);
    expect(looseIn(late).toSorted()).toEqual([...games, 'tournament'].toSorted());
  });

  it('blijft rustig voor wie dat wil: iedereen op haar plek, zonder confetti', () => {
    const games = LONGEST[1]!;
    const test = new CoopTest('tournament', at(games));
    test.calm = true;
    while (!test.coop.isComplete) test.step(0);
    test.run(25, () => {
      for (const id of games) if (id !== 'petryk') expect(gapTo(test.coop.hens.get(id)!.walker, PLACES[id]), id).toBeLessThan(1.6);
    });
    expect(test.sounds.some(({ sound }) => sound === 'confetti')).toBe(false);
  });

  it('laat alleen de gouden kip aftellen', () => {
    const test = new CoopTest('tournament', at(LONGEST[0]!)).run(3);
    test.sounds.length = 0;
    for (const count of [5, 4, 3]) {
      test.state = { ...test.state, count };
      test.run(1);
    }
    expect(test.sounds.filter(({ sound }) => sound === 'tel')).toHaveLength(3);
  });
});
