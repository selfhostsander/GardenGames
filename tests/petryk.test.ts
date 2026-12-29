import { describe, expect, it } from 'vitest';
import { orchard, orchardLayout, petrykOrchard } from '../src/maps/orchard';
import { petrykFalcon } from '../src/maps/falcon';
import { petrykYard } from '../src/maps/yard';
import type { AnimalKind } from '../src/sim/animals';
import { Bot, WALK_ROOM } from '../src/sim/bot';
import { nextStep } from '../src/sim/path';
import {
  CALL_EVERY, CALL_TIME, CATCH_BREATH, CHILD_POINTS, CHILD_REACH, GOODBYE_TIME, LEAF_REACH, MOVE_FAR, PetrykRound, ROUND_TIME, SAFE_TIME, SOLID_ROOM,
} from '../src/sim/petryk';
import { childAt } from '../src/sim/petrykWalk';
import { CARRY_PACE, NO_INPUT, PIGEON_RADIUS, RUN_SPEED, STEP, resolveCollisions, stepPigeon, type PigeonInput } from '../src/sim/pigeon';
import { ATTACK_REACH, LEAVE_TIME, ROUND_ANIMALS, SHED_TIME, type Body } from '../src/sim/round';

function seeded(seed: number): () => number {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

const { leaf, child } = petrykOrchard.petryk;
const ANIMALS: AnimalKind[] = ['frog', 'rooster', 'pigeon', 'hedgehog', 'rabbit-lop'];
const peck: PigeonInput = { ...NO_INPUT, peck: true };
/** Een lege plek, ver van het blaadje en van het kindje. */
const AWAY = { x: 3, z: -1 };

const seconds = (time: number, step: () => void) => {
  for (let i = 0; i < Math.round(time / STEP); i++) step();
};

function start(count: number, seed = 5): PetrykRound {
  return new PetrykRound(petrykOrchard, Array.from({ length: count }, (_, id) => ({ id, animal: ANIMALS[id % ANIMALS.length]! })), seeded(seed));
}

/** Een ronde waarin de spelers net zelf mogen lopen. Ze staan allemaal aan de kant. */
function playing(count = 3, seed = 5): PetrykRound {
  const round = start(count, seed);
  seconds(SHED_TIME + LEAVE_TIME + 4, () => round.phase !== 'playing' && round.tick());
  expect(round.phase).toBe('playing');
  for (let id = 0; id < count; id++) put(round.bodyOf(id)!, AWAY.x, AWAY.z + id * 1.2);
  return round;
}

function put(body: Body, x: number, z: number, yaw = 0): void {
  body.state = { ...body.state, x, z, y: petrykOrchard.terrain(x, z), yaw, head: 0, vx: 0, vz: 0, vy: 0, peckLeft: 0 };
}

/** Zet de dief vlak achter een ander neer, met de kop ernaartoe. */
function face(thief: Body, victim: Body, distance = 0.4): void {
  put(thief, victim.state.x, victim.state.z + distance);
}

/** Geeft deze speler het blaadje en zet hem weer aan de kant. */
function giveLeaf(round: PetrykRound, player: number): Body {
  const body = round.bodyOf(player)!;
  put(body, leaf.x, leaf.z);
  round.tick();
  expect(round.info(0).holder).toBe(player);
  put(body, AWAY.x, AWAY.z + player * 1.2);
  return body;
}

const pointsOf = (round: PetrykRound, player: number) => round.info(0).scores.find((score) => score.player === player)!.points;

/** Laat de tijd lopen tot het kindje roept. */
function untilCall(round: PetrykRound): number {
  let waited = 0;
  while (round.info(0).callLeft === 0 && waited < CALL_EVERY.max + 1) {
    round.tick();
    waited += STEP;
  }
  expect(round.info(0).callLeft).toBe(CALL_TIME);
  return waited;
}

describe('begin van Petryk', () => {
  it('geeft iedereen zijn eigen dier en vult aan met AI-dieren', () => {
    for (let seed = 1; seed < 15; seed++) {
      const round = start(5, seed);
      expect(round.bodies).toHaveLength(ROUND_ANIMALS);
      ANIMALS.forEach((kind, id) => expect(round.bodyOf(id)!.kind).toBe(kind));
    }
  });

  it('laat iedereen naar buiten lopen en begint dan pas te tellen', () => {
    for (let seed = 1; seed < 15; seed++) {
      const round = start(8, seed);
      seconds(SHED_TIME + LEAVE_TIME + 4, () => {
        if (round.phase === 'playing') return;
        expect(round.info(0)).toMatchObject({ timeLeft: ROUND_TIME, holder: null, leaf });
        round.tick();
      });
      expect(round.phase).toBe('playing');
      for (const { state } of round.bodies) expect(state.z).toBeGreaterThan(orchardLayout.bounds.minZ);
    }
  }, 20000);
});

describe('het slablaadje', () => {
  it('pak je op door eroverheen te lopen, maar niet van te ver', () => {
    const round = playing();
    const body = round.bodyOf(1)!;
    put(body, leaf.x + LEAF_REACH + 0.05, leaf.z);
    round.tick();
    expect(round.info(0)).toMatchObject({ holder: null, leaf });
    put(body, leaf.x + LEAF_REACH - 0.05, leaf.z);
    round.tick();
    expect(round.info(0)).toMatchObject({ holder: 1, leaf: null });
    expect(body.state.carries).toBe(true);
  });

  it('kan een AI-dier niet krijgen, en die wordt ook niet boos', () => {
    const round = playing(1);
    const bots = round.bodies.filter((body) => body !== round.bodyOf(0));
    seconds(2, () => {
      for (const bot of bots) put(bot, leaf.x, leaf.z);
      round.tick();
    });
    expect(round.info(0).holder).toBeNull();
    face(round.bodyOf(0)!, bots[0]!);
    round.control(0, peck);
    expect(bots.some(({ angry, dead, state }) => angry || dead || state.carries)).toBe(false);
  });

  it('maakt je iets trager, zodat een ander je kan inhalen', () => {
    const { state } = playing().bodyOf(0)!;
    let carrier = { ...state, x: 0, z: 0, carries: true };
    seconds(1, () => (carrier = stepPigeon(carrier, { ...NO_INPUT, moveX: -1, sprint: true }, petrykOrchard)));
    expect(Math.hypot(carrier.vx, carrier.vz)).toBeCloseTo(RUN_SPEED * CARRY_PACE, 4);
  });
});

describe('afpakken', () => {
  it('lukt met een pik van dichtbij, en niemand gaat dood', () => {
    const round = playing();
    const victim = giveLeaf(round, 1);
    const thief = round.bodyOf(0)!;
    face(thief, victim);
    round.control(0, peck);
    expect(round.info(0).holder).toBe(0);
    expect([thief.state.carries, victim.state.carries]).toEqual([true, false]);
    expect(thief.attacks).toBe(1);
    expect(round.bodies.some(({ dead }) => dead)).toBe(false);
    expect(round.controls(1)).toBe(true);
  });

  it('lukt niet van te ver, van achter je of van een andere hoogte', () => {
    const round = playing();
    const victim = giveLeaf(round, 1);
    const thief = round.bodyOf(0)!;
    const attempt = (change: () => void, input = peck) => {
      face(thief, victim);
      change();
      round.control(0, input);
      expect(round.info(0).holder).toBe(1);
    };
    attempt(() => face(thief, victim, ATTACK_REACH + 0.1));
    attempt(() => put(thief, victim.state.x, victim.state.z + 0.4, Math.PI), { ...peck, yaw: Math.PI });
    const { y } = victim.state;
    attempt(() => (victim.state = { ...victim.state, y: y + 0.6 }));
    expect(thief.attacks).toBe(0);
    victim.state = { ...victim.state, y };
    face(thief, victim);
    round.control(0, peck);
    expect(round.info(0).holder).toBe(0);
  });

  it('kan pas weer na de bescherming', () => {
    const round = playing();
    const [a, b] = [round.bodyOf(0)!, giveLeaf(round, 1)];
    face(a, b);
    round.control(0, peck);
    const back = () => {
      put(b, a.state.x, a.state.z + 0.4);
      round.control(1, peck);
    };
    seconds(SAFE_TIME - 2 * STEP, () => {
      back();
      expect(round.info(0).holder).toBe(0);
      round.tick();
    });
    seconds(3 * STEP, () => round.tick());
    back();
    expect(round.info(0).holder).toBe(1);
  });

  it('lukt ook tussen de AI-dieren in', () => {
    const round = playing();
    const victim = giveLeaf(round, 1);
    face(round.bodyOf(0)!, victim);
    for (const body of round.bodies) if (body !== victim && body !== round.bodyOf(0)) put(body, victim.state.x, victim.state.z + 0.2);
    round.control(0, peck);
    expect(round.info(0).holder).toBe(0);
  });
});

describe('punten en het kindje', () => {
  it('geeft een punt per seconde aan wie het blaadje heeft', () => {
    const round = playing();
    giveLeaf(round, 1);
    seconds(7, () => round.tick());
    expect([0, 1, 2].map((id) => pointsOf(round, id))).toEqual([0, 7, 0]);
  });

  it('roept op tijd, wacht even en geeft hooguit één keer extra punten', () => {
    const round = playing();
    const body = giveLeaf(round, 1);
    const waited = untilCall(round);
    expect(waited).toBeGreaterThan(CALL_EVERY.min - 1);
    expect(waited).toBeLessThan(CALL_EVERY.max + 1);
    const before = pointsOf(round, 1);
    put(body, child.x, child.z - CHILD_REACH - 0.05);
    round.tick();
    expect(round.info(0).callLeft).toBeGreaterThan(0);
    put(body, child.x, child.z - CHILD_REACH + 0.05);
    seconds(5, () => round.tick());
    const { holder, callLeft, scores } = round.info(0);
    expect([holder, callLeft, scores[1]!.visits]).toEqual([1, 0, 1]);
    expect(Math.abs(pointsOf(round, 1) - before - CHILD_POINTS - 5)).toBeLessThanOrEqual(1);
  });

  it('geeft niets aan wie zonder blaadje komt of te laat is', () => {
    const round = playing();
    const body = giveLeaf(round, 1);
    untilCall(round);
    put(round.bodyOf(0)!, child.x, child.z - 0.6);
    seconds(CALL_TIME + STEP, () => round.tick());
    expect(round.info(0).callLeft).toBe(0);
    put(body, child.x, child.z - 0.6);
    seconds(1, () => round.tick());
    expect(round.info(0).scores.every(({ visits }) => visits === 0)).toBe(true);
  });

  it('roept niet zolang niemand het blaadje heeft', () => {
    const round = playing();
    seconds(CALL_EVERY.max * 2, () => {
      round.tick();
      expect(round.info(0).callLeft).toBe(0);
    });
  });

  it('staat op een plek waar je vanaf het blaadje recht naartoe kunt rennen', () => {
    let state = { ...playing().bodyOf(0)!.state, ...leaf, y: petrykOrchard.terrain(leaf.x, leaf.z), carries: true };
    let time = 0;
    while (Math.hypot(state.x - child.x, state.z - child.z) > CHILD_REACH && time < CALL_TIME) {
      state = stepPigeon(state, { ...NO_INPUT, moveX: child.x - state.x, moveZ: child.z - state.z, sprint: true }, petrykOrchard);
      time += STEP;
    }
    expect(time).toBeLessThan(CALL_TIME / 2);
    // Dwars door het kindje heen kan niet.
    seconds(2, () => (state = stepPigeon(state, { ...NO_INPUT, moveX: child.x - state.x, moveZ: child.z - state.z }, petrykOrchard)));
    expect(Math.hypot(state.x - child.x, state.z - child.z)).toBeGreaterThan(0.4);
  });

  /** Laat deze speler een beloning halen, en wacht tot het kindje wegloopt. */
  function reward(round: PetrykRound, player: number): void {
    const { child: at } = placeOf(round);
    untilCall(round);
    put(round.bodyOf(player)!, at.x, at.z - 0.6);
    round.tick();
    expect(round.info(0)).toMatchObject({ callLeft: 0, leaving: true });
    put(round.bodyOf(player)!, AWAY.x, AWAY.z + player * 1.2);
    seconds(GOODBYE_TIME + STEP, () => round.tick());
    expect(round.info(0)).toMatchObject({ leaving: false, solid: false });
    expect(round.info(0).walk).not.toBeNull();
  }
  /** Wacht tot het kindje er is. Geeft terug hoelang het liep. */
  function untilThere(round: PetrykRound, each: () => void = () => {}): number {
    let time = 0;
    for (; round.info(0).walk; time += STEP) {
      expect(time).toBeLessThan(30);
      each();
      round.tick();
    }
    return time;
  }
  const placeOf = (round: PetrykRound) => petrykOrchard.petryk.places[round.info(0).child]!.petryk;

  it('zwaait na een beloning nog even en loopt dan naar een andere plek, een eind verderop', () => {
    const seen = new Set<number>();
    for (let seed = 1; seed < 12; seed++) {
      const round = playing(2, seed);
      giveLeaf(round, 1);
      for (let turn = 1; turn <= 3; turn++) {
        const before = placeOf(round).child;
        reward(round, 1);
        const { child: after } = placeOf(round);
        seen.add(round.info(0).child);
        expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThanOrEqual(MOVE_FAR);
        untilThere(round, () => expect(round.map.colliders).toEqual(orchard.colliders));
        const others = round.bodies.filter(({ state }) => Math.hypot(state.x - after.x, state.z - after.z) < 1.5);
        for (const other of others) put(other, AWAY.x + 1, AWAY.z);
        round.tick();
        expect(round.info(0)).toMatchObject({ walk: null, solid: true });
        expect(round.map).toBe(petrykOrchard.petryk.places[round.info(0).child]);
        expect(round.info(0).scores.find(({ player }) => player === 1)!.visits).toBe(turn);
      }
    }
    // Over een paar rondes komt het overal.
    expect(seen.size).toBe(petrykOrchard.petryk.places.length);
  });

  it('geeft op de oude plek niets meer, en op de nieuwe wel', () => {
    const round = playing(2);
    const body = giveLeaf(round, 1);
    reward(round, 1);
    untilCall(round);
    put(body, child.x, child.z);
    seconds(1, () => round.tick());
    expect(round.info(0).scores[1]!.visits).toBe(1);
    put(body, placeOf(round).child.x, placeOf(round).child.z - 0.6);
    round.tick();
    expect(round.info(0).scores[1]!.visits).toBe(2);
  });

  it('blijft staan als niemand op tijd komt', () => {
    const round = playing(2);
    giveLeaf(round, 1);
    untilCall(round);
    seconds(CALL_TIME + 5, () => round.tick());
    expect(round.info(0)).toMatchObject({ child: 0, leaving: false });
  });

  it('roept en beloont onderweg niet, en eerst komt het even op adem', () => {
    for (let seed = 1; seed < 8; seed++) {
      const round = playing(2, seed);
      const body = giveLeaf(round, 1);
      reward(round, 1);
      const { places } = petrykOrchard.petryk;
      untilThere(round, () => {
        const { child: to, walk, callLeft } = round.info(0);
        expect(callLeft).toBe(0);
        // De drager loopt de hele weg met hem mee.
        const { x, z } = childAt(places, to, walk);
        put(body, x, z);
      });
      put(body, AWAY.x, AWAY.z);
      expect(untilCall(round)).toBeGreaterThan(CATCH_BREATH - 2 * STEP);
      expect(round.info(0).scores[1]!.visits).toBe(1);
      put(body, placeOf(round).child.x, placeOf(round).child.z - 0.6);
      round.tick();
      expect(round.info(0).scores[1]!.visits).toBe(2);
    }
  });

  it('duwt niemand weg en zet niemand klem, waar het ook loopt of aankomt', () => {
    const round = playing(2);
    giveLeaf(round, 1);
    reward(round, 1);
    const { child: to } = placeOf(round);
    const stander = round.bodyOf(0)!;
    const bots = round.bodies.filter((body) => body !== stander && body !== round.bodyOf(1));
    // Een speler staat precies waar het kindje heen loopt, en de AI-dieren lopen er steeds omheen.
    put(stander, to.x, to.z);
    const stay = () => {
      const { x, z } = stander.state;
      round.control(0, NO_INPUT);
      expect([stander.state.x, stander.state.z]).toEqual([x, z]);
    };
    bots.forEach((bot, i) => put(bot, to.x + Math.sin(i) * 0.4, to.z + Math.cos(i) * 0.4));
    untilThere(round, stay);
    seconds(5, () => { stay(); round.tick(); });
    expect(round.info(0).solid).toBe(false);
    // Loopt hij weg, dan wordt het kindje solide zodra er niemand meer in de weg staat, en geen stap eerder.
    seconds(60, () => {
      if (round.info(0).solid) return;
      const before = round.bodies.map(({ state }) => Math.hypot(state.x - to.x, state.z - to.z));
      round.control(0, { ...NO_INPUT, moveX: 1 });
      round.tick();
      if (round.info(0).solid) expect(Math.min(...before)).toBeGreaterThan(SOLID_ROOM - 0.15);
    });
    expect(round.info(0).solid).toBe(true);
    for (const { state } of round.bodies) {
      const free = resolveCollisions(state.x, state.z, PIGEON_RADIUS, round.map, state.y);
      expect(Math.hypot(free.x - state.x, free.z - state.z)).toBeLessThan(0.05);
    }
  });

  it('gaat nooit boven op het losse blaadje staan, ook niet als het onderweg valt', () => {
    const { places } = petrykOrchard.petryk;
    for (let seed = 1; seed < 12; seed++) {
      const round = playing(2, seed);
      const body = giveLeaf(round, 1);
      untilCall(round);
      put(body, child.x, child.z - 0.6);
      round.tick();
      // Tijdens het zwaaien valt het blaadje op een plek waar het heen had gekund.
      const taken = 1 + (seed % (places.length - 1));
      put(body, places[taken]!.petryk.child.x, places[taken]!.petryk.child.z);
      round.leave(1);
      seconds(GOODBYE_TIME + STEP, () => round.tick());
      expect(round.info(0).child).not.toBe(taken);
    }
    const round = playing(2);
    const body = giveLeaf(round, 1);
    reward(round, 1);
    const { child: to } = placeOf(round);
    put(body, to.x, to.z);
    round.leave(1);
    untilThere(round);
    seconds(10, () => round.tick());
    // Het blijft liggen waar een ander het zo kan pakken, en pas daarna wordt het kindje solide.
    expect(round.info(0)).toMatchObject({ holder: null, solid: false });
    put(round.bodyOf(0)!, to.x + LEAF_REACH - 0.05, to.z);
    round.tick();
    expect(round.info(0).holder).toBe(0);
  });

  it('loopt ook na het einde van de ronde door tot het er is', () => {
    const round = playing(2);
    giveLeaf(round, 1);
    while (round.info(0).timeLeft > CALL_TIME) {
      if (round.info(0).callLeft > 0) reward(round, 1);
      round.tick();
    }
    const body = round.bodyOf(1)!;
    // De laatste seconden: hij zwaait of loopt nog als de tijd op is.
    while (round.phase === 'playing') {
      if (round.info(0).callLeft > 0) put(body, placeOf(round).child.x, placeOf(round).child.z - 0.6);
      round.tick();
    }
    seconds(40, () => round.tick());
    expect(round.info(0)).toMatchObject({ phase: 'over', leaving: false, walk: null, callLeft: 0 });
  });

  const gardens = [['boomgaard', petrykOrchard], ['schuurtjestuin', petrykYard], ['Valkentuin', petrykFalcon]] as const;
  it.each(gardens)('heeft in de %s alleen plekken waar je rondom bij kunt en waar geen AI-dier blijft hangen', (_, garden) => {
    const { leaf: start, places } = garden.petryk;
    const exit = garden.start.exit.at(-1)!;
    expect(places.length).toBeGreaterThan(3);
    for (const map of places) {
      const { child: at } = map.petryk;
      const name = `${at.x}, ${at.z}`;
      const { terrain } = map;
      if (map !== places[0]) {
        for (const spot of [exit, start]) expect(Math.hypot(at.x - spot.x, at.z - spot.z), name).toBeGreaterThan(2.5);
        expect(Math.hypot(terrain(at.x + 0.2, at.z) - terrain(at.x - 0.2, at.z), terrain(at.x, at.z + 0.2) - terrain(at.x, at.z - 0.2)) / 0.4, name).toBeLessThan(0.15);
        for (let i = 0; i < 16; i++) {
          const [x, z] = [at.x + Math.sin((i * Math.PI) / 8) * 0.6, at.z + Math.cos((i * Math.PI) / 8) * 0.6];
          const free = resolveCollisions(x, z, WALK_ROOM, map, terrain(x, z));
          expect(Math.hypot(free.x - x, free.z - z), name).toBeLessThan(1e-6);
        }
      }
      // Met het blaadje kom je er vanaf het midden op tijd, ook als je eromheen moet lopen.
      let state = { ...playing().bodyOf(0)!.state, ...start, y: terrain(start.x, start.z), carries: true };
      let time = 0;
      while (Math.hypot(state.x - at.x, state.z - at.z) > CHILD_REACH && time < CALL_TIME) {
        const step = nextStep(map, state, { x: at.x, z: at.z - 0.6 })!;
        state = stepPigeon(state, { ...NO_INPUT, moveX: step.x - state.x, moveZ: step.z - state.z, sprint: true }, map);
        time += STEP;
      }
      expect(time, name).toBeLessThan(CALL_TIME);
      // Dieren vlak naast het kindje, en eentje die er precies in stond.
      const random = seeded(9);
      for (let i = 0; i < 9; i++) {
        const bot = new Bot(random);
        const from = i ? { x: at.x + Math.sin(i) * 0.45, z: at.z + Math.cos(i) * 0.45 } : { x: at.x, z: at.z };
        let animal = { ...state, ...from, y: terrain(from.x, from.z), vx: 0, vz: 0, carries: false };
        let furthest = 0;
        seconds(40, () => {
          animal = stepPigeon(animal, bot.wander(animal, map), map);
          furthest = Math.max(furthest, Math.hypot(animal.x - at.x, animal.z - at.z));
        });
        expect(furthest, name).toBeGreaterThan(1.5);
      }
    }
  }, 30000);

  it('laat AI-dieren niet vastlopen op het kindje', () => {
    const round = playing(1);
    const bots = round.bodies.filter((body) => body !== round.bodyOf(0));
    bots.forEach((bot, i) => put(bot, child.x + Math.sin(i) * 0.6, child.z + Math.cos(i) * 0.6));
    const furthest = new Map(bots.map((bot) => [bot, 0]));
    seconds(60, () => {
      round.tick();
      for (const [bot, distance] of furthest) {
        const { x, y, z } = bot.state;
        furthest.set(bot, Math.max(distance, Math.hypot(x - child.x, z - child.z)));
        const free = resolveCollisions(x, z, PIGEON_RADIUS, petrykOrchard, y);
        expect(Math.hypot(free.x - x, free.z - z)).toBeLessThan(0.05);
      }
    });
    for (const distance of furthest.values()) expect(distance).toBeGreaterThan(2);
  });
});

describe('einde van de ronde', () => {
  it('komt na vijf minuten, en de meeste punten winnen', () => {
    const round = playing();
    giveLeaf(round, 1);
    seconds(ROUND_TIME - 1, () => round.tick());
    expect(round.phase).toBe('playing');
    expect(round.info(0).winners).toEqual([]);
    seconds(1, () => round.tick());
    expect(round.phase).toBe('over');
    expect(round.info(0)).toMatchObject({ timeLeft: 0, callLeft: 0, winners: [1] });
    const { scores } = round.info(0);
    // De allereerste stap had nog niemand het blaadje.
    expect(scores[1]!.points).toBe(ROUND_TIME - 1);
    // Daarna verandert er niets meer, ook niet als iemand weggaat.
    round.leave(1);
    seconds(3, () => { round.control(0, { ...NO_INPUT, moveX: 1 }); round.tick(); });
    expect(round.info(0)).toMatchObject({ scores, winners: [1] });
  });

  it('kent bij een gelijke stand meer winnaars', () => {
    const round = playing(3);
    // Eerst een seconde niemand, zodat er tijd is voor twee keer evenveel.
    seconds(1, () => round.tick());
    giveLeaf(round, 0);
    seconds(149.3, () => round.tick());
    const taker = round.bodyOf(1)!;
    face(taker, round.bodyOf(0)!);
    round.control(1, peck);
    put(taker, AWAY.x, AWAY.z);
    seconds(151, () => round.phase === 'playing' && round.tick());
    expect(pointsOf(round, 0)).toBe(pointsOf(round, 1));
    expect(round.info(0).winners).toEqual([0, 1]);
  });

  it('heeft geen winnaar als niemand punten heeft', () => {
    const round = playing(2);
    seconds(ROUND_TIME + 1, () => round.tick());
    expect(round.phase).toBe('over');
    expect(round.info(0).winners).toEqual([]);
  });

  it('duurt ook in je eentje vijf minuten', () => {
    const round = playing(1);
    giveLeaf(round, 0);
    seconds(ROUND_TIME - 1, () => round.tick());
    expect(round.phase).toBe('playing');
    seconds(1, () => round.tick());
    expect(round.phase).toBe('over');
  });
});

describe('weggaan tijdens Petryk', () => {
  it('laat het blaadje vallen waar de drager was, en een ander pakt het daar op', () => {
    const round = playing();
    const body = giveLeaf(round, 1);
    seconds(3, () => round.tick());
    const { x, y, z } = body.state;
    round.leave(1);
    expect(round.info(0)).toMatchObject({ phase: 'playing', holder: null, leaf: { x, y, z } });
    expect(round.info(0).scores.map(({ player }) => player)).toEqual([0, 2]);
    seconds(5, () => round.tick());
    expect(round.info(0).holder).toBeNull();
    expect(body.state.carries).toBe(false);
    put(round.bodyOf(2)!, x, z);
    round.tick();
    expect(round.info(0).holder).toBe(2);
  });

  it('legt het blaadje op de grond als de drager net sprong', () => {
    const round = playing();
    const body = giveLeaf(round, 1);
    const ground = body.state.y;
    body.state = { ...body.state, y: ground + 0.5, vy: 1 };
    round.leave(1);
    expect(round.info(0).leaf!.y).toBeCloseTo(ground);
  });

  it('verandert niets aan het blaadje als een ander weggaat', () => {
    const round = playing();
    giveLeaf(round, 1);
    round.leave(2);
    expect(round.info(0)).toMatchObject({ phase: 'playing', holder: 1, leaf: null });
  });
});
