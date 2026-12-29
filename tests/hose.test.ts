import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { garden } from '../src/maps/garden';
import { hideHouse } from '../src/maps/hideHouse';
import { layout } from '../src/maps/layout';
import { GuestRoom } from '../src/net/guestRoom';
import { HostRoom } from '../src/net/hostRoom';
import { packPigeon, parseHostMessage } from '../src/net/protocol';
import type { Channel } from '../src/net/room';
import { AWAY_TIME, BALL_RADIUS, isInPlay, isStill } from '../src/sim/football';
import { HIT_PAUSE, LONGEST_FLIGHT, SPRAY_TIME, Spray, TAP_PAUSE, Tap, drift } from '../src/sim/hose';
import { nearestInteractable } from '../src/sim/interact';
import { NO_INPUT, PIGEON_RADIUS, RUN_SPEED, STEP, resolveCollisions, spawnPigeon, stepPigeon, type PigeonInput, type PigeonState } from '../src/sim/pigeon';
import { isOver } from '../src/sim/shape';
import { BOUNCE_LIMIT, clothUnder } from '../src/sim/trampoline';
import { SAFE_TIME, Visitors } from '../src/sim/visitors';
import { SLIP_TIME, WET_TIME, gripOf, shakeOff, soak, soaked } from '../src/sim/wet';
import { received, tampered } from './packed';

const steps = (seconds: number) => Math.round(seconds / STEP);
const peck: PigeonInput = { ...NO_INPUT, peck: true };
const AT_TAP = { x: layout.tap.x, z: layout.tap.z + layout.tap.away };
const FULL = { time: 0, until: SPRAY_TIME };
const SEEDS = Array.from({ length: 25 }, (_, i) => i * 7919 + 3);

/** Een tuin met deze spelers, van wie de eerste bij de kraan staat. */
function party(count: number, random = () => 0.37) {
  const visitors = new Visitors(garden);
  for (let id = 0; id < count; id++) visitors.add(id);
  for (let i = 0; i <= steps(SAFE_TIME); i++) visitors.tick();
  const tap = new Tap(garden, random);
  const put = (id: number, x: number, z: number) => {
    const visitor = visitors.get(id);
    visitor.state = { ...visitor.state, x, z, y: garden.terrain(x, z), vx: 0, vz: 0, yaw: 0 };
  };
  put(0, AT_TAP.x, AT_TAP.z);
  tap.step(visitors.all);
  /** Eén stap, met een pik van speler 0 als `pecks` waar is. */
  const step = (pecks = false) => {
    visitors.control(0, pecks ? peck : NO_INPUT);
    visitors.tick();
    return tap.step(visitors.all, visitors.football);
  };
  const run = (seconds: number) => {
    for (let i = 0; i < steps(seconds); i++) step();
  };
  return { visitors, tap, put, step, run };
}

describe('de kraan', () => {
  it('spuit zeven seconden, stopt vanzelf en doet het daarna even niet', () => {
    const { tap, step, run } = party(1);
    expect(tap.spray).toBeNull();
    expect(step(true)).toBe(true);
    let flows = 0;
    while (tap.spray) {
      if (tap.spray.pressure(tap.spray.time) > 0) flows++;
      expect(step()).toBe(false);
    }
    expect(flows * STEP).toBeCloseTo(SPRAY_TIME, 0);
    // Nu is hij leeg, maar nog niet klaar voor een nieuwe keer.
    expect(step(true)).toBe(false);
    expect(tap.spray).toBeNull();
    run(TAP_PAUSE);
    expect(step(true)).toBe(true);
    expect(tap.spray).not.toBeNull();
  });

  it('gaat dicht als je nog eens pikt, maar niet meteen na de eerste keer', () => {
    const { tap, step, run } = party(1);
    step(true);
    run(0.4);
    expect(step(true)).toBe(false);
    expect(tap.spray!.until).toBe(SPRAY_TIME);
    run(1);
    expect(step(true)).toBe(true);
    expect(tap.spray!.until).toBeLessThan(2.5);
    run(0.5);
    expect(tap.spray?.pressure(tap.spray.time) ?? 0).toBe(0);
    run(LONGEST_FLIGHT);
    expect(tap.spray).toBeNull();
    expect(step(true)).toBe(false);
  });

  it('gaat alleen aan door een pik bij de kraan', () => {
    const { tap, step, put } = party(1);
    put(0, 2.6, -2.4);
    expect(step(true)).toBe(false);
    expect(tap.spray).toBeNull();
  });

  it('kun je bereiken, en hoort bij geen enkele ronde', () => {
    const at = resolveCollisions(AT_TAP.x, AT_TAP.z, PIGEON_RADIUS, garden);
    expect(nearestInteractable(garden, at.x, at.z)?.id).toBe('tap');
    expect(hideHouse.interactables).toEqual([]);
  });
});

describe('de straal', () => {
  it('is op elke computer hetzelfde, ook voor wie halverwege binnenkomt', () => {
    const first = new Spray(garden, { seed: 12345, ...FULL });
    for (let i = 0; i < steps(3); i++) first.step();
    const late = new Spray(garden, JSON.parse(JSON.stringify(first.info)));
    for (let i = 0; i < steps(2); i++) {
      first.step();
      late.step();
      expect([...late.jet()]).toEqual([...first.jet()]);
      expect(late.nozzle(late.time)).toEqual(first.nozzle(first.time));
    }
    expect([...new Spray(garden, { seed: 54321, ...FULL }).jet(4)]).not.toEqual([...first.jet(4)]);
  });

  it('verspringt niet als hij eerder dichtgaat', () => {
    const [long, short] = [FULL, { ...FULL, until: 4 }].map((info) => new Spray(garden, { seed: 9, ...info }));
    for (let i = 5; i * STEP < 3.5; i++) expect(short!.parcel(i)).toEqual(long!.parcel(i));
  });

  it('komt nergens doorheen', () => {
    for (const seed of SEEDS) {
      const spray = new Spray(garden, { seed, ...FULL });
      for (let i = 0; i * STEP < SPRAY_TIME; i += 3) {
        const parcel = spray.parcel(i);
        if (!parcel) continue;
        for (let age = 0; age < parcel.life - 0.02; age += 0.02) {
          const at = drift(parcel, { x: parcel.vx, y: parcel.vy, z: parcel.vz }, age);
          for (const c of garden.colliders) {
            const inside = c.kind === 'circle' && Math.hypot(at.x - c.x, at.z - c.z) < c.r - 0.05 && at.y < c.height - 0.05 && at.y > (c.base ?? 0) + 0.05;
            if (inside) expect.fail(`${seed}: ${JSON.stringify(at)}`);
          }
        }
      }
    }
  });

  it('zegt waar hij duwt, ook voor een bal', () => {
    const spray = new Spray(garden, { seed: 77, ...FULL });
    const drop = [...spray.jet(4)].filter(Boolean)[8]!;
    const push = spray.pushAt({ x: drop.at.x, y: drop.at.y - 0.1, z: drop.at.z }, 0.1, 0.2, 4)!;
    expect(Math.hypot(push.x, push.z)).toBeCloseTo(1, 5);
    expect(push.strength).toBeGreaterThan(0.3);
    expect(push.strength).toBeLessThanOrEqual(1);
    expect(spray.pushAt({ x: -5, y: 0, z: 4 }, 0.1, 0.2, 4)).toBeNull();
    expect(spray.pushAt({ x: drop.at.x, y: drop.at.y + 1, z: drop.at.z }, 0.1, 0.2, 4)).toBeNull();
  });
});

describe('nat worden', () => {
  /** Zet speler 1 op een plek waar de straal straks komt, en wacht tot het raak is. */
  function soakSomeone() {
    const made = party(2);
    const { tap, step, put, visitors } = made;
    step(true);
    const spot = () => [...tap.spray!.jet()].find((drop) => drop && drop.at.y < 0.35);
    while (!spot()) step();
    const { at } = spot()!;
    put(1, at.x, at.z);
    step();
    return { ...made, victim: () => visitors.get(1).state };
  }

  it('wie geraakt wordt, glijdt weg met de straal mee en is een poos nat', () => {
    const { victim, visitors, tap } = soakSomeone();
    expect(victim().wet).toBe(WET_TIME);
    const from = victim();
    const push = Math.hypot(from.vx, from.vz);
    expect(push).toBeGreaterThan(1.5);
    expect(push).toBeLessThanOrEqual(RUN_SPEED);
    tap.reset();
    for (let i = 0; i < steps(SLIP_TIME + 0.5); i++) visitors.control(1, NO_INPUT);
    const slid = Math.hypot(victim().x - from.x, victim().z - from.z);
    expect(slid).toBeGreaterThan(0.3);
    expect(slid).toBeLessThan(2);
    for (let i = 0; i < steps(WET_TIME); i++) visitors.control(1, NO_INPUT);
    expect(victim()).not.toHaveProperty('wet');
  });

  it('daarna laat de straal je even met rust', () => {
    const { victim, visitors, tap, put } = soakSomeone();
    for (let time = STEP; time < HIT_PAUSE - 0.1 && tap.spray; time += STEP) {
      visitors.control(1, NO_INPUT);
      const drop = [...tap.spray.jet()].find((one) => one && one.at.y < 0.3);
      if (drop) put(1, drop.at.x, drop.at.z);
      tap.step(visitors.all);
      expect(victim().wet).toBeLessThan(WET_TIME);
    }
  });

  it('raakt iedereen, ook bij Start en ook wie net binnen is', () => {
    const { visitors, tap, step, put } = party(2);
    const { x, z } = layout.bowls.start;
    visitors.get(1).safeLeft = SAFE_TIME;
    // Steeds opnieuw aan, tot de straal een keer langs Start komt.
    for (let i = 0; i < 9000 && !visitors.get(1).state.wet; i++) {
      put(0, AT_TAP.x, AT_TAP.z);
      put(1, x - 0.5, z + 0.2);
      visitors.get(1).safeLeft = SAFE_TIME;
      step(!tap.spray);
    }
    expect(visitors.get(1).state.wet).toBeGreaterThan(0);
  });

  it('je houdt wat controle, en de grip komt terug', () => {
    expect(gripOf(WET_TIME)).toBeLessThan(0.3);
    expect(gripOf(WET_TIME - SLIP_TIME)).toBe(1);
    const lawn = { ...spawnPigeon(garden, 0), x: 1, z: -1, y: garden.terrain(1, -1) };
    const slide = (input: PigeonInput) => {
      let state = soak(lawn, { x: 1, z: 0, strength: 1 });
      for (let i = 0; i < steps(SLIP_TIME); i++) state = stepPigeon(state, input, garden);
      return state;
    };
    expect(slide({ ...NO_INPUT, moveZ: 1 }).z).not.toBeCloseTo(slide(NO_INPUT).z, 1);
  });

  it('glijden gaat nooit door een ding heen of de tuin uit', () => {
    const { minX, maxX, minZ, maxZ } = garden.bounds;
    let tried = 0;
    /** Hoe ver je hier in een seconde komt, in de beste van acht richtingen. */
    const freedom = (from: PigeonState) => Math.max(...Array.from({ length: 8 }, (_, i) => {
      let walked = from;
      for (let j = 0; j < steps(1); j++) walked = stepPigeon(walked, { ...NO_INPUT, moveX: Math.cos(i * 0.785), moveZ: Math.sin(i * 0.785) }, garden);
      return Math.hypot(walked.x - from.x, walked.z - from.z);
    }));
    for (const c of garden.colliders.filter(({ base = 0, height }) => base < 0.2 && height > 0.2)) {
      for (let turn = 0; turn < 8; turn++) {
        const [dx, dz] = [Math.cos((turn / 8) * Math.PI * 2), Math.sin((turn / 8) * Math.PI * 2)];
        const far = (c.kind === 'circle' ? c.r : Math.hypot(c.halfW, c.halfD)) + 0.4;
        const spot = resolveCollisions(c.x - dx * far, c.z - dz * far, PIGEON_RADIUS, garden);
        const inside = (x: number, z: number, y: number) => garden.colliders.find((k) => k.height > y + 0.02 && (k.base ?? 0) < y + 0.2 && isOver(k, x, z, 0));
        const free = resolveCollisions(spot.x, spot.z, PIGEON_RADIUS, garden);
        // Begin alleen op een plek waar je echt kunt staan.
        if (inside(spot.x, spot.z, garden.terrain(spot.x, spot.z)) || spot.x < minX || spot.x > maxX || spot.z < minZ || spot.z > maxZ || Math.hypot(free.x - spot.x, free.z - spot.z) > 0.001) continue;
        const stands = { ...spawnPigeon(garden, 0), ...spot, y: garden.terrain(spot.x, spot.z) };
        if (freedom(stands) < 0.4) continue;
        let state = soak(stands, { x: dx, z: dz, strength: 1 });
        for (let i = 0; i < steps(1.2); i++) {
          const before = state;
          state = stepPigeon(state, NO_INPUT, garden);
          tried++;
          expect(Math.hypot(state.x - before.x, state.z - before.z)).toBeLessThan(PIGEON_RADIUS);
          expect(state.x > minX && state.x < maxX && state.z > minZ && state.z < maxZ).toBe(true);
          const stuck = inside(state.x, state.z, state.y);
          if (stuck) expect.fail(`in ${JSON.stringify(stuck)} op ${state.x.toFixed(2)}, ${state.z.toFixed(2)}`);
        }
        // Er is altijd een kant op waar je gewoon weer weg kunt.
        expect(freedom(state), `vast op ${state.x.toFixed(2)}, ${state.z.toFixed(2)}`).toBeGreaterThan(0.4);
      }
    }
    expect(tried).toBeGreaterThan(5000);
  });

  it('schudt zich aan het eind droog', () => {
    expect([shakeOff(0), shakeOff(3)]).toEqual([0, 0]);
    expect(shakeOff(0.5)).toBeGreaterThan(0.5);
    expect([soaked(0), soaked(4)]).toEqual([0, 1]);
  });
});

describe('de bal in de straal', () => {
  it('spoelt een eind weg en gaat nooit harder dan het water', () => {
    let moved = 0;
    for (const seed of SEEDS) {
      const { visitors, tap, step } = party(1, () => seed / 2 ** 31);
      step(true);
      // Leg de bal waar de straal over een seconde neerkomt.
      const land = tap.spray!.parcel(45)!;
      const { x, z } = drift(land, { x: land.vx, y: land.vy, z: land.vz }, land.life);
      if (!land.onGrass) continue;
      visitors.football.ball = { ...visitors.football.ball, x, z, y: garden.terrain(x, z) };
      let far = 0;
      while (tap.spray) {
        step();
        const { ball } = visitors.football;
        far = Math.max(far, Math.hypot(ball.x - x, ball.z - z));
        expect(Math.hypot(ball.vx, ball.vz)).toBeLessThan(4.5);
      }
      if (far > 0.4) moved++;
    }
    expect(moved).toBeGreaterThan(10);
  });

  it('raakt nooit kwijt of vast: na de straal ligt hij weer op het veldje', { timeout: 60_000 }, () => {
    const { minX, maxX, minZ, maxZ } = garden.bounds;
    const spots = [[-0.85, -1.15], [1.2, -1.1], [-2.8, -1.1], [-1.95, 1.4], [3.2, -1.2], [2.4, -3.2], [-4.9, -1.4], [1.7, 0.1]] as const;
    SEEDS.slice(0, 16).forEach((seed, i) => {
      const { visitors, tap, step } = party(1, () => seed / 2 ** 31);
      const { football } = visitors;
      const [x, z] = spots[i % spots.length]!;
      football.ball = { ...football.ball, x, z, y: garden.terrain(x, z) };
      step(true);
      const settled = () => !tap.spray && isStill(football.ball) && isInPlay(football.ball);
      let left = steps(SPRAY_TIME + LONGEST_FLIGHT + AWAY_TIME + 30);
      for (; left > 0 && !settled(); left--) {
        step();
        const { ball } = football;
        expect(ball.x > minX && ball.x < maxX && ball.z > minZ && ball.z < maxZ && ball.y < 3 && ball.y > garden.terrain(ball.x, ball.z) - BALL_RADIUS).toBe(true);
      }
      expect(left, `bal vanaf ${x}, ${z}`).toBeGreaterThan(0);
    });
  });
});

describe('nat op de hangmat', () => {
  const spot = garden.trampoline!;

  it('spoelt je hooguit naast het doek, nooit over de schutting, en je kunt altijd weg', { timeout: 60_000 }, () => {
    let besides = 0;
    for (let way = 0; way < 16; way++) {
      for (let moment = 0; moment < 30; moment += 3) {
        const [x, z] = [Math.sin((way * Math.PI) / 8), Math.cos((way * Math.PI) / 8)];
        let state: PigeonState = { ...spawnPigeon(garden, 0), x: spot.x, z: spot.z, y: spot.low + 1.9, bounce: { sag: 0, pressed: 60, down: false, rushed: false, from: 0, pushed: 0, high: true } };
        for (let i = 0; i < 240; i++) {
          if (i === 20 + moment) state = soak(state, { x, z, strength: 1 });
          state = stepPigeon(state, { ...NO_INPUT, jump: state.bounce?.sag === 1 }, garden);
          expect(state.y).toBeLessThanOrEqual(spot.low + BOUNCE_LIMIT + 1e-6);
          expect(state.x > garden.bounds.minX && state.z > garden.bounds.minZ).toBe(true);
          if (state.vy === 0) expect(clothUnder(spot, state) !== null || Math.abs(state.y - garden.terrain(state.x, state.z)) < 0.01, `kant ${way}, moment ${moment}, hoogte ${state.y}`).toBe(true);
        }
        if (clothUnder(spot, state) === null) besides++;
        const away = Array.from({ length: 8 }, (_, n) => {
          let s = state;
          for (let i = 0; i < 90; i++) s = stepPigeon(s, { ...NO_INPUT, moveX: Math.sin((n * Math.PI) / 4), moveZ: Math.cos((n * Math.PI) / 4) }, garden);
          return Math.hypot(s.x - state.x, s.z - state.z);
        });
        expect(Math.max(...away)).toBeGreaterThan(0.6);
      }
    }
    expect(besides, 'soms val je ernaast').toBeGreaterThan(0);
  });
});

describe('over het netwerk', () => {
  /** Een lijn met vertraging. */
  class Line implements Channel {
    static time = 0;
    static delay = 0;
    onMessage: ((message: unknown) => void) | null = null;
    onClose: (() => void) | null = null;
    other!: Line;
    readonly inbox: { at: number; message: unknown }[] = [];
    send(message: unknown): void {
      this.other.inbox.push({ at: Line.time + Line.delay, message: JSON.parse(JSON.stringify(message)) });
    }
    close(): void {}
    deliver(): void {
      while (this.inbox[0] && this.inbox[0].at <= Line.time + 1e-9) this.onMessage?.(this.inbox.shift()!.message);
    }
  }
  let lines: Line[] = [];
  beforeEach(() => {
    lines = [];
    [Line.time, Line.delay] = [0, 0];
  });
  afterEach(() => void vi.restoreAllMocks());

  async function join(host: HostRoom, name: string): Promise<GuestRoom> {
    const [a, b] = [new Line(), new Line()];
    [a.other, b.other] = [b, a];
    lines.push(a, b);
    host.accept(a);
    const joining = GuestRoom.join(b, garden, name);
    const { delay } = Line;
    Line.delay = 0;
    b.other.inbox.forEach((one) => (one.at = 0));
    a.deliver();
    b.deliver();
    Line.delay = delay;
    return joining;
  }
  function run(seconds: number, players: [HostRoom | GuestRoom, PigeonInput][], each = () => {}): void {
    for (let i = 0; i < steps(seconds); i++) {
      Line.time += STEP;
      for (const [room, input] of players) room.step(input, Line.time);
      for (const line of lines) line.deliver();
      each();
    }
  }
  const visitorsOf = (host: HostRoom) => (host as unknown as { visitors: Visitors }).visitors;
  function place(host: HostRoom, id: number, x: number, z: number): void {
    const visitor = visitorsOf(host).get(id);
    visitor.state = { ...visitor.state, x, z, y: garden.terrain(x, z), vx: 0, vz: 0 };
  }
  async function openTap() {
    const host = new HostRoom(garden, 'Host');
    const guest = await join(host, 'Sander');
    run(SAFE_TIME + 0.1, [[host, NO_INPUT], [guest, NO_INPUT]]);
    place(host, host.selfId, AT_TAP.x, AT_TAP.z);
    run(0.2, [[host, NO_INPUT], [guest, NO_INPUT]]);
    run(STEP, [[host, peck], [guest, NO_INPUT]]);
    return { host, guest };
  }

  it('de gast en wie later komt zien dezelfde straal', async () => {
    const { host, guest } = await openTap();
    expect(guest.spray!.info).toEqual(host.spray!.info);
    run(2, [[host, NO_INPUT], [guest, NO_INPUT]]);
    const late = await join(host, 'Lotte');
    expect(late.spray!.info).toEqual(host.spray!.info);
    expect([...late.spray!.jet()]).toEqual([...host.spray!.jet()]);
    run(SPRAY_TIME, [[host, NO_INPUT], [guest, NO_INPUT], [late, NO_INPUT]]);
    for (const room of [host, guest, late]) expect(room.spray).toBeNull();
  });

  it('ook een gast kan aan de kraan draaien', async () => {
    const host = new HostRoom(garden, 'Host');
    const guest = await join(host, 'Sander');
    run(0.2, [[host, NO_INPUT], [guest, NO_INPUT]]);
    place(host, guest.selfId, AT_TAP.x, AT_TAP.z);
    run(0.5, [[host, NO_INPUT], [guest, NO_INPUT]]);
    run(STEP, [[host, NO_INPUT], [guest, peck]]);
    run(0.3, [[host, NO_INPUT], [guest, NO_INPUT]]);
    expect(host.spray).not.toBeNull();
    expect(guest.spray!.seed).toBe(host.spray!.seed);
  });

  it('spuit door tijdens het aftellen: wie wegspoelt blijft klaar, en in de ronde is hij er niet meer', async () => {
    const { host, guest } = await openTap();
    run(0.5, [[host, NO_INPUT], [guest, NO_INPUT]]);
    host.setReady(true);
    guest.setReady(true);
    run(0.3, [[host, NO_INPUT], [guest, NO_INPUT]]);
    expect(guest.lobby.phase).toBe('countdown');
    const { x, z } = layout.bowls.start;
    place(host, guest.selfId, x - 0.6, z);
    const visitor = visitorsOf(host).get(guest.selfId);
    visitor.state = soak(visitor.state, { x: -1, z: 0, strength: 1 });
    run(1.5, [[host, NO_INPUT], [guest, NO_INPUT]]);
    expect(nearestInteractable(garden, visitor.state.x, visitor.state.z)?.id).not.toBe('start');
    for (const room of [host, guest]) {
      expect(room.lobby.phase).toBe('countdown');
      expect(room.lobby.players.every(({ ready }) => ready)).toBe(true);
      expect(room.spray!.pressure(room.spray!.time)).toBe(1);
    }
    run(5, [[host, peck], [guest, peck]]);
    for (const room of [host, guest]) {
      expect(room.round).not.toBeNull();
      expect(room.spray).toBeNull();
      expect(room.poses(Line.time, 1).some(({ wet }) => wet)).toBe(false);
    }
  });

  it('een gast met vertraging glijdt net zo ver als bij de host, zonder terug te springen', async () => {
    Line.delay = 0.12;
    const { host, guest } = await openTap();
    place(host, guest.selfId, 1.2, -1.2);
    run(0.5, [[host, NO_INPUT], [guest, NO_INPUT]]);
    // Vanaf hier raakt niets hem meer, behalve deze ene keer.
    (host as unknown as { tap: Tap }).tap.reset();
    const visitor = visitorsOf(host).get(guest.selfId);
    visitor.state = soak(visitor.state, { x: -1, z: 0, strength: 1 });
    const seen: number[] = [];
    run(2, [[host, NO_INPUT], [guest, NO_INPUT]], () => seen.push(guest.poses(Line.time, 1).find(({ id }) => id === guest.selfId)!.x));
    const jumps = seen.slice(1).map((x, i) => x - seen[i]!);
    expect(seen.at(-1)).toBeCloseTo(visitorsOf(host).get(guest.selfId).state.x, 2);
    expect(Math.max(...jumps), 'schuift nooit terug').toBeLessThan(0.02);
    expect(Math.min(...jumps), 'en springt niet vooruit').toBeGreaterThan(-0.25);
  });

  it('wie op de hangmat veert en geraakt wordt, komt bij de host en bij zichzelf op dezelfde plek uit', async () => {
    Line.delay = 0.06;
    const { host, guest } = await openTap();
    (host as unknown as { tap: Tap }).tap.reset();
    const spot = garden.trampoline!;
    const visitor = visitorsOf(host).get(guest.selfId);
    visitor.state = { ...visitor.state, x: spot.x, z: spot.z, y: spot.low + 1.5, vx: 0, vz: 0, vy: 0 };
    run(1.1, [[host, NO_INPUT], [guest, NO_INPUT]]);
    visitor.state = soak(visitor.state, { x: 0.3, z: 0.95, strength: 1 });
    run(4, [[host, NO_INPUT], [guest, NO_INPUT]]);
    const { x, y, z } = visitor.state;
    const seen = guest.poses(Line.time, 1).find(({ id }) => id === guest.selfId)!;
    expect(seen.wet).toBeGreaterThan(0);
    for (const [mine, his] of [[seen.x, x], [seen.y, y], [seen.z, z]] as const) expect(mine).toBeCloseTo(his, 2);
  });

  it('de bal spoelt bij een gast mee', async () => {
    const { host, guest } = await openTap();
    const { football } = visitorsOf(host);
    football.push(-2, 0.5);
    run(5, [[host, NO_INPUT], [guest, NO_INPUT]]);
    const seen = guest.ball(Line.time, 1)!;
    expect(Math.hypot(seen.x - football.ball.x, seen.z - football.ball.z)).toBeLessThan(0.15);
  });

  it('gooit onzin weg', () => {
    const good = { seed: 5, time: 1, until: 7 };
    expect(parseHostMessage({ type: 'hose', hose: good })).toEqual({ type: 'hose', hose: good });
    const bad = [null, 3, {}, { ...good, seed: -1 }, { ...good, seed: 1.5 }, { ...good, seed: 2 ** 31 }, { ...good, time: -1 }, { ...good, time: 60 }, { ...good, time: NaN }, { ...good, until: SPRAY_TIME + 1 }, { ...good, until: '7' }];
    for (const hose of bad) expect(parseHostMessage({ type: 'hose', hose }), JSON.stringify(hose)).toBeNull();
    const parse = (wet?: unknown) => parseHostMessage(tampered(spawnPigeon(garden, 0), wet === undefined ? {} : { wet }));
    expect(parse()).not.toBeNull();
    expect(parse(3)).toMatchObject({ pigeons: [{ wet: 3 }] });
    for (const wet of [0, -1, WET_TIME + 1, '3', null, NaN]) expect(parse(wet), String(wet)).toBeNull();
  });

  it('wie droog is, stuurt niets extra', () => {
    const state = spawnPigeon(garden, 0);
    expect(packPigeon(1, state)).toHaveLength(18);
    expect(packPigeon(1, { ...state, wet: 1e-6 })).toHaveLength(18);
    expect(received(state)).not.toHaveProperty('wet');
    expect(received({ ...state, wet: 2.5 })).toMatchObject({ wet: 2.5 });
  });
});
