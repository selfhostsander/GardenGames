import { afterEach, describe, expect, it, vi } from 'vitest';
import { garden } from '../src/maps/garden';
import { mapOf, roundMaps } from '../src/maps/rounds';
import { spotAt } from '../src/maps/track';
import { GuestRoom } from '../src/net/guestRoom';
import { HostRoom } from '../src/net/hostRoom';
import { parseHostMessage } from '../src/net/protocol';
import { isControlling, type Channel } from '../src/net/room';
import type { RoundInfo } from '../src/sim/modes';
import { NO_EMOTE } from '../src/sim/emotes';
import { NO_INPUT, STEP, type PigeonInput, type PigeonState } from '../src/sim/pigeon';
import { LAPS, LAST_CALL, MAX_THINGS, RACE_CARS, RACE_COUNT, RACE_TIME, RaceRound, moleAt, type RaceInfo } from '../src/sim/race';
import {
  ACCU_SPEED, ACCU_TIME, DRIVE_SHARE, HITS, LAKEN_SPEED, LAKEN_TIME, SAFE_TIME, TOP_SPEED, freshCar, hitCar, isSafe, maySet, stepCar, type CarState, type Driving,
} from '../src/sim/raceCar';
import { alongRoute, chooseRows, distanceOf, lapOf, mayDrop, passes, pickupsOf, routeFrom } from '../src/sim/raceCourse';
import { RaceDriver } from '../src/sim/raceDriver';
import { RACE_ITEMS, drawItem, placeGroup, type RaceItem } from '../src/sim/raceItems';
import type { Body } from '../src/sim/round';
import { gamePoints } from '../src/sim/tournament';
import { phoneChip, phoneRound } from '../src/ui/phoneRound';
import { raceTime } from '../src/ui/raceHud';
import { seeded } from './seeded';

const map = roundMaps.race;
const { track } = map;
const GAS: PigeonInput = { ...NO_INPUT, moveZ: -1 / DRIVE_SHARE };
const USE: PigeonInput = { ...GAS, peck: true };
const steps = (time: number) => Math.round(time / STEP);
afterEach(() => vi.restoreAllMocks());

const still = (x: number, z: number, yaw: number): PigeonState => ({ x, z, y: 0, yaw, head: 0, vx: 0, vz: 0, vy: 0, peckLeft: 0, pecks: 0, slowLeft: 0, carries: false, life: 0, stamina: null, ...NO_EMOTE });
const car = (at: number, aside = 0, fields: Partial<CarState> = {}): Driving => {
  const { x, z, yaw } = spotAt(track.line, at, aside);
  return { ...still(x, z, yaw), y: map.terrain(x, z), car: { ...freshCar(), ...fields } };
};
const speedOf = ({ vx, vz }: Driving) => Math.hypot(vx, vz);
function drive(state: Driving, input: PigeonInput, time: number): Driving {
  for (let i = 0; i < steps(time); i++) state = stepCar(state, input, map);
  return state;
}

const start = (count = 1, seed = 3) => new RaceRound(map, Array.from({ length: count }, (_, id) => ({ id, animal: 'frog' as const })), seeded(seed));
function tick(round: RaceRound, time: number, act: (player: number) => PigeonInput = () => NO_INPUT, players = 1): void {
  for (let i = 0; i < steps(time); i++) {
    for (let id = 0; id < players; id++) round.control(id, act(id));
    round.tick();
  }
}
const playing = (count = 1, seed = 3): RaceRound => {
  const round = start(count, seed);
  tick(round, RACE_COUNT + 0.1, undefined, count);
  expect(round.phase).toBe('playing');
  return round;
};
const stateOf = (body: Body) => body.state as Driving;
/** Zet een auto ergens op de baan, met zijn neus vooruit. */
const put = (body: Body, at: number, aside = 0, fields: Partial<CarState> = {}) => (body.state = { ...stateOf(body), ...car(at, aside, { ...stateOf(body).car, ...fields }) });
/** Alle andere auto's gaan ver weg staan, zodat er niets tussen komt. */
const alone = (round: RaceRound) => {
  const own = round.bodyOf(0)!;
  const others = round.bodies.filter((body) => body !== own);
  const park = () => others.forEach((body, i) => put(body, 112 + i * 1.3, 0));
  park();
  return { own, park };
};
const racerOf = (round: RaceRound, player = 0) => round.info(player).racers.find((racer) => racer.player === player)!;

describe('rijden', () => {
  it('staat in 0,8 seconde op topsnelheid, en gaat niet harder', () => {
    let state = car(3);
    for (let i = 0; i < steps(0.8); i++) state = stepCar(state, GAS, map);
    expect(speedOf(state)).toBeCloseTo(TOP_SPEED, 0);
    expect(speedOf(drive(state, GAS, 0.6))).toBeLessThanOrEqual(TOP_SPEED + 0.01);
  });

  it('is op gras 60 procent zo snel, en in het zand ook langzamer', () => {
    const { x, z } = { x: 0, z: 9 };
    const grass: Driving = { ...car(0), x, z, yaw: Math.PI / 2 };
    const fast = Math.max(...Array.from({ length: 20 }, (_, i) => speedOf(drive(grass, GAS, 0.6 + i * STEP))));
    expect(fast).toBeLessThanOrEqual(TOP_SPEED * 0.6 + 0.05);
    const sandAt = Array.from({ length: Math.floor(track.length) }, (_, at) => at).find((at) => {
      const spot = spotAt(track.line, at + 1);
      return track.grounds.some(({ ground, minX, maxX, minZ, maxZ }) => ground === 'zand' && spot.x > minX && spot.x < maxX && spot.z > minZ && spot.z < maxZ);
    })!;
    expect(speedOf(drive(car(sandAt + 1), GAS, 0.5))).toBeLessThan(TOP_SPEED * 0.85);
  });

  it('stuurt naar links en rechts, en andersom bij achteruit', () => {
    const left = drive(car(3), { ...GAS, moveX: -1 / DRIVE_SHARE }, 0.5);
    const right = drive(car(3), { ...GAS, moveX: 1 / DRIVE_SHARE }, 0.5);
    const { yaw } = car(3);
    expect(left.yaw).toBeGreaterThan(yaw + 0.2);
    expect(right.yaw).toBeLessThan(yaw - 0.2);
    expect(drive(car(3), { ...NO_INPUT, moveZ: 1 / DRIVE_SHARE, moveX: 1 / DRIVE_SHARE }, 1).yaw).toBeGreaterThan(yaw + 0.1);
  });

  it('komt nergens doorheen, ook niet op topsnelheid', () => {
    const random = seeded(8);
    let state = car(3);
    for (let i = 0; i < 6000; i++) {
      if (i % 150 === 0) state = { ...car(random() * track.length), yaw: random() * 6, car: { ...freshCar(), accu: 5 } };
      state = stepCar(state, { ...GAS, moveX: (random() - 0.5) / DRIVE_SHARE }, map);
      for (const c of map.colliders) {
        if (c.kind !== 'circle' || (c.base ?? 0) >= 0.1 || c.height <= 0.3) continue;
        const away = Math.hypot(state.x - c.x, state.z - c.z);
        // Honderdduizenden keren `expect` duurt langer dan het rijden zelf, dus alleen als het misgaat.
        if (!(away > c.r)) expect(away).toBeGreaterThan(c.r);
      }
      expect(state.x).toBeGreaterThan(map.bounds.minX);
      expect(state.z).toBeGreaterThan(map.bounds.minZ);
    }
  });

  it('telt twee versnellers niet op', () => {
    const both = drive(car(3, 0, { accu: 2, laken: 4 }), GAS, 0.9);
    expect(speedOf(both)).toBeCloseTo(ACCU_SPEED, 0);
    expect(speedOf(both)).toBeLessThanOrEqual(ACCU_SPEED + 0.01);
    expect(speedOf(drive(car(3, 0, { laken: 4 }), GAS, 0.9))).toBeLessThanOrEqual(LAKEN_SPEED + 0.01);
  });
});

describe('items', () => {
  it('hebben kansen die samen honderd zijn, en dat klopt met wat je krijgt', () => {
    for (const group of [0, 1, 2] as const) {
      expect(RACE_ITEMS.reduce((sum, { chance }) => sum + chance[group], 0)).toBe(100);
      const random = seeded(group + 1);
      const count: Record<string, number> = {};
      for (let i = 0; i < 20_000; i++) {
        const item = drawItem(group, random);
        count[item] = (count[item] ?? 0) + 1;
      }
      for (const { kind, chance } of RACE_ITEMS) expect((count[kind] ?? 0) / 200).toBeCloseTo(chance[group], -0.5);
    }
  });

  it('kijken naar je plaats, en naar hoe ver je achter ligt', () => {
    expect([1, 2, 3, 5, 6, 8].map((place) => placeGroup(place, 8, 30))).toEqual([0, 0, 1, 1, 2, 2]);
    expect([1, 2, 3, 4].map((place) => placeGroup(place, 4, 30))).toEqual([0, 1, 1, 2]);
    expect(placeGroup(8, 8, 9.9)).toBe(1);
  });

  it('gebruik je met de knop, en daarna is je vakje leeg', () => {
    expect(stepCar(car(20, 0, { item: 'accu' }), USE, map).car).toMatchObject({ item: null, accu: expect.closeTo(ACCU_TIME, 1) });
    expect(stepCar(car(20, 0, { item: 'laken' }), USE, map).car).toMatchObject({ item: null, laken: expect.closeTo(LAKEN_TIME, 1) });
    expect(stepCar(car(20, 0, { item: 'pot' }), GAS, map).car.item).toBe('pot');
  });

  it('leg je niet vlak bij de start of een nestkastje', () => {
    const [box] = pickupsOf(track);
    for (const kind of ['slak', 'kabouter'] as const) {
      expect(stepCar(car(box!.at, 0, { item: kind }), USE, map).car.item).toBe(kind);
      expect(stepCar(car(2, 0, { item: kind }), USE, map).car.item).toBe(kind);
      expect(stepCar(car(35, 0, { item: kind }), USE, map).car.item).toBeNull();
    }
    expect(maySet(car(2), 'mol', map)).toBe(true);
    expect(mayDrop(track, box!.x, box!.z)).toBe(false);
  });

  it('komen uit drie rijen kastjes die goed verdeeld zijn', () => {
    expect(chooseRows([10, 20, 50, 60, 90], 120)).toHaveLength(3);
    const all = pickupsOf(track);
    expect(all.filter(({ isAccu }) => !isAccu)).toHaveLength(9);
    expect(new Set(all.filter(({ isAccu }) => !isAccu).map(({ at }) => at)).size).toBe(3);
  });

  it('krijg je uit een kastje, dat na twee seconden terug is. Heb je al iets, dan blijft het dicht', () => {
    const round = playing();
    const { own, park } = alone(round);
    const at = pickupsOf(track)[1]!.at;
    put(own, at - 0.6, 0);
    for (let i = 0; i < 20; i++) {
      park();
      tick(round, STEP, () => GAS);
    }
    expect(stateOf(own).car.item).not.toBeNull();
    expect(round.info(0).taken).toEqual([1]);
    put(own, 35);
    for (let i = 0; i < steps(2); i++) {
      park();
      tick(round, STEP);
    }
    expect(round.info(0).taken).toEqual([]);
    put(own, at, 0, { item: 'pot' });
    park();
    tick(round, STEP);
    expect(round.info(0).taken).toEqual([]);
    expect(stateOf(own).car.item).toBe('pot');
  });

  it('een losse accu werkt meteen, en je houdt je item', () => {
    const round = playing();
    const { own } = alone(round);
    const index = pickupsOf(track).findIndex(({ isAccu }) => isAccu);
    const { x, z, at } = pickupsOf(track)[index]!;
    put(own, at, 0, { item: 'slak' });
    own.state = { ...own.state, x, z };
    tick(round, STEP);
    expect(stateOf(own).car).toMatchObject({ item: 'slak', accu: expect.closeTo(1, 1) });
    expect(round.info(0).taken).toEqual([index]);
  });
});

describe('treffers', () => {
  it('maken je langzamer, stoppen je versneller, en beschermen je daarna even', () => {
    let state = drive(car(3, 0, { laken: 4 }), GAS, 1);
    state = { ...state, car: hitCar(state.car, 'slak') };
    expect(state.car).toMatchObject({ laken: 0, accu: 0, hit: 'slak' });
    state = drive(state, GAS, HITS.slak.time - 0.1);
    expect(speedOf(state)).toBeLessThan(TOP_SPEED * 0.75);
    expect(hitCar(state.car, 'mol')).toBe(state.car);
    state = drive(state, NO_INPUT, 0.2);
    expect(state.car.hit).toBeNull();
    // De bescherming begint pas als het effect voorbij is.
    expect(state.car.safe).toBeGreaterThan(SAFE_TIME - 0.2);
    state = drive(state, NO_INPUT, SAFE_TIME);
    expect(isSafe(state.car)).toBe(false);
  });

  it('vangt een bloempot één keer op', () => {
    const after = hitCar({ ...freshCar(), pot: 5, laken: 2 }, 'kabouter');
    expect(after).toMatchObject({ pot: 0, hit: null, laken: 2, safe: SAFE_TIME });
  });

  it('laten je je item houden', () => expect(hitCar({ ...freshCar(), item: 'mol' }, 'mol').item).toBe('mol'));

  it.each(['slak', 'kabouter'] as const)('%s raakt wie erachter rijdt, en de eigenaar eerst niet', (kind) => {
    const round = playing();
    const { own } = alone(round);
    put(own, 40, 0, { item: kind });
    tick(round, STEP, () => USE);
    expect(round.info(0).things).toMatchObject([{ kind, owner: own.id }]);
    const { x, z, yaw } = round.info(0).things[0]!;
    own.state = { ...own.state, x, z, yaw };
    tick(round, STEP);
    expect(stateOf(own).car.hit).toBeNull();
    const other = round.bodies.find((body) => body !== own)!;
    other.state = { ...stateOf(other), x, z, yaw, car: freshCar() } as Driving;
    put(own, 60);
    tick(round, STEP);
    expect(stateOf(other).car.hit).toBe(kind);
    // Een kabouter valt om, en een spoor blijft liggen.
    expect(round.info(0).things).toHaveLength(kind === 'slak' ? 1 : 0);
  });

  it('een mol gaat harder dan een auto vooruit over de baan en raakt er één', () => {
    const round = playing();
    const { own, park } = alone(round);
    const other = round.bodies.find((body) => body !== own)!;
    put(own, 36, 0, { item: 'mol' });
    park();
    put(other, 42, 0);
    tick(round, STEP, () => USE);
    expect(round.info(0).things).toMatchObject([{ kind: 'mol' }]);
    let isHit = false;
    for (let i = 0; i < steps(1.5) && !isHit; i++) {
      put(other, 42, 0);
      tick(round, STEP);
      isHit = stateOf(other).car.hit === 'mol';
    }
    expect(isHit).toBe(true);
    expect(round.info(0).things).toEqual([]);
    const mole = { short: false, from: 10, aside: 0 };
    expect(routeFrom(track, moleAt(map, mole, 3).x, moleAt(map, mole, 3).z).from - routeFrom(track, moleAt(map, mole, 1).x, moleAt(map, mole, 1).z).from).toBeCloseTo(28, 0);
  });

  it('er liggen nooit meer dan zestien dingen op de baan', () => {
    const round = playing();
    const { own, park } = alone(round);
    for (let i = 0; i < 20; i++) {
      put(own, 28 + i * 0.4, 0, { item: 'slak', hit: null, hitLeft: 0, safe: 3 });
      park();
      tick(round, STEP, () => USE);
    }
    expect(round.info(0).things).toHaveLength(MAX_THINGS);
  });
});

describe('rondes', () => {
  /** Rijdt in rechte stukjes langs deze plekken, zonder botsingen. */
  function visit(round: RaceRound, spots: { x: number; z: number }[]): void {
    const own = round.bodyOf(0)!;
    for (const { x, z } of spots) {
      own.state = { ...own.state, x, z, vx: 0, vz: 0 };
      round.tick();
    }
  }
  const around = (from: number, to: number) => Array.from({ length: Math.round((to - from) * 2) }, (_, i) => spotAt(track.line, (from + i / 2 + track.length * 2) % track.length));

  it('tellen als je langs alle controlepunten komt', () => {
    const round = playing();
    visit(round, around(-2, 3));
    expect(racerOf(round).lap).toBe(1);
    visit(round, around(3, track.length - 1));
    expect(racerOf(round).lap).toBe(1);
    visit(round, around(track.length - 1, track.length + 2));
    expect(racerOf(round).lap).toBe(2);
  });

  it('tellen niet als je heen en weer over de finish rijdt, of achteruit rondgaat', () => {
    const round = playing();
    for (let i = 0; i < 5; i++) visit(round, [...around(-2, 3), ...around(-2, 3).reverse()]);
    expect(racerOf(round).lap).toBe(1);
    visit(round, around(3, track.length + 3).reverse());
    expect(racerOf(round).lap).toBe(1);
  });

  it('tellen niet als je over het gras een stuk overslaat, en dan sta je na een paar tellen weer goed', () => {
    const round = playing();
    visit(round, around(-2, 20));
    const own = round.bodyOf(0)!;
    const { life } = own.state;
    // Dwars door de tuin naar het laatste stuk.
    visit(round, around(136, track.length - 1));
    const { left } = racerOf(round);
    expect(left).toBeGreaterThan(track.length * (LAPS - 1) + 60);
    expect(racerOf(round).lap).toBe(1);
    for (let i = 0; i < steps(3.2) && own.state.life === life; i++) visit(round, [spotAt(track.line, 136)]);
    expect(own.state.life).toBe(life + 1);
    expect(routeFrom(track, own.state.x, own.state.z).from).toBeLessThan(30);
  });

  it('ook over de finish rijden na een afgesneden stuk geeft geen ronde', () => {
    const round = playing();
    visit(round, around(-2, 20));
    visit(round, around(136, track.length + 2));
    expect(racerOf(round).lap).toBe(1);
  });

  it('de korte weg tussen de bomen mag wel', () => {
    const round = playing();
    const { shortcut } = track;
    visit(round, around(-2, shortcut!.from));
    visit(round, shortcut!.line.map(({ x, z }) => ({ x, z })));
    visit(round, around(shortcut!.to, track.length + 2));
    expect(racerOf(round).lap).toBe(2);
  });

  it('een doorgang telt alleen in de rijrichting en niet te ver opzij', () => {
    const gate = track.checkpoints[2]!;
    const at = (metres: number, aside: number) => alongRoute(track, { short: false, from: gate.at }, metres, aside);
    expect(passes(gate, at(-0.2, 0), at(0.2, 0))).toBe(true);
    expect(passes(gate, at(0.2, 0), at(-0.2, 0))).toBe(false);
    expect(passes(gate, at(-0.2, gate.width / 2 + 2), at(0.2, gate.width / 2 + 2))).toBe(false);
    expect(lapOf({ passed: 0 }, track)).toBe(0);
    expect(distanceOf({ passed: 0 }, track, track.length - 4).metres).toBeCloseTo(-4);
  });
});

describe('terug naar de baan', () => {
  it('gaat vanzelf als je vaststaat, en eerder met de knop', () => {
    const round = playing();
    const { own, park } = alone(round);
    for (let i = 0; i < steps(3); i++) {
      park();
      tick(round, STEP, () => GAS);
    }
    const spot = map.colliders.find((c) => c.kind === 'box' && c.halfW > 2 && c.height > 1)!;
    const { life } = own.state;
    let shown = false;
    for (let i = 0; i < steps(5) && own.state.life === life; i++) {
      own.state = { ...own.state, x: spot.x, z: spot.z, vx: 0, vz: 0 };
      park();
      tick(round, STEP, () => GAS);
      shown ||= round.info(0).back !== null;
    }
    expect(own.state.life).toBe(life + 1);
    expect(shown).toBe(true);
    own.state = { ...own.state, x: 0, z: 9, vx: 0, vz: 0 };
    park();
    tick(round, 1.6);
    own.state = { ...own.state, x: 0, z: 9, vx: 0, vz: 0 };
    tick(round, STEP, () => ({ ...NO_INPUT, jump: true }));
    expect(own.state.life).toBe(life + 2);
  });

  it('doet de knop niets als je gewoon op de baan rijdt', () => {
    const round = playing();
    const { own } = alone(round);
    put(own, 30);
    own.state = drive(stateOf(own), GAS, 0.6);
    tick(round, STEP, () => ({ ...GAS, jump: true }));
    expect(own.state.life).toBe(0);
  });
});

describe('het begin en het einde', () => {
  it('zet acht auto\'s in de vakken, met iedereen als zijn eigen dier', () => {
    const round = start(3);
    expect(round.bodies).toHaveLength(RACE_CARS);
    for (const id of [0, 1, 2]) expect(round.bodyOf(id)!.kind).toBe('frog');
    const { racers } = round.info(0);
    expect(new Set(racers.map(({ color }) => color)).size).toBe(8);
    expect(new Set(racers.filter(({ player }) => player !== null).map(({ car: kind }) => kind)).size).toBe(3);
    const { x } = round.bodyOf(0)!.state;
    tick(round, 5, () => GAS);
    expect(round.bodyOf(0)!.state.x).toBe(x);
  });

  it('laat je voor de start een andere auto kiezen, en daarna niet meer', () => {
    const round = start();
    const before = racerOf(round).car;
    round.control(0, { ...NO_INPUT, peck: true });
    expect(racerOf(round).car).not.toBe(before);
    for (let i = 0; i < 5; i++) round.control(0, { ...NO_INPUT, peck: true });
    expect(racerOf(round).car).toBe(before);
    tick(round, RACE_COUNT + 1);
    round.control(0, { ...NO_INPUT, peck: true });
    expect(racerOf(round).car).toBe(before);
  });

  it('stopt dertig seconden na de eerste, en rangschikt de rest op afstand', () => {
    const round = playing(1, 5);
    let first: number | null = null;
    let time = 0;
    while (round.phase === 'playing' && time < RACE_TIME + 5) {
      tick(round, STEP);
      time += STEP;
      if (first === null && round.info(0).timeLeft !== null) first = time;
    }
    const { racers, winner, timeLeft } = round.info(0);
    expect(timeLeft).toBe(0);
    expect(time - first!).toBeCloseTo(LAST_CALL, 0);
    expect(winner).toBe(racers[0]!.body);
    // Wie stilstond, is laatste en heeft geen tijd.
    expect(racers.at(-1)).toMatchObject({ player: 0, time: null });
    const times = racers.filter((racer) => racer.time !== null).map((racer) => racer.time!);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    const rest = racers.filter((racer) => racer.time === null).map(({ left }) => left);
    expect(rest).toEqual([...rest].sort((a, b) => a - b));
  }, 20_000);

  it('gaat door als er iemand vertrekt', () => {
    const round = playing(2);
    round.leave(1);
    expect(round.bodies).toHaveLength(RACE_CARS - 1);
    tick(round, 1, () => GAS);
    expect(round.phase).toBe('playing');
  });

  it('geeft in een toernooi punten naar plaats', () => {
    const racers = [2, null, 0, 1].map((player, i) => ({ body: 10 + i, player, car: 'buggy', color: i, lap: 5, time: null, left: i }));
    const points = gamePoints({ mode: 'race', racers } as unknown as RoundInfo, [0, 1, 2]);
    expect(points.get(2)!).toBeGreaterThan(points.get(0)!);
    expect(points.get(0)!).toBeGreaterThan(points.get(1)!);
  });
});

/** Een hele race zonder spelers. De ene speler die nodig is, wordt ook door een AI-rijder bestuurd. */
function wholeRace(seed: number) {
  const round = start(1, seed);
  const driver = new RaceDriver(seeded(seed + 100));
  const still = new Map<number, number>();
  const used = new Set<RaceItem>();
  let longest = 0;
  let backs = 0;
  for (let i = 0; i < steps(RACE_TIME + 30) && round.phase !== 'over'; i++) {
    const own = stateOf(round.bodyOf(0)!);
    const before = round.bodies.map(stateOf);
    round.control(0, round.phase === 'playing' ? driver.think(own, map, { traps: [], ahead: 5, behind: 5, lap: 1 }) : NO_INPUT);
    round.tick();
    round.bodies.forEach((body, at) => {
      const state = stateOf(body);
      if (state.life !== before[at]!.life) backs++;
      if (before[at]!.car.item && !state.car.item) used.add(before[at]!.car.item!);
      const time = round.phase === 'playing' && speedOf(state) < 0.4 ? (still.get(body.id) ?? 0) + STEP : 0;
      still.set(body.id, time);
      longest = Math.max(longest, time);
    });
  }
  return { info: round.info(0), longest, backs, used };
}

describe('acht AI-rijders', () => {
  it.each([1, 2, 3, 4, 5, 6])('rijden een hele race uit zonder vast te komen zitten (%s)', (seed) => {
    const { info, longest, backs, used } = wholeRace(seed);
    expect(info.phase).toBe('over');
    const home = info.racers.filter(({ time }) => time !== null);
    // Is de speler als eerste binnen, dan hoeft hij niet op de rest te wachten.
    expect(info.racers.every(({ time, left }) => time !== null || left < track.length)).toBe(true);
    expect(home[0]!.time! / 10).toBeGreaterThan(80);
    expect(home[0]!.time! / 10).toBeLessThan(150);
    expect(longest).toBeLessThan(4);
    expect(backs).toBeLessThan(6);
    expect(used.size).toBeGreaterThanOrEqual(5);
  }, 20_000);
});

describe('berichten', () => {
  const info = () => {
    const round = playing(2);
    const own = round.bodyOf(0)!;
    put(own, 40, 0, { item: 'kabouter' });
    round.control(0, USE);
    return round.info(0);
  };
  const receive = (round: unknown) => parseHostMessage(structuredClone({ type: 'round', round }));

  it('komen heel aan', () => {
    const sent = info();
    expect(sent.things).toHaveLength(1);
    expect(receive(sent)).toEqual({ type: 'round', round: sent });
  });

  it.each<[string, (round: RaceInfo) => object]>([
    ['een onbekende auto', (round) => ({ racers: round.racers.map((racer) => ({ ...racer, car: 'raket' })) })],
    ['een onbekende kleur', (round) => ({ racers: round.racers.map((racer) => ({ ...racer, color: 8 })) })],
    ['ronde zes', (round) => ({ racers: round.racers.map((racer) => ({ ...racer, lap: LAPS + 1 })) })],
    ['een onbekend ding', (round) => ({ things: round.things.map((thing) => ({ ...thing, kind: 'bom' })) })],
    ['een plek die geen getal is', (round) => ({ things: round.things.map((thing) => ({ ...thing, x: NaN })) })],
    ['te veel dingen', (round) => ({ things: Array.from({ length: MAX_THINGS + 1 }, () => round.things[0]) })],
    ['een kastje dat niet bestaat', () => ({ taken: [99] })],
    ['een te lange tijd', () => ({ timeLeft: LAST_CALL + 1 })],
    ['een fase die hier niet hoort', () => ({ phase: 'shed' })],
    ['een kapotte winnaar', () => ({ winner: 'ik' })],
  ])('weigeren %s', (_, change) => {
    const sent = info();
    expect(receive({ ...sent, ...change(sent) })).toBeNull();
  });

  it('gebruiken de racetuin', () => expect(mapOf(info())).toBe(map));

  it('kloppen op een telefoon', () => {
    const sent = info();
    const place = sent.racers.findIndex(({ player }) => player === 0) + 1;
    expect(phoneChip({ players: [] } as never, sent, 0).text).toBe(`${place}e`);
    expect(phoneRound(sent, 0, () => '')!.sign!.text).toBe('Ronde 1/5');
    expect(raceTime(1123)).toBe('1:52,3');
  });
});

/** Een lijn die elke kant op `delay` seconden kost. */
class SlowLine {
  now = 0;
  private readonly mail: { at: number; to: Channel; message: unknown }[] = [];
  constructor(private readonly delay: number) {}
  ends(): [Channel, Channel] {
    const make = (): Channel => ({ send: () => {}, close: () => {}, onMessage: null, onClose: null });
    const [a, b] = [make(), make()];
    a.send = (message) => void this.mail.push({ at: this.now + this.delay, to: b, message: structuredClone(message) });
    b.send = (message) => void this.mail.push({ at: this.now + this.delay, to: a, message: structuredClone(message) });
    return [a, b];
  }
  deliver(): void {
    while (this.mail[0] && this.mail[0].at <= this.now) {
      const { to, message } = this.mail.shift()!;
      to.onMessage?.(message);
    }
  }
}

describe('host en gast samen', () => {
  it.each([0, 0.1])('rijden met %s seconden vertraging een hele race, en de gast voelt zijn eigen stuur meteen', async (delay) => {
    vi.spyOn(Math, 'random').mockImplementation(seeded(12));
    const wire = new SlowLine(delay);
    const host = new HostRoom(garden, 'Host', 'frog');
    host.setMode('race');
    const [hostSide, guestSide] = wire.ends();
    host.accept(hostSide);
    let guest: GuestRoom | null = null;
    void GuestRoom.join(guestSide, garden, 'Gast', 'rooster').then((room) => (guest = room));
    const drivers = [new RaceDriver(seeded(5)), new RaceDriver(seeded(6))];
    const think = (room: HostRoom | GuestRoom, driver: RaceDriver): PigeonInput => {
      const pose = room.round && room.poses(wire.now, 1).find(({ id }) => id === room.bodyId);
      if (!pose?.car || !isControlling(room.round, room.selfId)) return NO_INPUT;
      const state = { ...still(pose.x, pose.z, pose.yaw), vx: -Math.sin(pose.yaw) * pose.speed, vz: -Math.cos(pose.yaw) * pose.speed, car: pose.car };
      return driver.think(state, map, { traps: [], ahead: 5, behind: 5, lap: 1 });
    };
    let jumps = 0;
    let last: { x: number; z: number; life: number } | null = null;
    let moved: number | null = null;
    const step = () => {
      wire.now += STEP;
      wire.deliver();
      guest?.step(think(guest, drivers[1]!), wire.now);
      host.step(think(host, drivers[0]!), wire.now);
      if (!guest || guest.round?.phase !== 'playing') return;
      const pose = guest.poses(wire.now, 1).find(({ id }) => id === guest!.bodyId);
      if (!pose || !isControlling(guest.round, guest.selfId)) return;
      moved ??= pose.speed > 0.5 ? wire.now : null;
      // Harder dan 0,6 meter per stap kan niet: dan verspringt je auto.
      if (last && last.life === pose.life && Math.hypot(pose.x - last.x, pose.z - last.z) > 0.6) jumps++;
      last = pose;
    };
    for (let i = 0; i < 100 && !guest; i++) {
      step();
      await Promise.resolve();
    }
    host.setReady(true);
    guest!.setReady(true);
    for (let i = 0; i < steps(RACE_TIME) && host.round?.phase !== 'over'; i++) step();
    for (let i = 0; i < 20; i++) step();
    expect(host.round).toMatchObject({ mode: 'race', phase: 'over' });
    expect((guest!.round as RaceInfo).racers).toEqual((host.round as RaceInfo).racers);
    expect((host.round as RaceInfo).racers.filter(({ player, time }) => player !== null && time !== null)).toHaveLength(2);
    expect(moved).not.toBeNull();
    expect(jumps).toBeLessThan(25);
  }, 30_000);
});

