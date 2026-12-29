import { beforeEach, describe, expect, it } from 'vitest';
import { garden, layout } from '../src/maps/garden';
import { hideHouse } from '../src/maps/hideHouse';
import { roundMaps } from '../src/maps/rounds';
import type { Trampoline } from '../src/maps/types';
import { GuestRoom } from '../src/net/guestRoom';
import { HostRoom } from '../src/net/hostRoom';
import { parseHostMessage } from '../src/net/protocol';
import type { Channel } from '../src/net/room';
import { JUMP_HEIGHT, NO_INPUT, PIGEON_RADIUS, STEP, groundHeight, spawnPigeon, stepPigeon, type PigeonInput, type PigeonState } from '../src/sim/pigeon';
import { isOver } from '../src/sim/shape';
import { BOUNCE_LIMIT, SAG_STEPS, apexOf, clothUnder } from '../src/sim/trampoline';
import { Visitors } from '../src/sim/visitors';
import { received, tampered } from './packed';

const spot = garden.trampoline!;
const { sin, cos } = { sin: Math.sin(spot.turn ?? 0), cos: Math.cos(spot.turn ?? 0) };
/** Een plek op de hangmat: zoveel meter langs het doek en zoveel dwars. */
const place = (along: number, across: number) => ({ x: spot.x + along * cos + across * sin, z: spot.z + across * cos - along * sin });
const JUMP: PigeonInput = { ...NO_INPUT, jump: true };
const TOP = spot.low + BOUNCE_LIMIT;

function lying(along = 0, across = 0): PigeonState {
  const { x, z } = place(along, across);
  const y = Math.max(...spot.cloth.filter((c) => isOver(c, x, z, PIGEON_RADIUS * 0.6)).map(({ height }) => height));
  return { ...spawnPigeon(garden, 0), x, z, y };
}

/** Over hoeveel stappen dit dier landt als het niets meer doet. */
function stepsToLanding(state: PigeonState): number {
  let s = state;
  for (let n = 1; n < 90; n++) if ((s = stepPigeon(s, NO_INPUT, garden)).bounce?.sag === 1) return n;
  return Infinity;
}

/** Een speler die steeds zoveel stappen na het landen drukt. Net als in het spel duurt een druk vier stappen. */
class Jumper {
  private left = 4;
  /** Elke landing maar één keer. */
  private waits = true;
  constructor(private readonly late: () => number, private wanted = late()) {}
  input(state: PigeonState, more: Partial<PigeonInput> = {}): PigeonInput {
    const sag = state.bounce?.sag ?? 0;
    if (state.vy > 0) this.waits = true;
    const isMoment = this.waits && (sag ? sag === this.wanted : this.wanted <= 0 && state.vy < 0 && stepsToLanding(state) === 1 - this.wanted);
    if (isMoment) [this.left, this.wanted, this.waits] = [4, this.late(), false];
    return { ...NO_INPUT, ...more, jump: this.left-- > 0 };
  }
}

/** De hoogte van elke sprong, in meters boven het laagste punt van het doek. */
function heights(state: PigeonState, inputOf: (state: PigeonState, i: number) => PigeonInput, seconds: number): number[] {
  const tops: number[] = [];
  for (let i = 0; i < seconds / STEP; i++) {
    const next = stepPigeon(state, inputOf(state, i), garden);
    if (state.vy > 0 && next.vy <= 0) tops.push(apexOf(state) - spot.low);
    state = next;
  }
  return tops;
}
const timed = (late: number, seconds = 20) => {
  const jumper = new Jumper(() => late);
  return heights(lying(), (state) => jumper.input(state), seconds);
};
const last = <T>(list: readonly T[]) => list.at(-1)!;

describe('hoger en hoger op de hangmat', () => {
  it('goed gemikt is elke sprong hoger dan de vorige, en altijd onder het maximum', () => {
    const tops = timed(0);
    expect(tops[0]).toBeCloseTo(JUMP_HEIGHT, 2);
    for (const [i, top] of tops.entries()) if (i) expect(top).toBeGreaterThan(tops[i - 1]!);
    expect(tops[5]).toBeGreaterThan(1.8);
    expect(last(tops)).toBeLessThanOrEqual(BOUNCE_LIMIT);
    expect(last(tops)).toBeGreaterThan(BOUNCE_LIMIT - 0.1);
  });

  it('is ruim: een tiende seconde ernaast maakt niets uit, en bijna twee tienden houdt je hoog', () => {
    for (const late of [-2, -1, 0, 1, 2, 3]) expect(timed(late)).toEqual(timed(0));
    for (const late of [-4, 5]) expect(last(timed(late))).toBeGreaterThan(JUMP_HEIGHT * 1.8);
  });

  it('te vroeg of te laat kom je lager dan de vorige keer', () => {
    for (const wrong of [-8, 7]) {
      let count = 0;
      // Vier keer goed en daarna één keer mis.
      const jumper = new Jumper(() => (++count === 5 ? wrong : 0));
      const tops = heights(lying(), (state) => jumper.input(state), 12);
      expect(tops[5], `${wrong}`).toBeLessThan(tops[4]! * 0.8);
      expect(tops[6]).toBeGreaterThan(tops[5]!);
    }
  });

  it('ingedrukt houden of rammen wint niet', () => {
    expect(Math.max(...heights(lying(), () => JUMP, 20))).toBeLessThan(JUMP_HEIGHT + 0.01);
    for (const every of [5, 6, 8, 10]) {
      const tops = heights(lying(), (_, i) => (i % every < 4 ? JUMP : NO_INPUT), 30);
      expect(Math.max(...tops), `om de ${every}`).toBeLessThan(JUMP_HEIGHT + 0.01);
    }
  });

  it('zonder springen veer je uit en blijf je liggen', () => {
    let state: PigeonState = { ...lying(), y: TOP - 0.01, vy: -0.01 };
    const tops = heights(state, () => NO_INPUT, 8);
    for (const [i, top] of tops.entries()) expect(top).toBeLessThan((i ? tops[i - 1]! : BOUNCE_LIMIT) * 0.5);
    for (let i = 0; i < 8 / STEP; i++) state = stepPigeon(state, NO_INPUT, garden);
    expect(state).toMatchObject({ y: spot.low, vx: 0, vy: 0, vz: 0 });
    expect(state.bounce).toBeUndefined();
  });

  it('laat lopen op het doek en erin springen zoals het was', () => {
    const plain = { ...garden, trampoline: undefined };
    for (const side of [-1, 1]) {
      const { x, z } = place(0.2, side * 0.95);
      const [toX, toZ] = [-side * sin, -side * cos];
      let [a, b]: PigeonState[] = [{ ...spawnPigeon(garden, 0), x, z, y: garden.terrain(x, z) }, { ...spawnPigeon(garden, 0), x, z, y: garden.terrain(x, z) }] as [PigeonState, PigeonState];
      for (let i = 0; i < 150; i++) {
        // Erin springen, even liggen, heen en weer lopen en er weer uit.
        const [moveX, moveZ] = i < 14 ? [toX, toZ] : i < 50 ? [0, 0] : i < 80 ? [cos * 0.6, -sin * 0.6] : i < 100 ? [-cos, sin] : [toX, toZ];
        const input = { ...NO_INPUT, moveX, moveZ, jump: i === 0 };
        [a, b] = [stepPigeon(a!, input, garden), stepPigeon(b!, input, plain)];
        const { bounce: _bounce, ...rest } = a;
        expect(rest).toEqual(b);
      }
    }
  });
});

describe('waar je terechtkomt', () => {
  const zone = (along: number, across: number) => {
    const inside = ({ x, z }: PigeonState) => {
      const [dx, dz] = [x - spot.x, z - spot.z];
      return Math.abs(dx * cos - dz * sin) < along && Math.abs(dx * sin + dz * cos) < across;
    };
    return inside;
  };

  it('stuur je welke kant dan ook, je komt nooit te hoog, ver weg of ergens op', () => {
    const inside = zone(1.35, 0.7);
    for (let way = 0; way < 16; way++) {
      for (const [along, across] of [[0, 0], [0.9, 0.1], [-0.9, -0.1], [1.2, 0]] as const) {
        const jumper = new Jumper(() => 0);
        const [moveX, moveZ] = [Math.sin((way * Math.PI) / 8), Math.cos((way * Math.PI) / 8)];
        let state = lying(along, across);
        for (let i = 0; i < 400; i++) {
          // Eerst een paar keer omhoog, en dan blijven sturen.
          const steers = i > 150;
          const before = state;
          state = stepPigeon(state, jumper.input(state, steers ? { moveX, moveZ, sprint: true } : {}), garden);
          expect(state.y).toBeLessThanOrEqual(TOP + 1e-6);
          expect(state.x).toBeGreaterThanOrEqual(garden.bounds.minX + PIGEON_RADIUS - 1e-9);
          if (!before.bounce?.high) continue;
          expect(inside(state), `richting ${way}`).toBe(true);
          // Landen kan alleen op het doek of op het gras ernaast.
          if (state.vy === 0) expect(clothUnder(spot, state) !== null || Math.abs(state.y - garden.terrain(state.x, state.z)) < 0.01, `${way} op ${state.y}`).toBe(true);
          if (state.vy === 0 && clothUnder(spot, state) === null) break;
        }
        // En je kunt altijd weg.
        const away = Array.from({ length: 8 }, (_, n) => {
          let s = state;
          for (let i = 0; i < 90; i++) s = stepPigeon(s, { ...NO_INPUT, moveX: Math.sin((n * Math.PI) / 4), moveZ: Math.cos((n * Math.PI) / 4) }, garden);
          return Math.hypot(s.x - state.x, s.z - state.z);
        });
        expect(Math.max(...away)).toBeGreaterThan(0.6);
      }
    }
  });

  it('zakt niemand door een naad tussen twee stukken doek', () => {
    for (const seam of [-0.55, -0.25, 0.25, 0.55]) {
      for (const beside of [-0.01, -0.005, 0, 0.005, 0.01]) {
        for (const across of [-0.4, 0, 0.4]) {
          const { x, z } = place(seam + beside, across);
          let state: PigeonState = { ...spawnPigeon(garden, 0), x, z, y: TOP, vy: 0, bounce: { sag: 0, pressed: 60, down: false, rushed: false, from: 0, pushed: 0, high: true } };
          for (let i = 0; i < 200; i++) {
            state = stepPigeon(state, { ...NO_INPUT, jump: state.bounce?.sag === 1 }, garden);
            expect(state.y, `naad ${seam + beside}, dwars ${across}`).toBeGreaterThanOrEqual(spot.low - 1e-6);
          }
        }
      }
    }
  });

  it('kom je door te blijven sturen gewoon van de hangmat af', () => {
    for (const side of [-1, 1]) {
      const jumper = new Jumper(() => 0);
      let state = lying();
      for (let i = 0; i < 600 && groundHeight(state.x, state.z, state.y, garden) > 0.3; i++) {
        state = stepPigeon(state, jumper.input(state, i > 120 ? { moveX: side * sin, moveZ: side * cos } : {}), garden);
      }
      expect(groundHeight(state.x, state.z, state.y, garden)).toBeLessThan(0.3);
    }
  });
});

describe('samen op het doek', () => {
  const party = (count: number) => {
    const visitors = new Visitors(garden);
    for (let id = 0; id < count; id++) visitors.add(id);
    return visitors;
  };
  const put = (visitors: Visitors, id: number, state: PigeonState) => void (visitors.get(id).state = state);

  it('wie landt, lanceert wie er stilstaat, zodra het doek terugveert', () => {
    const visitors = party(3);
    put(visitors, 0, { ...lying(0.3), y: spot.low + 1.5, vy: -0.01 });
    put(visitors, 1, lying(-0.3));
    put(visitors, 2, { ...lying(), ...place(0, 1.1), y: 0 });
    let [landed, launched, top] = [0, 0, 0];
    for (let i = 1; i < 60; i++) {
      for (const id of [0, 1, 2]) visitors.control(id, NO_INPUT);
      const [lander, other, beside] = visitors.all.map(({ state }) => state);
      if (!landed && lander!.bounce?.sag) landed = i;
      if (!launched && other!.vy > 0) launched = i;
      top = Math.max(top, other!.y);
      expect(beside!.vy).toBe(0);
    }
    // Wie na de lander aan de beurt is, zet in diezelfde stap al de eerste.
    expect(launched - landed).toBe(SAG_STEPS - 1);
    expect(top - spot.low).toBeGreaterThan(1.1);
  });

  it('samen landen brengt je sneller hoog, maar nooit boven het maximum', () => {
    const visitors = party(2);
    put(visitors, 0, lying(0.3));
    put(visitors, 1, lying(-0.3));
    const jumpers = [new Jumper(() => 0), new Jumper(() => 0)];
    const tops: number[] = [];
    for (let i = 0; i < 600; i++) {
      for (const id of [0, 1]) {
        const before = visitors.get(id).state;
        visitors.control(id, jumpers[id]!.input(before));
        const { state } = visitors.get(id);
        expect(state.y).toBeLessThanOrEqual(TOP + 1e-6);
        if (id === 0 && before.vy > 0 && state.vy <= 0) tops.push(apexOf(before) - spot.low);
      }
    }
    const alone = timed(0);
    expect(tops[2]).toBeGreaterThan(alone[2]! + 0.1);
  });

  it('komt ook weer tot rust als niemand springt', () => {
    const visitors = party(3);
    put(visitors, 0, { ...lying(0.3), y: TOP, vy: -0.01 });
    put(visitors, 1, lying(-0.3));
    put(visitors, 2, lying(0));
    for (let i = 0; i < 20 / STEP; i++) for (const id of [0, 1, 2]) visitors.control(id, NO_INPUT);
    for (const { state } of visitors.all) {
      expect(state.vy).toBe(0);
      expect(state.bounce).toBeUndefined();
    }
  });

  it('onthoudt de hoogste sprong, ook als iedereen opnieuw begint, en telt een gewone sprong niet', () => {
    const visitors = party(2);
    put(visitors, 1, lying());
    visitors.control(1, JUMP);
    for (let i = 0; i < 40; i++) visitors.control(1, NO_INPUT);
    expect(visitors.jumps.highest).toBeNull();
    const jumper = new Jumper(() => 0);
    put(visitors, 1, lying());
    let best = 0;
    for (let i = 0; i < 200; i++) {
      visitors.control(1, jumper.input(visitors.get(1).state));
      best = Math.max(best, visitors.get(1).state.y);
    }
    expect(visitors.jumps.highest!.id).toBe(1);
    expect(visitors.jumps.highest!.height).toBeCloseTo(best, 1);
    const { highest } = visitors.jumps;
    visitors.reset();
    expect(visitors.jumps.highest).toBe(highest);
  });
});

/** Een lijn met vertraging, in seconden. */
class Line implements Channel {
  static time = 0;
  static all: Line[] = [];
  onMessage: ((message: unknown) => void) | null = null;
  onClose: (() => void) | null = null;
  other!: Line;
  readonly inbox: { at: number; message: unknown }[] = [];
  readonly sent: unknown[] = [];
  constructor(readonly delay: number) {
    Line.all.push(this);
  }
  static pair(delay: number): [Line, Line] {
    const [a, b] = [new Line(delay), new Line(delay)];
    [a.other, b.other] = [b, a];
    return [a, b];
  }
  send(message: unknown): void {
    this.sent.push(message);
    this.other.inbox.push({ at: Line.time + this.delay, message: JSON.parse(JSON.stringify(message)) });
  }
  close(): void {}
  static deliver(): void {
    for (const line of Line.all) while (line.inbox[0] && line.inbox[0].at <= Line.time + 1e-9) line.onMessage?.(line.inbox.shift()!.message);
  }
}

beforeEach(() => {
  Line.time = 0;
  Line.all = [];
});

async function visit(host: HostRoom, name: string, delay: number): Promise<{ guest: GuestRoom; hostSide: Line }> {
  const [hostSide, guestSide] = Line.pair(delay);
  host.accept(hostSide);
  const joining = GuestRoom.join(guestSide, garden, name);
  for (let i = 0; i < 20; i++) {
    Line.time += STEP;
    Line.deliver();
  }
  return { guest: await joining, hostSide };
}

type Inside = { visitors: Visitors; current: PigeonState; previous: PigeonState; offsetY: number };
const inside = (room: HostRoom | GuestRoom) => room as unknown as Inside;
/** Zet het dier van een gast neer, bij allebei. */
function place2(host: HostRoom, guest: GuestRoom, state: PigeonState): void {
  inside(host).visitors.get(guest.selfId).state = state;
  inside(guest).current = inside(guest).previous = state;
}
function tick(rooms: readonly [HostRoom | GuestRoom, PigeonInput][]): void {
  Line.time += STEP;
  for (const [room, input] of rooms) room.step(input, Line.time);
  Line.deliver();
}

describe('host en gast', () => {
  it.each([0, 0.05, 0.15, 0.3])('rekenen precies hetzelfde, met %f seconden vertraging', async (delay) => {
    const host = new HostRoom(garden, 'Host');
    const { guest } = await visit(host, 'Gast', delay);
    for (let i = 0; i < 40; i++) tick([[host, NO_INPUT], [guest, NO_INPUT]]);
    place2(host, guest, lying());
    const jumper = new Jumper(() => 1);
    let worst = 0;
    for (let i = 0; i < 400; i++) {
      tick([[host, NO_INPUT], [guest, jumper.input(inside(guest).current)]]);
      if (i > 30) worst = Math.max(worst, Math.abs(inside(guest).offsetY));
    }
    expect(inside(guest).current.y - spot.low, 'springt').toBeGreaterThanOrEqual(-1e-3);
    expect(host.highest!.height - spot.low).toBeGreaterThan(1.8);
    expect(guest.highest).toEqual(host.highest);
    // Alleen de afronding van het netwerk.
    expect(worst).toBeLessThan(0.002);
  });

  it.each([0.02, 0.05, 0.06])('een gast die gelanceerd wordt, gaat zonder schok omhoog, met %f seconden vertraging', async (delay) => {
    const host = new HostRoom(garden, 'Host');
    const { guest } = await visit(host, 'Gast', delay);
    for (let i = 0; i < 40; i++) tick([[host, NO_INPUT], [guest, NO_INPUT]]);
    place2(host, guest, lying(-0.3));
    for (let i = 0; i < 30; i++) tick([[host, NO_INPUT], [guest, NO_INPUT]]);
    inside(host).visitors.get(0).state = { ...lying(0.3), y: spot.low + 1.6, vy: -0.01 };
    let [worst, top] = [0, 0];
    for (let i = 0; i < 45; i++) {
      tick([[host, NO_INPUT], [guest, NO_INPUT]]);
      worst = Math.max(worst, Math.abs(inside(guest).offsetY));
      top = Math.max(top, inside(guest).current.y - spot.low);
    }
    expect(top).toBeGreaterThan(1.2);
    expect(worst).toBeLessThan(0.002);
  });

  it('met een trage lijn komt de lancering iets later, maar gaat hij ook vloeiend omhoog', async () => {
    const host = new HostRoom(garden, 'Host');
    const { guest } = await visit(host, 'Gast', 0.15);
    for (let i = 0; i < 40; i++) tick([[host, NO_INPUT], [guest, NO_INPUT]]);
    place2(host, guest, lying(-0.3));
    for (let i = 0; i < 30; i++) tick([[host, NO_INPUT], [guest, NO_INPUT]]);
    inside(host).visitors.get(0).state = { ...lying(0.3), y: spot.low + 1.6, vy: -0.01 };
    const seen: number[] = [];
    for (let i = 0; i < 45; i++) {
      tick([[host, NO_INPUT], [guest, NO_INPUT]]);
      seen.push(guest.poses(Line.time, 1).find(({ id }) => id === guest.selfId)!.y);
    }
    const top = seen.indexOf(Math.max(...seen));
    expect(seen[top]! - spot.low).toBeGreaterThan(1.1);
    for (let i = 1; i <= top; i++) {
      expect(seen[i]! - seen[i - 1]!).toBeGreaterThan(-0.02);
      expect(seen[i]! - seen[i - 1]!).toBeLessThan(0.36);
    }
  });

  it('een record gaat alleen op pad als het verandert, en wie later komt ziet het ook', async () => {
    const host = new HostRoom(garden, 'Host');
    const { guest, hostSide } = await visit(host, 'Gast', 0);
    for (let i = 0; i < 40; i++) tick([[host, NO_INPUT], [guest, NO_INPUT]]);
    const news = () => hostSide.sent.filter((message) => (message as { type: string }).type === 'highest');
    expect(news()).toEqual([]);
    place2(host, guest, lying());
    const jumper = new Jumper(() => 0);
    for (let i = 0; i < 160; i++) tick([[host, NO_INPUT], [guest, jumper.input(inside(guest).current)]]);
    const count = news().length;
    expect(count).toBeGreaterThan(1);
    expect(count).toBeLessThan(8);
    for (let i = 0; i < 300; i++) tick([[host, NO_INPUT], [guest, NO_INPUT]]);
    expect(news().length).toBeLessThanOrEqual(count + 1);
    expect(host.highest!.name).toBe('Gast');
    const { guest: late } = await visit(host, 'Laat', 0);
    expect(late.highest).toEqual(host.highest);
  });
});

describe('in een ronde', () => {
  it('is de hangmat gewoon een hangmat', () => {
    for (const map of [hideHouse, ...Object.values(roundMaps)]) expect(map.trampoline, map.id).toBeUndefined();
    let state: PigeonState = { ...lying(), y: spot.low + 2, vy: 0 };
    for (let i = 0; i < 60; i++) {
      state = stepPigeon(state, NO_INPUT, hideHouse);
      expect(state).not.toHaveProperty('bounce');
      if (state.vy === 0) expect(state.y).toBe(spot.low);
    }
    expect(state.vy).toBe(0);
  });
});

describe('berichten', () => {
  const positions = (bounce: unknown) => parseHostMessage(tampered(lying(), { bounce }));
  const good = { sag: 3, pressed: 2, down: true, rushed: false, from: 1.2, pushed: 0, high: false };

  it('laat een goede sprong door, zonder extra velden', () => {
    const state = { ...lying(), bounce: good };
    expect(positions({ ...good, meer: 1 })).toMatchObject({ pigeons: [received(state)] });
    expect(received(state)!.bounce).toEqual(good);
    expect(parseHostMessage({ type: 'highest', highest: { name: 'Sam', height: 2.4, meer: 1 } })).toEqual({ type: 'highest', highest: { name: 'Sam', height: 2.4 } });
  });

  it('keurt onzin af', () => {
    for (const wrong of [null, 'x', {}, { ...good, sag: SAG_STEPS + 1 }, { ...good, sag: 1.5 }, { ...good, pressed: -1 }, { ...good, from: 900 }, { ...good, from: NaN }, { ...good, pushed: '1' }, { ...good, high: 1 }, { ...good, down: undefined }]) {
      expect(positions(wrong), JSON.stringify(wrong)).toBeNull();
    }
    for (const wrong of [null, undefined, {}, { name: 'Sam' }, { name: 3, height: 1 }, { name: 'Sam', height: 0 }, { name: 'Sam', height: -1 }, { name: 'Sam', height: 1e9 }, { name: 'Sam', height: Infinity }, { name: 'x'.repeat(201), height: 1 }]) {
      expect(parseHostMessage({ type: 'highest', highest: wrong }), JSON.stringify(wrong)).toBeNull();
    }
  });
});

describe('de andere stand van de hangmat', () => {
  it('werkt hoe hij ook gedraaid is', () => {
    const flat = { ...garden, terrain: () => 0, colliders: [] };
    for (const turn of [0, Math.PI / 2, 1]) {
      const cloth = [{ kind: 'box', x: 0, z: 0, halfW: 1.25, halfD: 0.4, height: 0.62, base: 0.58, turn, cloth: true }] as const;
      const map = { ...flat, bounds: { minX: -9, maxX: 9, minZ: -9, maxZ: 9 }, colliders: cloth, trampoline: { x: 0, z: 0, turn, low: 0.62, cloth } satisfies Trampoline };
      let state: PigeonState = { ...lying(), x: 0, z: 0, y: 2.5, vy: 0, bounce: { ...{ sag: 0, pressed: 60, down: false, rushed: false, from: 0, pushed: 0 }, high: true } };
      // Dwars op het doek naar buiten sturen: net ernaast.
      for (let i = 0; i < 90; i++) state = stepPigeon(state, { ...NO_INPUT, moveX: Math.sin(turn), moveZ: Math.cos(turn), jump: i % 40 < 4 }, map);
      expect(Math.hypot(state.x, state.z)).toBeGreaterThan(0.5);
    }
  });
});

it('staat op dezelfde plek als de hangmat', () => {
  expect(spot).toMatchObject({ x: layout.hammock.x, z: layout.hammock.z });
});
