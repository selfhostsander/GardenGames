import { afterEach, describe, expect, it, vi } from 'vitest';
import { BestTimes } from '../src/bestTimes';
import { floorOf, footing, obstacleOf, respawnAt, topOf } from '../src/maps/course';
import { garden } from '../src/maps/garden';
import { mapOf, roundMaps } from '../src/maps/rounds';
import { GuestRoom } from '../src/net/guestRoom';
import { HostRoom } from '../src/net/hostRoom';
import { PROTOCOL_VERSION, parseHostMessage } from '../src/net/protocol';
import { isControlling, type Channel } from '../src/net/room';
import type { LobbyState } from '../src/sim/lobby';
import type { RoundInfo } from '../src/sim/modes';
import { FALL_TIME, PARKOUR_COUNT, PARKOUR_LAST, PARKOUR_TIME, ParkourRound, RECOVER_TIME, climberPlace, type Climber, type ParkourInfo } from '../src/sim/parkour';
import { NO_INPUT, STEP, idle, type PigeonInput, type PigeonState } from '../src/sim/pigeon';
import { NO_BODY } from '../src/sim/round';
import { gamePoints } from '../src/sim/tournament';
import { exactClock, recordText } from '../src/ui/parkourHud';
import { phoneChip, phoneRound } from '../src/ui/phoneRound';
import { play } from './runner';
import { seeded } from './seeded';

const map = roundMaps.parkour;
const { bare, course } = map;
const TOTAL = course.checkpoints.length;
const steps = (time: number) => Math.round(time / STEP);

afterEach(() => vi.restoreAllMocks());

const start = (count = 1, seed = 3) => new ParkourRound(map, Array.from({ length: count }, (_, id) => ({ id, animal: 'rabbit-brown' as const })), seeded(seed));
/** Laat de tijd lopen. Wie niets doet, staat stil. */
function run(round: ParkourRound, time: number, act: (player: number) => PigeonInput | null = () => null): void {
  for (let i = 0; i < steps(time); i++) {
    for (const { player } of round.info(0).climbers) round.control(player, act(player) ?? idle(round.bodyOf(player)!.state));
    round.tick();
  }
}
const begin = (count = 1, seed = 3) => {
  const round = start(count, seed);
  for (let i = 0; i < steps(PARKOUR_COUNT + 1) && round.phase === 'counting'; i++) run(round, STEP);
  expect(round.phase).toBe('playing');
  return round;
};
const climber = (round: ParkourRound, player: number) => round.info(0).climbers.find((other) => other.player === player)!;
const move = (round: ParkourRound, player: number, spot: Partial<PigeonState>) => {
  const body = round.bodyOf(player)!;
  body.state = { ...body.state, vx: 0, vz: 0, vy: 0, ...spot };
};
const onTop = (id: string) => {
  const thing = obstacleOf(course, id);
  return { x: thing.x, z: thing.z, y: topOf(bare, thing) };
};
/** Zet een speler op het zoveelste controlepunt, via alle vorige. */
function climb(round: ParkourRound, player: number, to: number): void {
  for (let i = climber(round, player).had; i < to; i++) {
    move(round, player, onTop([...course.checkpoints, course.route.at(-1)!][i]!));
    run(round, STEP);
  }
  expect(climber(round, player).had).toBe(to);
}
/** Op het gras, ver van alles. */
const GRASS = { x: 0.3, z: -4.9 };
const drop = (round: ParkourRound, player: number, spot = GRASS) => move(round, player, { ...spot, y: bare.terrain(spot.x, spot.z) });
const mustRun = (from: string, to: string) => (from === 'balk2' && to === 'kratten3') || course.shortcuts.some((s) => s.from === from && s.to === to);

describe('het begin', () => {
  it('zet alleen de spelers achter het hek, als hun eigen dier en op de vlonder', () => {
    const round = start(6);
    expect(round.bodies).toHaveLength(6);
    expect(new Set(round.bodies.map(({ state }) => `${state.x} ${state.z}`)).size).toBe(6);
    for (const { kind, state } of round.bodies) {
      expect(kind).toBe('rabbit-brown');
      expect(state.y).toBeCloseTo(floorOf(bare, state.x, state.z), 5);
    }
    expect(round.info(0)).toMatchObject({ phase: 'counting', countdown: PARKOUR_COUNT, timeLeft: PARKOUR_TIME, time: 0, lastCall: false });
    expect(round.info(9).bodyId).toBe(NO_BODY);
  });

  it('houdt iedereen op zijn plek tot het hek zakt', () => {
    const round = start();
    const { x, z } = round.bodyOf(0)!.state;
    run(round, PARKOUR_COUNT - 0.1, () => ({ ...NO_INPUT, moveX: 1, jump: true }));
    expect([round.phase, round.map]).toEqual(['counting', map]);
    expect(round.bodyOf(0)!.state).toMatchObject({ x, z });
    run(round, 0.5);
    expect([round.phase, round.map]).toEqual(['playing', map.start.open]);
  });

  it('laat je op de hele vlonder rondlopen, zolang je nog niet op de baan was', () => {
    const { minX, maxX, minZ, maxZ } = course.floor;
    const round = begin();
    for (const [x, z] of [[minX + 0.2, minZ + 0.2], [maxX - 0.2, minZ + 0.3], [minX + 0.2, maxZ - 0.2]] as const) {
      move(round, 0, { x, z, y: floorOf(bare, x, z) });
      run(round, 0.3);
      expect(climber(round, 0).fallen).toBe(false);
    }
  });
});

describe('vallen', () => {
  it('zet je na een halve seconde terug op je laatste controlepunt', () => {
    const round = begin();
    climb(round, 0, 2);
    const { life } = round.bodyOf(0)!.state;
    drop(round, 0);
    run(round, STEP);
    expect(climber(round, 0)).toMatchObject({ had: 2, fallen: true });
    run(round, FALL_TIME - 0.1);
    expect(round.bodyOf(0)!.state).toMatchObject({ life, ...GRASS });
    run(round, 0.15);
    const back = respawnAt(bare, course, 2);
    expect(round.bodyOf(0)!.state).toMatchObject({ life: life + 1, x: back.x, y: back.y, z: back.z, vx: 0, vz: 0 });
    expect(climber(round, 0)).toMatchObject({ had: 2, fallen: false });
    run(round, 2);
    expect(climber(round, 0).fallen).toBe(false);
    expect(round.bodyOf(0)!.state.life).toBe(life + 1);
  });

  it('gaat voor het eerste controlepunt terug naar de start', () => {
    const round = begin();
    drop(round, 0);
    run(round, FALL_TIME + 0.1);
    const { x, y, z } = respawnAt(bare, course, 0);
    expect(round.bodyOf(0)!.state).toMatchObject({ x, y, z });
    // Daar mag je weer rondlopen.
    run(round, 1);
    expect(climber(round, 0).fallen).toBe(false);
  });

  it.each<[string, () => { x: number; y: number; z: number }]>([
    ['de vlonder na de start', () => ({ x: -2, z: -9.5, y: floorOf(bare, -2, -9.5) })],
    ['het gras', () => ({ ...GRASS, y: bare.terrain(GRASS.x, GRASS.z) })],
  ])('telt %s als grond zodra je op de baan was', (_, spot) => {
    const round = begin();
    move(round, 0, onTop(course.route[0]!));
    run(round, STEP);
    expect(climber(round, 0).fallen).toBe(false);
    move(round, 0, spot());
    run(round, STEP);
    expect(climber(round, 0).fallen).toBe(true);
  });

  it('telt alles van de tuin zelf als grond, zoals een stoel, de tafel of het doek', () => {
    let count = 0;
    for (const { height, ...shape } of bare.colliders) {
      if (height < 0.3 || !('x' in shape)) continue;
      const feet = { x: shape.x, z: shape.z, y: height, vy: 0 };
      if (floorOf(bare, shape.x, shape.z) > height + 0.001) continue;
      expect(footing({ ...map.start.open, bare }, feet)).not.toBe('course');
      count++;
    }
    expect(count).toBeGreaterThan(10);
  });

  it('gebeurt nooit in de lucht of op de baan', () => {
    const round = begin();
    climb(round, 0, 1);
    for (let i = 0; i < steps(3); i++) {
      run(round, STEP, () => ({ ...NO_INPUT, jump: i % 25 === 0 }));
      expect(climber(round, 0).fallen).toBe(false);
    }
  });

  it('laat je na het terugzetten heel even stilstaan, ook als je de knop nog vasthoudt', () => {
    const round = begin();
    climb(round, 0, 1);
    drop(round, 0);
    const push = () => ({ ...NO_INPUT, moveX: 1, sprint: true, jump: true });
    run(round, STEP);
    run(round, FALL_TIME + STEP, push);
    const { x, z } = respawnAt(bare, course, 1);
    run(round, RECOVER_TIME - 4 * STEP, push);
    expect(round.bodyOf(0)!.state).toMatchObject({ x, z });
  });

  it('telt een controlepunt niet meer als je al gevallen bent', () => {
    const round = begin();
    climb(round, 0, 1);
    drop(round, 0);
    run(round, STEP);
    move(round, 0, onTop(course.checkpoints[1]!));
    run(round, 0.2);
    expect(climber(round, 0).had).toBe(1);
  });
});

describe('controlepunten', () => {
  it('tellen alleen op volgorde, en de finish pas als je ze allemaal had', () => {
    const round = begin();
    for (const id of [course.checkpoints[2]!, course.route.at(-1)!, course.checkpoints[1]!]) {
      move(round, 0, onTop(id));
      run(round, STEP);
      expect(climber(round, 0)).toMatchObject({ had: 0, time: null, fallen: false });
    }
    climb(round, 0, TOTAL);
    expect(climber(round, 0).time).toBeNull();
    climb(round, 0, TOTAL + 1);
    expect(climber(round, 0).time).not.toBeNull();
  });
});

describe('de volgorde', () => {
  it('is eerst binnenkomst, dan de meeste controlepunten, dan wie daar het eerst was', () => {
    const round = begin(5);
    climb(round, 3, 2);
    climb(round, 1, 2);
    climb(round, 4, 1);
    climb(round, 2, TOTAL + 1);
    run(round, 1);
    climb(round, 0, TOTAL + 1);
    const { climbers } = round.info(0);
    expect(climbers.map(({ player }) => player)).toEqual([2, 0, 3, 1, 4]);
    expect(climbers.map((one) => climberPlace(climbers, one))).toEqual([1, 2, 3, 4, 5]);
    expect(climbers[1]!.time! - climbers[0]!.time!).toBeGreaterThanOrEqual(10);
  });

  it('geeft wie nog geen controlepunt heeft allemaal dezelfde plaats', () => {
    const round = begin(4);
    climb(round, 2, 1);
    const { climbers } = round.info(0);
    expect(climbers.map((one) => climberPlace(climbers, one))).toEqual([1, 2, 2, 2]);
  });

  it('geeft in een toernooi 5, 3, 2 en 1 punt, en ook daaronder nog 1', () => {
    const round = begin(5);
    climb(round, 4, 1);
    climb(round, 3, 2);
    climb(round, 2, 3);
    climb(round, 1, TOTAL + 1);
    expect(Object.fromEntries(gamePoints(round.info(0), [0, 1, 2, 3, 4]))).toEqual({ 1: 5, 2: 3, 3: 2, 4: 1, 0: 1 });
  });
});

describe('het einde', () => {
  it('komt na drie minuten als niemand binnen is', () => {
    const round = begin(2);
    climb(round, 1, 1);
    for (let i = 0; i < steps(PARKOUR_TIME - 1); i++) run(round, STEP);
    expect(round.info(0)).toMatchObject({ phase: 'playing', timeLeft: 1, lastCall: false });
    run(round, 1.1);
    expect(round.info(0)).toMatchObject({ phase: 'over', timeLeft: 0, time: PARKOUR_TIME });
    expect(round.info(0).climbers.map(({ player }) => player)).toEqual([1, 0]);
    expect(round.controls(0)).toBe(false);
  });

  it('komt dertig seconden nadat de eerste binnen is', () => {
    const round = begin(2);
    climb(round, 1, TOTAL + 1);
    expect(round.info(0)).toMatchObject({ lastCall: true, timeLeft: PARKOUR_LAST });
    run(round, PARKOUR_LAST - 0.5);
    expect(round.phase).toBe('playing');
    run(round, 0.6);
    expect(round.phase).toBe('over');
  });

  it('komt nooit later dan drie minuten, ook als de eerste net binnen is', () => {
    const round = begin(2);
    run(round, PARKOUR_TIME - 5);
    climb(round, 1, TOTAL + 1);
    expect(round.info(0).timeLeft).toBeLessThanOrEqual(5);
    run(round, 5);
    expect(round.phase).toBe('over');
  });

  it('komt meteen als iedereen binnen is', () => {
    const round = begin(2);
    climb(round, 0, TOTAL + 1);
    expect(round.phase).toBe('playing');
    climb(round, 1, TOTAL + 1);
    expect(round.phase).toBe('over');
  });

  it('wacht niet op iemand die wegvalt, en gaat door zonder wie al binnen was', () => {
    const round = begin(3);
    climb(round, 1, TOTAL + 1);
    round.leave(1);
    expect(round.info(0)).toMatchObject({ phase: 'playing', lastCall: true });
    expect(round.info(0).climbers.map(({ player }) => player).sort()).toEqual([0, 2]);
    expect(round.bodies).toHaveLength(2);
    climb(round, 2, TOTAL + 1);
    expect(round.phase).toBe('playing');
    round.leave(0);
    run(round, STEP);
    expect(round.phase).toBe('over');
  });

  it('laat de eindstand staan als er daarna iemand weggaat', () => {
    const round = begin(2);
    climb(round, 0, TOTAL + 1);
    climb(round, 1, TOTAL + 1);
    const { climbers } = round.info(0);
    round.leave(0);
    round.tick();
    expect(round.info(1).climbers).toEqual(climbers);
  });
});

describe('wie binnen is', () => {
  it('kan overal heen lopen en springen, juichen, en valt nooit van de toren', () => {
    const round = begin(2);
    climb(round, 0, TOTAL + 1);
    const { y, life } = round.bodyOf(0)!.state;
    for (let i = 0; i < steps(20); i++) {
      const way = Math.floor(i / 40) * 1.3;
      run(round, STEP, (player) => (player === 0 ? { ...NO_INPUT, moveX: Math.cos(way), moveZ: Math.sin(way), sprint: true, jump: i % 33 === 0 } : null));
      expect(round.bodyOf(0)!.state.y).toBeGreaterThan(y - 0.01);
    }
    expect(round.bodyOf(0)!.state.life).toBe(life);
    expect(climber(round, 0).fallen).toBe(false);
    run(round, 1);
    run(round, STEP, (player) => (player === 0 ? { ...NO_INPUT, emote: 2 } : null));
    expect(round.bodyOf(0)!.state.emote).toBe(2);
    expect(mapOf(round.info(0))).toBe(map.home);
    expect(mapOf(round.info(1))).toBe(map.start.open);
    expect(isControlling(round.info(0), 0)).toBe(true);
  });
});

describe('een hele ronde met een nagespeelde speler', () => {
  it.each([1, 5])('haalt de finish zonder te vallen, met beginplek %i', (seed) => {
    const round = begin(1, seed);
    const drive = (input: PigeonInput) => {
      round.control(0, input);
      round.tick();
      return round.bodyOf(0)!.state;
    };
    const played = play(bare, map.start.open, course, course.route, round.bodyOf(0)!.state, { runs: mustRun, drive });
    expect(played.failed).toBeNull();
    expect(played.state.life).toBe(0);
    expect(round.phase).toBe('over');
    const { time } = climber(round, 0);
    expect(time! / 10).toBeCloseTo(played.seconds, -1);
  });

  it('gaat na een val gewoon verder vanaf het controlepunt', () => {
    const round = begin();
    const drive = (input: PigeonInput) => {
      round.control(0, input);
      round.tick();
      return round.bodyOf(0)!.state;
    };
    const at = course.route.indexOf(course.checkpoints[1]!);
    const options = { runs: mustRun, drive };
    expect(play(bare, map.start.open, course, course.route.slice(0, at + 1), round.bodyOf(0)!.state, options).failed).toBeNull();
    expect(climber(round, 0).had).toBe(2);
    const { yaw } = respawnAt(bare, course, 2);
    // Achteruit van het controlepunt af.
    for (let i = 0; i < steps(6) && !climber(round, 0).fallen; i++) drive({ ...NO_INPUT, moveX: Math.sin(yaw), moveZ: Math.cos(yaw) });
    expect(climber(round, 0).fallen).toBe(true);
    for (let i = 0; i < steps(FALL_TIME + RECOVER_TIME + 0.2); i++) drive(NO_INPUT);
    // Van een controlepunt naar het volgende ding: `play` begint op de grond, dus hij krijgt het controlepunt zelf als begin.
    const rest = play(bare, map.start.open, course, course.route.slice(at), round.bodyOf(0)!.state, options);
    expect(rest.failed).toBeNull();
    expect(round.phase).toBe('over');
    expect(round.bodyOf(0)!.state.life).toBe(1);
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
    a.close = () => b.onClose?.();
    b.close = () => a.onClose?.();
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
  const infoOf = (room: HostRoom | GuestRoom) => room.round as ParkourInfo;

  async function together(delay: number) {
    vi.spyOn(Math, 'random').mockImplementation(seeded(4));
    const wire = new SlowLine(delay);
    const host = new HostRoom(garden, 'Host', 'frog');
    host.setMode('parkour');
    const [hostSide, guestSide] = wire.ends();
    host.accept(hostSide);
    let guest: GuestRoom | null = null;
    void GuestRoom.join(guestSide, garden, 'Gast', 'rabbit-brown').then((room) => (guest = room));
    const step = (other: PigeonInput = NO_INPUT) => {
      wire.now += STEP;
      wire.deliver();
      guest?.step(other, wire.now);
      host.step(NO_INPUT, wire.now);
    };
    for (let i = 0; i < 100 && !guest; i++) {
      step();
      await Promise.resolve();
    }
    host.setReady(true);
    guest!.setReady(true);
    for (let i = 0; i < steps(8) && !guest!.round; i++) step();
    const room = guest! as GuestRoom;
    const pose = () => room.poses(wire.now, 1).find(({ id }) => id === room.bodyId)!;
    return { host, guest: room, step, pose };
  }

  it.each([0, 0.1, 0.2])('zet een gast met %s seconden vertraging in één keer terug, zonder heen en weer te schieten', async (delay) => {
    const { guest, step, pose } = await together(delay);
    expect(infoOf(guest)).toMatchObject({ mode: 'parkour', phase: 'counting' });
    expect(guest.map).toBe(map);
    for (let i = 0; i < steps(PARKOUR_COUNT + 2) && infoOf(guest).phase !== 'playing'; i++) step();
    expect(guest.map).toBe(map.start.open);
    // Loop van de vlonder af, het gras op, en blijf de knop vasthouden.
    const back = respawnAt(bare, course, 0);
    const jumps: number[] = [];
    let last = pose();
    let lives = 0;
    for (let i = 0; i < steps(12) && lives === 0; i++) {
      step({ ...NO_INPUT, moveZ: 1, sprint: true });
      const now = pose();
      if (now.life !== last.life) lives++;
      if (Math.hypot(now.x - last.x, now.z - last.z) > 0.4) jumps.push(i);
      last = now;
    }
    expect(lives).toBe(1);
    expect(jumps).toHaveLength(1);
    expect(Math.hypot(last.x - back.x, last.z - back.z)).toBeLessThan(0.05);
    for (let i = 0; i < steps(1); i++) {
      step();
      const now = pose();
      expect(Math.hypot(now.x - last.x, now.z - last.z)).toBeLessThan(0.15);
      last = now;
    }
  });
});

describe('berichten', () => {
  const lead: Climber = { player: 0, body: 1000, had: TOTAL + 1, time: 653, fallen: false };
  const other: Climber = { player: 1, body: 1001, had: 2, time: null, fallen: true };
  const good: ParkourInfo = {
    mode: 'parkour', phase: 'playing', bodyId: 1001, animals: [{ id: 1000, kind: 'frog' }, { id: 1001, kind: 'rabbit-brown' }],
    countdown: 0, time: 70, timeLeft: 25, lastCall: true, climbers: [lead, other],
  };
  const parse = (round: unknown) => parseHostMessage({ type: 'round', round });

  it('laat een goed bericht door, zonder extra velden', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(35);
    expect(parse({ ...good, extra: 1, climbers: [{ ...lead, extra: 1 }, other] })).toEqual({ type: 'round', round: good });
    expect(parse(start(3).info(1))).not.toBeNull();
    expect(parse(begin(3).info(2))).not.toBeNull();
  });

  it.each<[string, object]>([
    ['een fase uit een ander spel', { phase: 'shed' }], ['te lang aftellen', { countdown: PARKOUR_COUNT + 1 }], ['te veel tijd', { timeLeft: PARKOUR_TIME + 1, lastCall: false }],
    ['te veel tijd na de eerste', { timeLeft: PARKOUR_LAST + 1 }], ['een te lange ronde', { time: PARKOUR_TIME + 1 }], ['geen ja of nee', { lastCall: 1 }], ['geen lijst', { climbers: null }],
    ['te veel controlepunten', { climbers: [{ ...lead, had: TOTAL + 2 }] }], ['binnen zonder tijd', { climbers: [{ ...lead, time: null }] }], ['een tijd zonder binnen te zijn', { climbers: [{ ...other, time: 12 }] }],
    ['een onmogelijke tijd', { climbers: [{ ...lead, time: PARKOUR_TIME * 10 + 1 }] }], ['een halve tijd', { climbers: [{ ...lead, time: 1.5 }] }], ['een vreemde val', { climbers: [{ ...other, fallen: 'ja' }] }],
    ['een vreemde speler', { climbers: [{ ...other, player: -1 }] }], ['geen dier', { climbers: [{ ...other, body: null }] }],
  ])('weigert %s', (_, wrong) => expect(parse({ ...good, ...wrong })).toBeNull());

  it('zegt op een telefoon hoever je bent, op welke plaats, en wat er gebeurt', () => {
    const lobby = { players: [{ id: 0 }, { id: 1 }] } as unknown as LobbyState;
    const show = (fields: Partial<ParkourInfo>) => phoneRound({ ...good, ...fields } as RoundInfo, 1, () => 'Pim')!;
    expect(phoneChip(lobby, good, 1)).toMatchObject({ icon: 'cup', text: '2e' });
    expect(show({})).toMatchObject({ timeLeft: 25, hurry: true, sign: { icon: 'flag', text: `2/${TOTAL}` }, call: { text: 'Gevallen!' } });
    expect(show({ climbers: [lead, { ...other, fallen: false }] }).call).toMatchObject({ text: 'Nog 25' });
    expect(show({ bodyId: 1000 })).toMatchObject({ sign: { text: '1:05,3', look: 'good' }, call: null });
  });
});

describe('je beste tijd', () => {
  const store = (value: unknown = undefined) => ({ value, read() { return this.value; }, write(_: string, next: unknown) { this.value = next; } });

  it('blijft alleen staan als hij sneller is, per baan', () => {
    const times = new BestTimes(store());
    expect(times.of('sail')).toBeNull();
    for (const [time, best] of [[700, 700], [800, 700], [650, 650]] as const) {
      times.add('sail', time);
      expect(times.of('sail')).toBe(best);
    }
    expect(times.of('garden')).toBeNull();
  });

  it.each([['tekst'], [[1, 2]], [{ sail: 'snel' }], [{ sail: -4 }], [{ sail: 1.5 }]])('overleeft onzin in de browser: %j', (value) => {
    const times = new BestTimes(store(value));
    expect(times.of('sail')).toBeNull();
    times.add('sail', 612);
    expect(times.of('sail')).toBe(612);
  });

  it('staat er in gewone taal', () => {
    expect([exactClock(653), exactClock(59), exactClock(1200)]).toEqual(['1:05,3', '0:05,9', '2:00,0']);
    expect(recordText(600, 653)).toContain('De vorige was 1:05,3');
    expect(recordText(700, 653)).toContain('blijft 1:05,3');
    expect(recordText(700, null)).toContain('nu je beste tijd');
  });
});
