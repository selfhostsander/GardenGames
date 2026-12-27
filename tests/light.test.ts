import { afterEach, describe, expect, it, vi } from 'vitest';
import { garden } from '../src/maps/garden';
import { mapOf, roundMaps } from '../src/maps/rounds';
import { GuestRoom } from '../src/net/guestRoom';
import { HostRoom } from '../src/net/hostRoom';
import { parseClientMessage, parseHostMessage } from '../src/net/protocol';
import { isControlling, type Channel } from '../src/net/room';
import { COUNT_TIME, END_PAUSE, GRACE, LIGHT_TIME, LightRound, MAX_LAG, RED_TIME, GREEN_TIME, TRACK, isMoving, type LightInfo } from '../src/sim/light';
import type { RoundInfo } from '../src/sim/modes';
import { NO_INPUT, STEP, idle, type PigeonInput } from '../src/sim/pigeon';
import { NO_BODY, ROUND_ANIMALS, type Body } from '../src/sim/round';
import { FULL } from '../src/sim/stamina';
import { runnerNote } from '../src/ui/lightHud';
import { phoneChip, phoneRound } from '../src/ui/phoneRound';
import type { LobbyState } from '../src/sim/lobby';
import { seeded } from './seeded';

const map = roundMaps.light;
const { finish } = map.race;
const FORWARD: PigeonInput = { ...NO_INPUT, yaw: Math.PI / 2, moveX: -1 };
const steps = (time: number) => Math.round(time / STEP);

afterEach(() => vi.restoreAllMocks());

const start = (count = 1, seed = 3) => new LightRound(map, Array.from({ length: count }, (_, id) => ({ id, animal: 'frog' as const })), seeded(seed));
/** Laat de tijd lopen. `act` zegt wat elke speler doet; wie niets doet, staat stil. */
function run(round: LightRound, time: number, act: (player: number) => PigeonInput | null = () => null, players = 1): void {
  for (let i = 0; i < steps(time); i++) {
    for (let id = 0; id < players; id++) round.control(id, act(id) ?? NO_INPUT);
    round.tick();
  }
}
function until(round: LightRound, isDone: (info: LightInfo) => boolean, act?: (player: number) => PigeonInput | null, players = 1): LightInfo {
  for (let i = 0; i < steps(LIGHT_TIME + 20) && !isDone(round.info(0)); i++) run(round, STEP, act, players);
  expect(isDone(round.info(0))).toBe(true);
  return round.info(0);
}
const toPlay = (round: LightRound): LightRound => {
  until(round, ({ phase }) => phase === 'playing');
  return round;
};
const toRed = (round: LightRound, players = 1) => until(round, ({ phase, light }) => phase === 'playing' && light === 'red', undefined, players);
const runnerOf = (round: LightRound, player: number) => round.info(0).runners.find((runner) => runner.player === player)!;
const put = (body: Body, x: number, z = 0) => (body.state = { ...body.state, x, z, vx: 0, vz: 0, vy: 0, y: 0 });

describe('het begin', () => {
  it('zet vijftien dieren achter het hek, met iedereen als zijn eigen dier', () => {
    const round = start(3);
    expect(round.bodies).toHaveLength(ROUND_ANIMALS);
    for (const id of [0, 1, 2]) expect(round.bodyOf(id)!.kind).toBe('frog');
    expect(round.info(0)).toMatchObject({ phase: 'counting', countdown: COUNT_TIME, timeLeft: LIGHT_TIME, light: 'green', winner: null });
    expect(round.info(9).bodyId).toBe(NO_BODY);
  });

  it('houdt iedereen op zijn plek tot het hek zakt', () => {
    const round = start();
    const { x } = round.bodyOf(0)!.state;
    run(round, COUNT_TIME - 0.1, () => ({ ...FORWARD, jump: true }));
    expect(round.phase).toBe('counting');
    expect(round.bodyOf(0)!.state.x).toBe(x);
    run(round, 1.5, () => FORWARD);
    expect(round.phase).toBe('playing');
    expect(round.bodyOf(0)!.state.x).toBeLessThan(x - 1);
    expect(round.map).toBe(map.start.open);
  });
});

describe('het licht', () => {
  it('wisselt steeds, elke keer anders lang, en zegt nooit hoelang nog', () => {
    const round = toPlay(start(1, 8));
    const times = { green: [] as number[], red: [] as number[] };
    let [before, since] = [round.info(0).changes, 0];
    for (let i = 0; i < steps(120); i++) {
      run(round, STEP);
      since += STEP;
      const { light, changes, phase } = round.info(0);
      if (phase !== 'playing' || changes === before) continue;
      times[light === 'red' ? 'green' : 'red'].push(since);
      [before, since] = [changes, 0];
    }
    for (const [light, { min, max }] of [['green', GREEN_TIME], ['red', RED_TIME]] as const) {
      expect(times[light].length).toBeGreaterThan(10);
      expect(Math.min(...times[light])).toBeGreaterThan(min - 0.1);
      expect(Math.max(...times[light])).toBeLessThan(max + 0.1);
      expect(Math.max(...times[light]) - Math.min(...times[light])).toBeGreaterThan(1);
    }
    expect(Object.keys(round.info(0)).sort()).toEqual(['animals', 'bodyId', 'changes', 'countdown', 'light', 'mode', 'phase', 'runners', 'timeLeft', 'winner']);
  });
});

describe('bewegen bij rood', () => {
  it.each<[string, Partial<PigeonInput>]>([
    ['lopen', { moveX: -1 }], ['zachtjes lopen', { moveZ: 0.2 }], ['rennen', { moveX: -1, sprint: true }], ['springen', { jump: true }], ['pikken', { peck: true }], ['een emote', { emote: 2 }],
  ])('%s: je bent af', (_, input) => {
    const round = start();
    toRed(round);
    run(round, GRACE + 0.2);
    expect(runnerOf(round, 0).state).toBe('running');
    run(round, STEP, () => ({ ...NO_INPUT, ...input }));
    expect(runnerOf(round, 0).state).toBe('out');
    expect(round.bodyOf(0)!.dead).toBe(true);
    expect(round.controls(0)).toBe(false);
  });

  it('rondkijken mag', () => {
    const round = start();
    toRed(round);
    let yaw = 0;
    run(round, RED_TIME.min - 0.2, () => ({ ...NO_INPUT, yaw: (yaw += 0.1), sprint: true }));
    expect(runnerOf(round, 0).state).toBe('running');
    expect(isMoving({ ...NO_INPUT, yaw: 2, sprint: true })).toBe(false);
  });

  it('geduwd worden, uitglijden en nog landen telt niet', () => {
    const round = start();
    toRed(round);
    run(round, GRACE + 0.1);
    const body = round.bodyOf(0)!;
    body.state = { ...body.state, y: 0.6, vx: -2.5, vy: 1 };
    const { x } = body.state;
    run(round, 1);
    expect(body.state.x).toBeLessThan(x - 0.1);
    expect(body.state.y).toBe(0);
    expect(runnerOf(round, 0).state).toBe('running');
  });

  it('geeft een korte marge om te stoppen, en daarna niet meer', () => {
    for (const [late, state] of [[GRACE - 0.1, 'running'], [GRACE + 0.1, 'out']] as const) {
      const round = start();
      toRed(round);
      run(round, late, () => FORWARD);
      run(round, 1);
      expect(runnerOf(round, 0).state).toBe(state);
    }
  });

  it('wacht op een gast die het licht nog niet zag, maar niet eindeloos', () => {
    const round = start();
    const { changes } = toRed(round);
    const old = () => ({ ...FORWARD, light: changes - 1 });
    run(round, GRACE + MAX_LAG - 0.1, old);
    expect(runnerOf(round, 0).state).toBe('running');
    run(round, 0.3, old);
    expect(runnerOf(round, 0).state).toBe('out');
  });
});

describe('stamina', () => {
  it('vult bij rood niet bij, en bij groen wel', () => {
    const round = start();
    toRed(round);
    const body = round.bodyOf(0)!;
    body.state = { ...body.state, stamina: { ...body.state.stamina!, left: FULL / 2 } };
    run(round, 1.5);
    expect(body.state.stamina!.left).toBe(FULL / 2);
    until(round, ({ light }) => light === 'green');
    run(round, 1);
    expect(body.state.stamina!.left).toBeGreaterThan(FULL / 2);
  });
});

describe('de finish', () => {
  it('is veilig, ook bij rood, en je kunt de baan niet meer op', () => {
    const round = start(2);
    toRed(round, 2);
    put(round.bodyOf(0)!, finish + 0.2, 5);
    run(round, 0.3, (id) => (id ? null : FORWARD), 2);
    expect(runnerOf(round, 0)).toMatchObject({ state: 'safe', left: 0 });
    run(round, 1.5, (id) => (id ? null : { ...NO_INPUT, yaw: -Math.PI / 2, moveX: 1, jump: true, sprint: true }), 2);
    expect(runnerOf(round, 0).state).toBe('safe');
    expect(round.bodyOf(0)!.state.x).toBeLessThan(finish + 0.1);
    expect(mapOf(round.info(0))).toBe(map.race.home);
    expect(mapOf(round.info(1))).toBe(map.start.open);
  });

  it('telt wie het eerst over de streep is, en van twee tegelijk de voorste', () => {
    const round = toPlay(start(3));
    for (const [id, x] of [[1, 0.01], [2, 0.03], [0, 1.5]] as const) put(round.bodyOf(id)!, finish + x, id * 2 + 2);
    const info = until(round, ({ phase }) => phase === 'over', (id) => (round.info(0).light === 'green' || runnerOf(round, id).state === 'safe' ? FORWARD : null), 3);
    expect(info.runners.slice(0, 3).map(({ player }) => player)).toEqual([1, 2, 0]);
    expect(info.winner).toBe(round.bodyOf(1)!.id);
    expect(info.timeLeft).toBeGreaterThan(100);
  });

  it('zet de rest op volgorde van hoe ver ze kwamen', () => {
    const round = start(4);
    toRed(round, 4);
    for (const [id, x] of [[0, 12], [1, 3], [2, 20], [3, 3]] as const) put(round.bodyOf(id)!, finish + x, id);
    run(round, GRACE + 0.1, undefined, 4);
    run(round, STEP, () => ({ ...NO_INPUT, peck: true }), 4);
    run(round, END_PAUSE + 0.2, undefined, 4);
    const info = round.info(0);
    expect(info).toMatchObject({ phase: 'over', winner: null });
    const own = info.runners.filter(({ player }) => player !== null);
    expect(own.map(({ left }) => left)).toEqual([3, 3, 12, 20]);
    expect(own[3]!.player).toBe(2);
    expect(runnerNote(info, own[0]!)).toBe('af op 3 m');
  });
});

describe('het einde', () => {
  it('stopt na drie minuten, en wie dan nog op de baan is, is af', () => {
    const round = toPlay(start(2));
    run(round, LIGHT_TIME - 0.5, undefined, 2);
    expect(round.phase).toBe('playing');
    run(round, 1, undefined, 2);
    const info = round.info(0);
    expect(info).toMatchObject({ phase: 'over', timeLeft: 0 });
    expect(info.runners.every(({ state }) => state !== 'running')).toBe(true);
    for (const id of [0, 1]) expect(runnerOf(round, id).state).toBe('out');
  });

  it('wacht niet op de AI-dieren als alle spelers klaar zijn', () => {
    const round = start(2);
    toRed(round, 2);
    run(round, GRACE + 0.2, undefined, 2);
    run(round, STEP, () => ({ ...NO_INPUT, jump: true }), 2);
    run(round, END_PAUSE + 0.2, undefined, 2);
    expect(round.info(0)).toMatchObject({ phase: 'over', winner: null });
    expect(round.info(0).runners.some(({ state }) => state === 'running')).toBe(true);
  });

  it('haalt het dier van een vertrekker weg, en gaat door', () => {
    const round = toPlay(start(3));
    const { id } = round.bodyOf(1)!;
    const { version } = round;
    round.leave(1);
    run(round, 0.5, undefined, 3);
    expect(round.version).toBeGreaterThan(version);
    expect(round.phase).toBe('playing');
    expect(round.bodies.map((body) => body.id)).not.toContain(id);
    expect(round.info(0).runners).toHaveLength(ROUND_ANIMALS - 1);
    // Wie binnen was en weggaat, wint niet meer.
    put(round.bodyOf(2)!, finish - 0.1, 5);
    run(round, 0.1);
    expect(runnerOf(round, 2).state).toBe('safe');
    round.leave(2);
    expect(round.info(0).runners[0]!.player).toBeNull();
  });
});

/** Een speler die oplet: hij stopt zoveel seconden na het omslaan, en rent zolang zijn balkje dat toelaat. */
function race(seed: number, reaction: number, patience = Infinity): LightInfo {
  const round = start(1, seed);
  let [seen, since, going] = ['green', 0, 0];
  return until(round, ({ phase }) => phase === 'over', () => {
    const { light } = round.info(0);
    since = light === seen ? 0 : since + STEP;
    if (since >= reaction) [seen, since, going] = [light, 0, 0];
    const goes = seen === 'green' && (going += STEP) < patience;
    const { state } = round.bodyOf(0)!;
    return goes ? { ...FORWARD, sprint: !state.stamina!.tired } : idle(state);
  });
}

describe('de AI-dieren', () => {
  it('halen soms de finish, vallen soms af, en laten een oplettende speler vaak winnen', () => {
    const rounds = Array.from({ length: 30 }, (_, seed) => race(seed + 1, 0.4));
    const ai = rounds.map(({ runners }) => runners.filter(({ player }) => player === null));
    const count = (state: string) => ai.map((all) => all.filter((runner) => runner.state === state).length);
    expect(count('safe').filter((n) => n > 0).length).toBeGreaterThan(8);
    expect(Math.max(...count('safe'))).toBeLessThan(8);
    for (const n of count('out')) expect(n).toBeGreaterThan(1);
    for (const n of count('out')) expect(n).toBeLessThan(14);
    const wins = rounds.filter(({ runners }) => runners[0]!.player === 0).length;
    expect(wins).toBeGreaterThan(18);
    // Wie steeds op tijd stopt, komt altijd aan. Wie te voorzichtig is, wint bijna nooit.
    for (const { runners } of rounds) expect(runners.find(({ player }) => player === 0)!.state).toBe('safe');
    expect(Array.from({ length: 12 }, (_, seed) => race(seed + 1, 0.4, 2.2)).filter(({ runners }) => runners[0]!.player === 0).length).toBeLessThan(6);
  }, 60_000);

  it('gaan niet dwars door het meisje heen', () => {
    const round = toPlay(start(1, 4));
    run(round, 100);
    for (const { state } of round.bodies) expect(Math.hypot(state.x + 33, state.z)).toBeGreaterThan(1.6);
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
  const infoOf = (room: HostRoom | GuestRoom) => room.round as LightInfo;

  async function together(delay: number, seed: number) {
    vi.spyOn(Math, 'random').mockImplementation(seeded(seed));
    const wire = new SlowLine(delay);
    const host = new HostRoom(garden, 'Host', 'frog');
    host.setMode('light');
    const [hostSide, guestSide] = wire.ends();
    host.accept(hostSide);
    let guest: GuestRoom | null = null;
    void GuestRoom.join(guestSide, garden, 'Gast', 'rooster').then((room) => (guest = room));
    const step = (own: () => PigeonInput = () => NO_INPUT, other: () => PigeonInput = () => NO_INPUT) => {
      wire.now += STEP;
      wire.deliver();
      guest?.step(other(), wire.now);
      host.step(own(), wire.now);
    };
    for (let i = 0; i < 100 && !guest; i++) {
      step();
      await Promise.resolve();
    }
    host.setReady(true);
    guest!.setReady(true);
    for (let i = 0; i < steps(8) && !guest!.round; i++) step();
    return { host, guest: guest! as GuestRoom, step };
  }

  /** Rent zodra het groen is en laat na zoveel seconden los als hij rood ziet, met alleen wat hij zelf weet. */
  const player = (room: () => GuestRoom | HostRoom, reaction: number) => {
    let [seen, since] = ['green', 0];
    return (): PigeonInput => {
      const { light, phase } = infoOf(room());
      since = light === seen ? 0 : since + STEP;
      if (since >= reaction) [seen, since] = [light, 0];
      return phase === 'playing' && seen === 'green' ? { ...FORWARD, sprint: !room().stamina?.tired } : NO_INPUT;
    };
  };

  it.each([0, 0.1, 0.2])('is met %s seconden vertraging eerlijk voor wie meteen loslaat, een hele ronde lang', async (delay) => {
    const { host, guest, step } = await together(delay, 21);
    expect(infoOf(guest)).toMatchObject({ mode: 'light', phase: 'counting' });
    expect(isControlling(guest.round, guest.selfId)).toBe(false);
    const [own, other] = [player(() => host, 0.35), player(() => guest, 0.35)];
    for (let i = 0; i < steps(LIGHT_TIME) && infoOf(guest).phase !== 'over'; i++) step(own, other);
    for (const room of [host, guest]) {
      const { phase, runners, winner, changes } = infoOf(room);
      expect(phase).toBe('over');
      expect(changes).toBeGreaterThan(5);
      expect(winner).toBe(runners[0]!.body);
      for (const id of [host.selfId, guest.selfId]) expect(runners.find((runner) => runner.player === id)!.state).toBe('safe');
    }
    expect(infoOf(guest).runners).toEqual(infoOf(host).runners);
    host.backToGarden();
    for (let i = 0; i < 20; i++) step();
    expect([host.round, guest.round, guest.map.id]).toEqual([null, null, 'garden']);
  }, 60_000);

  it.each([0, 0.2])('laat een gast met %s seconden vertraging die doorrent toch af zijn', async (delay) => {
    const { host, guest, step } = await together(delay, 5);
    for (let i = 0; i < steps(30) && infoOf(guest).runners.find((runner) => runner.player === guest.selfId)!.state === 'running'; i++) step(undefined, () => FORWARD);
    expect(infoOf(guest).runners.find((runner) => runner.player === guest.selfId)!.state).toBe('out');
    expect(infoOf(guest).phase).toBe('playing');
    expect(isControlling(guest.round, guest.selfId)).toBe(false);
    guest.leave();
    for (let i = 0; i < 10; i++) step();
    expect(infoOf(host).runners.filter((runner) => runner.player !== null)).toHaveLength(1);
  });

  it('laat het balkje van een gast bij rood niet even oplopen', async () => {
    const { guest, step } = await together(0.1, 7);
    for (let i = 0; i < steps(30) && infoOf(guest).light !== 'red'; i++) step(undefined, () => (infoOf(guest).phase === 'playing' ? { ...FORWARD, sprint: true } : NO_INPUT));
    for (let i = 0; i < 8; i++) step();
    let least = guest.stamina!.left;
    expect(least).toBeLessThan(FULL);
    for (let i = 0; i < steps(1); i++) {
      step();
      expect(guest.stamina!.left).toBeLessThanOrEqual(least);
      least = guest.stamina!.left;
    }
  });
});

describe('berichten', () => {
  const good: LightInfo = {
    mode: 'light', phase: 'playing', bodyId: 1000, animals: [{ id: 1000, kind: 'frog' }, { id: 1001, kind: 'pigeon' }], countdown: 0, timeLeft: 90, light: 'red', changes: 4,
    runners: [{ body: 1001, player: null, state: 'safe', left: 0 }, { body: 1000, player: 0, state: 'running', left: 12.4 }], winner: null,
  };
  const parse = (round: unknown) => parseHostMessage({ type: 'round', round });

  it('laat een goed bericht door, zonder extra velden', () => {
    expect(parse({ ...good, extra: 1 })).toEqual({ type: 'round', round: good });
    expect(parse({ ...good, phase: 'over', winner: 1001 })).not.toBeNull();
    expect(parse(start(2).info(1))).not.toBeNull();
  });

  const [first] = good.runners;
  it.each<[string, object]>([
    ['een onbekend licht', { light: 'oranje' }], ['een fase uit een ander spel', { phase: 'shed' }], ['te veel tijd', { timeLeft: LIGHT_TIME + 1 }], ['te lang aftellen', { countdown: COUNT_TIME + 1 }],
    ['een kapotte teller', { changes: -1 }], ['een vreemde winnaar', { winner: 'ik' }], ['geen lijst', { runners: null }], ['te ver weg', { runners: [{ ...first, left: TRACK + 1 }] }],
    ['een halve afstand', { runners: [{ ...first, left: NaN }] }], ['een vreemde stand', { runners: [{ ...first, state: 'moe' }] }], ['geen dier', { runners: [{ ...first, body: null }] }], ['een vreemde speler', { runners: [{ ...first, player: -2 }] }],
  ])('weigert %s', (_, wrong) => expect(parse({ ...good, ...wrong })).toBeNull());

  it('controleert ook wat een gast stuurt', () => {
    expect(parseClientMessage({ type: 'input', seq: 1, input: { ...NO_INPUT, light: 3 } })).toEqual({ type: 'input', seq: 1, input: { ...NO_INPUT, light: 3 } });
    for (const light of [-1, 1.5, '3', null]) expect(parseClientMessage({ type: 'input', seq: 1, input: { ...NO_INPUT, light } })).toBeNull();
  });

  it('zegt op een telefoon met een teken en een woord welk licht het is, en hoever je nog moet', () => {
    const lobby = { players: [{ id: 0 }] } as unknown as LobbyState;
    const show = (fields: Partial<LightInfo>) => phoneRound({ ...good, ...fields } as RoundInfo, 0, () => 'Pim')!;
    expect(show({})).toMatchObject({ timeLeft: 90, watches: false, sign: { icon: 'hand', text: 'Rood', look: 'bad' }, call: { text: 'Sta stil!' } });
    expect(show({ light: 'green' })).toMatchObject({ sign: { icon: 'run', text: 'Groen', look: 'good' }, call: null });
    expect(phoneChip(lobby, good, 0)).toMatchObject({ icon: 'flag', text: '13 m' });
    const [other, own] = good.runners as [LightInfo['runners'][0], LightInfo['runners'][0]];
    expect(phoneChip(lobby, { ...good, runners: [other, { ...own, state: 'safe', left: 0 }] }, 0)).toMatchObject({ icon: 'cup', text: '2e' });
    const out: LightInfo = { ...good, runners: [other, { ...own, state: 'out' }] };
    expect(phoneChip(lobby, out, 0)).toMatchObject({ icon: 'people', text: '0' });
    expect(phoneRound(out, 0, () => 'Pim')).toMatchObject({ watches: true, sign: { text: 'Rood' }, call: null });
  });
});
