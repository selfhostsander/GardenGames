import { afterEach, describe, expect, it, vi } from 'vitest';
import { layout } from '../src/maps/garden';
import { mapOf, roundMaps } from '../src/maps/rounds';
import type { GameMap, RoundMap } from '../src/maps/types';
import { gapTo } from '../src/render/hens/mover';
import { FreeForAllRound } from '../src/sim/freeForAll';
import { HideRound } from '../src/sim/hide';
import { ImpostorRound } from '../src/sim/impostor';
import { LightRound } from '../src/sim/light';
import { CHOICES, type GameMode, type RoundGame } from '../src/sim/modes';
import { ParkourRound } from '../src/sim/parkour';
import { PetrykRound } from '../src/sim/petryk';
import { STEP } from '../src/sim/pigeon';
import { RaceRound } from '../src/sim/race';
import { isOver } from '../src/sim/shape';
import { TagRound } from '../src/sim/tag';
import { CoopTest } from './henWorld';
import { seededRandom } from '../src/render/textures';

afterEach(() => vi.unstubAllGlobals());

const players = [{ id: 1, animal: 'pigeon' as const }, { id: 2, animal: 'chicken-white' as const }, { id: 3, animal: 'hedgehog' as const }];
const rounds: Record<Exclude<GameMode, 'hide'>, (random: () => number) => RoundGame> = {
  impostor: (random) => new ImpostorRound(roundMaps.impostor, [1, 2, 3], random),
  petryk: (random) => new PetrykRound(roundMaps.petryk, players, random),
  ffa: (random) => new FreeForAllRound(roundMaps.ffa, players, random),
  tag: (random) => new TagRound(roundMaps.tag, players, random),
  light: (random) => new LightRound(roundMaps.light, players, random),
  race: (random) => new RaceRound(roundMaps.race, players, random),
  parkour: (random) => new ParkourRound(roundMaps.parkour, players, random),
};
const modes = Object.keys(rounds) as (keyof typeof rounds)[];
const early = ['shed', 'counting', 'leaving'];

/** Een ronde en de kippen erbij, vanaf `skip` seconden na het begin. */
class RoundTest extends CoopTest {
  readonly game: RoundGame;
  /** Zoveel seconden loopt de ronde achter op het beeld. */
  private left = 0;

  constructor(readonly mode: keyof typeof rounds, choice: GameMode | 'tournament' = mode, skip = 0) {
    super(choice);
    this.game = rounds[mode](seededRandom(5));
    for (let i = 0; i < skip / STEP; i++) this.game.tick();
  }

  override step(dt = 1 / 60): void {
    for (this.left += dt; this.left > 1e-9; this.left -= STEP) this.game.tick();
    const round = this.game.info(1);
    this.state = { ...this.state, round };
    this.map = mapOf(round);
    super.step(dt);
  }

  get isSeen(): boolean {
    return this.coop.root.visible && this.chosen?.rig.stand.visible === true;
  }

  /** Waar ze doorheen gaat in de tuin zoals die nu is, of undefined. */
  get hit(): string | undefined {
    const { walker: { x, z }, rig } = this.chosen;
    const height = rig.floor + rig.air;
    const map: GameMap = this.state.round!.phase === 'leaving' ? (this.map as RoundMap).start.open : this.map;
    const thing = map.colliders.find((c) => height < c.height - 0.02 && (c.base ?? 0) < height + 0.35 && isOver(c, x, z, 0.06));
    return thing && `${this.time.toFixed(2)} s op ${x.toFixed(2)}, ${z.toFixed(2)}, ${height.toFixed(2)} hoog, in ${JSON.stringify(thing)}`;
  }
}

describe.each(modes)('het begin van %s', (mode) => {
  it('laat haar voor de rest uit rennen, zonder ergens doorheen te gaan, en ze is weg voor het spelen begint', () => {
    const test = new RoundTest(mode);
    let seen = 0;
    let gone = Infinity;
    test.run(20, () => {
      const { phase } = test.state.round!;
      if (!test.isSeen) {
        if (seen > 0) gone = Math.min(gone, test.time);
        return;
      }
      seen++;
      expect(early, `${test.time}`).toContain(phase);
      expect(gone, 'ze komt niet terug').toBe(Infinity);
      expect(test.hit).toBeUndefined();
      // Zolang iedereen stilstaat, loopt ze ertussendoor en niet eroverheen.
      if (phase !== 'leaving') for (const { state } of test.game.bodies) expect(gapTo(state, test.chosen.walker), `${test.time}`).toBeGreaterThan(0.27);
    });
    expect(seen / 60).toBeGreaterThan(2);
    expect(gone).toBeLessThan(20);
    expect(test.chosen.isAway).toBe(true);
  });

  it('laat wie later binnenkomt geen kip zien', () => {
    for (const skip of [6, 17]) {
      const test = new RoundTest(mode, mode, skip);
      test.run(6, () => expect(test.isSeen, `${skip} + ${test.time.toFixed(2)}`).toBe(false));
    }
  });
});

it('kan iedere kip vooruit rennen, ook die van een ander spel of Toernooi', () => {
  for (const choice of CHOICES) {
    for (const mode of ['impostor', 'parkour'] as const) {
      const test = new RoundTest(mode, choice);
      let seen = 0;
      test.run(16, () => {
        if (!test.isSeen) return;
        seen++;
        expect(test.hit, `${choice} bij ${mode}`).toBeUndefined();
      });
      expect(seen / 60, `${choice} bij ${mode}`).toBeGreaterThan(3);
      expect(test.isSeen).toBe(false);
    }
  }
});

it('laat bij Verstoppertje iedereen in zijn kooi, en daarna weer één los', () => {
  const test = new CoopTest('hide').run(2);
  expect(test.chosen.where).toBe('start');
  const round = new HideRound(roundMaps.hide, players, null, seededRandom(5)).info(1);
  test.coop.arrive();
  test.map = roundMaps.hide;
  test.state = { ...test.state, round };
  test.run(5, () => {
    expect([...test.coop.hens.values()].every(({ where }) => where === 'kooi')).toBe(true);
    expect(Object.values(test.doors).some(({ wants }) => wants)).toBe(false);
  });
  expect(test.coop.visible).toHaveLength(9);
  test.state = { ...test.state, round: null };
  test.step();
  expect(test.chosen.where).toBe('start');
});

it('gaat in een schuur als eerste de deur door', () => {
  for (const mode of ['impostor', 'petryk', 'ffa', 'tag'] as const) {
    const test = new RoundTest(mode);
    const { exit } = (roundMaps[mode] as RoundMap).start;
    const [inside, outside] = [exit[0]!, exit[1]!];
    // Hoever iemand voorbij de drempel is, in de richting waarin je naar buiten loopt.
    const past = ({ x, z }: { x: number; z: number }) => (x - outside.x) * (outside.x - inside.x) + (z - outside.z) * (outside.z - inside.z) > 0;
    let first: string | null = null;
    test.run(14, () => {
      if (first) return;
      if (test.isSeen && past(test.chosen.walker)) first = 'kip';
      else if (test.game.bodies.some(({ state }) => past(state))) first = 'dier';
    });
    expect(first, mode).toBe('kip');
  }
});

describe('de laatste tellen in de lobby', () => {
  const count = (test: CoopTest, from = 5) => {
    for (let left = from; left > 0; left--) {
      test.state = { ...test.state, count: left };
      test.run(1);
    }
  };

  it('laat haar in de laatste seconde vertrekken, en eerder niet', () => {
    for (const choice of ['impostor', 'ffa', 'tournament'] as const) {
      const test = new CoopTest(choice).run(2);
      test.state = { ...test.state, count: 2 };
      test.run(1);
      expect(test.chosen.where).toBe('start');
      const from = { ...test.chosen.walker };
      test.state = { ...test.state, count: 1 };
      test.run(1);
      expect(test.chosen.where).toBe('weg');
      expect(gapTo(from, test.chosen.walker), choice).toBeGreaterThan(0.6);
    }
  });

  it('laat haar terugkomen als het aftellen stopt', () => {
    const test = new CoopTest('tag').run(2);
    count(test);
    test.state = { ...test.state, count: null };
    test.run(12);
    expect(test.chosen.where).toBe('start');
    expect(gapTo(test.chosen.walker, layout.henSpot)).toBeLessThan(2.6);
  });

  it('zet haar na de ronde gewoon weer bij Start', () => {
    const test = new RoundTest('impostor');
    test.run(20);
    Object.assign(test, { step: CoopTest.prototype.step });
    test.state = { ...test.state, round: null };
    test.map = roundMaps.hide;
    test.run(0.05);
    expect(test.chosen.where).toBe('start');
    expect(gapTo(test.chosen.walker, layout.henSpot)).toBeLessThan(0.3);
    expect(test.coop.visible).toHaveLength(9);
  });
});
