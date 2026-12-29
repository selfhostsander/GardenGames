import { beforeEach, describe, expect, it, vi } from 'vitest';
import { garden } from '../src/maps/garden';
import { layout } from '../src/maps/layout';
import { alongLine, pegShare, pegs, washline } from '../src/maps/washline';
import { GuestRoom } from '../src/net/guestRoom';
import { HostRoom } from '../src/net/hostRoom';
import { parseHostMessage } from '../src/net/protocol';
import { HEN_RADIUS } from '../src/render/hens/route';
import { ANIMALS } from '../src/sim/animals';
import { AWAY_TIME, BALL_RADIUS, canShoot, freshBall, isInPlay, stepBall } from '../src/sim/football';
import { SPRAY_TIME, Spray } from '../src/sim/hose';
import { nearestInteractable } from '../src/sim/interact';
import { CHOICES, MODES } from '../src/sim/modes';
import { NO_INPUT, PIGEON_RADIUS, STEP, resolveCollisions, spawnPigeon, stepPigeon, type PigeonInput } from '../src/sim/pigeon';
import { SAFE_TIME, Visitors } from '../src/sim/visitors';
import { WASH_REACH, WASH_REST, Washing, aimAtWash } from '../src/sim/washing';
import { WEATHERS, isWeather, type Weather } from '../src/sim/weather';
import { fakeCanvas } from './fakeCanvas';
import { CoopTest, HenTest } from './henWorld';
import { line, type Side } from './line';
import { walkTo } from './walk';

const steps = (seconds: number) => Math.round(seconds / STEP);
const peck: PigeonInput = { ...NO_INPUT, peck: true };
/** Recht voor een kledingstuk, met de neus ernaartoe. `side` is -1 aan de kant van het huis. */
const before = (weather: Weather, away = 0.35, side = 1) => {
  const [sin, cos] = [Math.sin(washline.turn) * side, Math.cos(washline.turn) * side];
  return { x: pegs[weather].x + sin * away, z: pegs[weather].z + cos * away, y: 0, head: 0, yaw: washline.turn + (side < 0 ? Math.PI : 0) };
};

describe('waar je bij kunt', () => {
  it('kijkt van voren en van achteren naar het kledingstuk recht voor je', () => {
    for (const weather of WEATHERS) for (const side of [1, -1]) for (const away of [0.15, 0.35, 0.55]) {
      expect(aimAtWash(garden, before(weather, away, side), null)?.weather, `${weather} ${side} ${away}`).toBe(weather);
    }
  });

  it('pakt niets van te ver, met je rug ernaartoe, of wat er niet hangt', () => {
    expect(aimAtWash(garden, before('mist', WASH_REACH + 0.05), null)).toBeNull();
    const near = before('sun');
    expect(aimAtWash(garden, { ...near, yaw: near.yaw + Math.PI }, null)).toBeNull();
    expect(aimAtWash(garden, before('mist'), 'mist')?.weather).not.toBe('mist');
  });

  it('kan elk dier overal bij, vanaf elke startplek en zonder springen', () => {
    for (const [i] of ANIMALS.entries()) for (const weather of WEATHERS) {
      const spot = before(weather, 0.3);
      expect(resolveCollisions(spot.x, spot.z, 0, garden)).toMatchObject({ x: expect.closeTo(spot.x, 3), z: expect.closeTo(spot.z, 3) });
      const walk = walkTo(garden, spawnPigeon(garden, i % 8), spot, ({ x, z }) => Math.hypot(x - spot.x, z - spot.z) < 0.08);
      expect(walk, `${weather} vanaf plek ${i}`).not.toBeNull();
      expect(aimAtWash(garden, { ...walk!.state, yaw: spot.yaw, head: 0 }, null)?.weather).toBe(weather);
    }
  });

  it('hangt vanaf het kleed niet achter het bordje van Start', () => {
    // De camera staat achter je dier, iets naar rechts.
    const angle = ({ x, z }: { x: number; z: number }) => Math.atan2(x - 0.35, 5.1 - z);
    const { x, z, turn } = layout.bowls.start;
    const edge = angle({ x: x + Math.cos(turn) * 0.45, z: z - Math.sin(turn) * 0.45 });
    for (const weather of WEATHERS) expect(angle(alongLine(pegShare(weather) - (weather === 'sun' ? 0.1 : 0))), weather).toBeGreaterThan(edge);
  });

  it('loop je onder de was door, en niet door een paal', () => {
    for (const weather of WEATHERS) {
      const { x, z } = pegs[weather];
      expect(resolveCollisions(x, z, 0, garden)).toMatchObject({ x: expect.closeTo(x, 3), z: expect.closeTo(z, 3) });
    }
    for (const post of [layout.washline.left, layout.washline.right]) {
      let state = { ...spawnPigeon(garden, 0), x: post.x + 0.02, z: post.z + 0.5, y: garden.terrain(post.x, post.z + 0.5) };
      for (let i = 0; i < 40; i++) {
        state = stepPigeon(state, { ...NO_INPUT, moveZ: -1 }, garden);
        expect(Math.hypot(state.x - post.x, state.z - post.z)).toBeGreaterThan(PIGEON_RADIUS);
      }
    }
  });

  it('zit geen voerbak, kooi of kraan in de weg', () => {
    for (const weather of WEATHERS) for (const side of [1, -1]) {
      const { x, z } = before(weather, WASH_REACH, side);
      expect(nearestInteractable(garden, x, z), weather).toBeNull();
    }
  });
});

describe('de bal en de kraan', () => {
  it('rolt de bal van achter de was om de palen heen naar huis', () => {
    for (const weather of WEATHERS) {
      const { x, z } = before(weather, 0.3, -1);
      let ball = { ...freshBall(garden), x, z, y: garden.terrain(x, z) };
      for (let i = 0; i < steps(AWAY_TIME + 20) && !(isInPlay(ball) && ball.mode === 'free'); i++) {
        ball = stepBall(ball, [], garden);
        for (const post of [layout.washline.left, layout.washline.right]) expect(Math.hypot(ball.x - post.x, ball.z - post.z)).toBeGreaterThan(BALL_RADIUS);
      }
      expect(isInPlay(ball), weather).toBe(true);
    }
  });

  it('gaat een pik naar de bal als je die rechter bekijkt', () => {
    const from = { ...spawnPigeon(garden, 0), ...before('mist') };
    const wash = aimAtWash(garden, from, null)!.off;
    const ball = (turn: number) => ({ ...freshBall(garden), x: from.x - Math.sin(from.yaw + turn) * 0.3, z: from.z - Math.cos(from.yaw + turn) * 0.3 });
    expect(canShoot(garden, from, ball(0.5), wash)).toBe(false);
    expect(canShoot(garden, from, ball(0.5))).toBe(true);
    // Kijk je langs de sjaal recht naar de bal, dan is de pik voor de bal.
    const aside = { ...from, yaw: from.yaw + 0.5 };
    expect(canShoot(garden, aside, ball(0.5), aimAtWash(garden, aside, null)?.off)).toBe(true);
  });

  it('zwiept de slang nooit tegen de was of een paal', () => {
    const [sin, cos] = [Math.sin(washline.turn), Math.cos(washline.turn)];
    let nearest = Infinity;
    for (let seed = 0; seed < 60; seed++) {
      const spray = new Spray(garden, { seed: seed * 977, time: 0, until: SPRAY_TIME });
      for (let time = 0; time < SPRAY_TIME; time += 0.05) {
        const { x, z } = spray.nozzle(time);
        const [dx, dz] = [x - washline.x, z - washline.z];
        const aside = Math.max(0, Math.abs(dx * cos - dz * sin) - washline.length / 2);
        nearest = Math.min(nearest, Math.hypot(aside, dx * sin + dz * cos));
      }
    }
    expect(nearest).toBeGreaterThan(0.12);
  });

  it('pik je bij de kraan nooit iets van de lijn', () => {
    const { x, z, away } = layout.tap;
    for (let yaw = 0; yaw < 6.3; yaw += 0.1) expect(aimAtWash(garden, { x, y: 0, z: z + away, yaw, head: 0 }, null)).toBeNull();
  });
});

describe('wat er van de lijn gaat', () => {
  function party(count: number) {
    const washing = new Washing();
    const visitors = new Visitors(garden, washing);
    for (let id = 0; id < count; id++) visitors.add(id);
    const put = (id: number, at: { x: number; z: number; yaw: number }) => {
      const visitor = visitors.get(id);
      visitor.state = { ...visitor.state, ...at, y: garden.terrain(at.x, at.z), vx: 0, vz: 0, head: 0 };
    };
    const step = (seconds: number, inputs: Record<number, PigeonInput> = {}) => {
      for (let i = 0; i < Math.max(1, steps(seconds)); i++) {
        for (const { id, state } of visitors.all) visitors.control(id, { ...(i === 0 && inputs[id]) || NO_INPUT, yaw: state.yaw });
        visitors.tick();
      }
    };
    step(SAFE_TIME + 0.1);
    return { washing, visitors, put, step };
  }

  it('begint met zon, en met alles aan de lijn', () => {
    expect({ ...new Washing() }).toMatchObject({ weather: 'sun', wearer: null });
  });

  it('elk stuk geeft zijn eigen weer, en wie het pikt heeft het aan', () => {
    for (const weather of WEATHERS) {
      const { washing, put, step } = party(1);
      put(0, before(weather));
      step(0, { 0: peck });
      expect(washing).toMatchObject({ weather, wearer: 0 });
    }
  });

  it('pikken twee spelers tegelijk, dan wint er één en hangt de rest nog', () => {
    const { washing, put, step } = party(2);
    put(0, before('rain'));
    put(1, before('night'));
    step(0, { 0: peck, 1: peck });
    expect(washing).toMatchObject({ weather: 'rain', wearer: 0 });
    step(WASH_REST - 0.5, { 1: peck });
    expect(washing.weather).toBe('rain');
    step(1);
    step(0, { 1: peck });
    expect(washing).toMatchObject({ weather: 'night', wearer: 1 });
  });

  it('is er rust na een wissel, en pak je nooit twee keer hetzelfde', () => {
    const washing = new Washing();
    expect(washing.take(0, 'storm')).toBe(true);
    expect(washing.take(1, 'sun')).toBe(false);
    for (let i = 0; i <= steps(WASH_REST); i++) washing.tick();
    expect(washing.take(1, 'storm')).toBe(false);
    expect(washing.take(1, 'sun')).toBe(true);
  });

  it('wie geraakt wordt, is zijn kleren kwijt en het weer blijft', () => {
    const { washing, visitors, put, step } = party(2);
    put(0, before('mist'));
    step(0, { 0: peck });
    put(0, { x: 0, z: 1.8, yaw: 0 });
    put(1, { x: 0, z: 2.25, yaw: 0 });
    step(0.5);
    step(0, { 1: peck });
    expect(visitors.get(1).attacks).toBe(1);
    expect(washing).toMatchObject({ weather: 'mist', wearer: null });
  });

  it('gaat een pik naar wat je het rechtst bekijkt: de was of een ander dier', () => {
    const { washing, visitors, put, step } = party(2);
    const at = before('mist', 0.4);
    put(0, at);
    // Schuin naast je, terwijl je recht naar de sjaal kijkt.
    put(1, { x: at.x + 0.36, z: at.z + 0.02, yaw: 0 });
    step(0, { 0: peck });
    expect(visitors.get(0).attacks).toBe(0);
    expect(washing.weather).toBe('mist');
    const other = visitors.get(1).state;
    put(0, { x: at.x, z: at.z, yaw: Math.atan2(at.x - other.x, at.z - other.z) });
    step(0.5);
    step(0, { 0: peck });
    expect(visitors.get(0).attacks).toBe(1);
  });

  it('bij Start pik je nooit iets van de lijn', () => {
    const { washing, put, step } = party(1);
    const { x, z } = layout.bowls.start;
    for (let yaw = 0; yaw < 6; yaw += 0.5) {
      put(0, { x, z: z + 0.4, yaw });
      step(0.5, { 0: peck });
    }
    expect(washing).toMatchObject({ weather: 'sun', wearer: null });
  });
});

describe('met een host en gasten', () => {
  let time = 0;
  beforeEach(() => { time = 0; });

  async function open(...names: string[]) {
    const host = new HostRoom(garden, 'Host');
    const guests: GuestRoom[] = [];
    const sides: Side[] = [];
    const enter = async (name: string) => {
      const [hostSide, guestSide] = line();
      host.accept(hostSide);
      const guest = await GuestRoom.join(guestSide, garden, name);
      guests.push(guest);
      sides.push(guestSide);
      return guest;
    };
    for (const name of names) await enter(name);
    const rooms = () => [host, ...guests];
    const run = (seconds: number, inputs = new Map<HostRoom | GuestRoom, PigeonInput>()) => {
      for (let i = 0; i < Math.max(1, steps(seconds)); i++) {
        time += STEP;
        for (const room of [...guests, host]) room.step(i === 0 ? (inputs.get(room) ?? NO_INPUT) : NO_INPUT, time);
      }
    };
    const pick = (room: HostRoom | GuestRoom, weather: Weather) => {
      const visitor = (host as unknown as { visitors: Visitors }).visitors.get(room.selfId);
      const { yaw, ...spot } = before(weather);
      visitor.state = { ...visitor.state, ...spot, yaw, y: garden.terrain(spot.x, spot.z), vx: 0, vz: 0 };
      run(0.1, new Map([[room, { ...peck, yaw }]]));
    };
    const ready = () => {
      for (const room of rooms()) room.setReady(true);
      run(5.5);
    };
    run(SAFE_TIME + 0.1);
    return { host, guests, sides, rooms, enter, run, pick, ready };
  }

  it('kiest de host, en ziet iedereen het', async () => {
    const { host, rooms, pick } = await open('Sander', 'Lotte');
    pick(host, 'rain');
    for (const room of rooms()) expect(room.lobby).toMatchObject({ weather: 'rain', wearer: host.selfId });
  });

  it('kiest een gast net zo goed', async () => {
    const { guests: [guest], rooms, pick } = await open('Sander');
    pick(guest!, 'storm');
    for (const room of rooms()) expect(room.lobby).toMatchObject({ weather: 'storm', wearer: guest!.selfId });
  });

  it('krijgt wie later komt meteen het weer en wie wat aanheeft', async () => {
    const { host, pick, enter } = await open('Sander');
    pick(host, 'night');
    const late = await enter('Lotte');
    expect(late.lobby).toMatchObject({ weather: 'night', wearer: host.selfId });
  });

  it('hangt alles weer aan de lijn als de drager weggaat, en blijft het weer', async () => {
    const { host, guests: [guest, other], sides, run, pick, enter } = await open('Sander', 'Lotte');
    pick(guest!, 'mist');
    sides[0]!.close();
    run(0.1);
    for (const room of [host, other!]) expect(room.lobby).toMatchObject({ weather: 'mist', wearer: null });
    // Ook als hij terugkomt: dan ziet hij het weer nog.
    expect((await enter('Sander')).lobby).toMatchObject({ weather: 'mist', wearer: null });
  });

  it('houdt wie van dier verandert zijn kleren aan', async () => {
    const { host, guests: [guest], run, pick } = await open('Sander');
    pick(guest!, 'sun');
    guest!.setAnimal('frog');
    run(0.1);
    expect(host.lobby).toMatchObject({ weather: 'sun', wearer: guest!.selfId });
  });

  it.each(MODES.map(({ mode }) => mode))('blijft het weer in een ronde %s, en is er daarna niets veranderd', async (mode) => {
    const { host, guests, rooms, run, pick, ready } = await open('Sander', 'Lotte');
    pick(guests[0]!, 'rain');
    host.setMode(mode);
    ready();
    for (const room of rooms()) {
      expect(room.round?.mode).toBe(mode);
      expect(room.lobby.weather).toBe('rain');
    }
    run(3, new Map(rooms().map((room) => [room, peck])));
    for (const room of rooms()) expect(room.lobby.weather).toBe('rain');
    host.backToGarden();
    run(0.5);
    for (const room of rooms()) {
      expect(room.round).toBeNull();
      expect(room.lobby).toMatchObject({ weather: 'rain', wearer: guests[0]!.selfId });
    }
  });

  it('blijft het weer ook een heel toernooi lang', async () => {
    const { host, rooms, run, pick, ready } = await open('Sander', 'Lotte');
    pick(host, 'storm');
    host.setTournament(['tag', 'ffa', 'light']);
    ready();
    const seen = new Set<string>();
    for (let i = 0; i < 1200 && host.tournament?.phase !== 'podium'; i++) {
      run(1);
      if (host.round) seen.add(host.round.mode);
      for (const room of rooms()) expect(room.lobby.weather).toBe('storm');
    }
    expect(host.tournament?.phase).toBe('podium');
    expect(seen.size).toBe(3);
  }, 60_000);

  it('gooit onzin weg', async () => {
    const { guests: [guest] } = await open('Sander');
    const lobby = JSON.parse(JSON.stringify(guest!.lobby)) as object;
    expect(parseHostMessage({ type: 'lobby', lobby })).not.toBeNull();
    for (const wrong of [{ weather: 'hagel' }, { weather: 1 }, { weather: undefined }, { wearer: -1 }, { wearer: '0' }, { wearer: 0.5 }, { wearer: undefined }]) {
      expect(parseHostMessage({ type: 'lobby', lobby: { ...lobby, ...wrong } }), JSON.stringify(wrong)).toBeNull();
    }
    for (const value of ['constructor', '', null, 0]) expect(isWeather(value)).toBe(false);
  });

  it('kan een gast het weer niet met een eigen bericht veranderen', async () => {
    const { host, sides, run } = await open('Sander');
    for (const type of ['weather', 'lobby', 'wash']) sides[0]!.send({ type, weather: 'storm', lobby: { ...host.lobby, weather: 'storm' } });
    run(0.2);
    expect(host.lobby.weather).toBe('sun');
  });
});

describe('de kippen', () => {
  it.each(CHOICES)('de kip van %s loopt nooit tegen een paal', (id) => {
    const test = new HenTest(id, true);
    let nearest = Infinity;
    test.run(40, ({ rig }) => {
      for (const post of [layout.washline.left, layout.washline.right]) nearest = Math.min(nearest, Math.hypot(rig.x - post.x, rig.z - post.z));
    }, 1 / 30);
    vi.unstubAllGlobals();
    expect(nearest).toBeGreaterThan(HEN_RADIUS);
  });
});

describe('de kippen van een toernooi', () => {
  // Samen doet elke kip hierin mee.
  it.each([['race', 'impostor', 'tag', 'petryk', 'ffa'], ['parkour', 'light', 'hide', 'tag', 'petryk']] as const)('rennen niet tegen een paal en lopen er niet vast: %s, %s, %s, %s, %s', (...games) => {
    const test = new CoopTest('tag').run(1);
    test.state = { ...test.state, choice: 'tournament', games };
    let nearest = Infinity;
    const look = () => {
      for (const { walker } of test.coop.hens.values()) for (const post of [layout.washline.left, layout.washline.right]) nearest = Math.min(nearest, Math.hypot(walker.x - post.x, walker.z - post.z));
    };
    test.run(45, look, 1 / 30);
    for (let count = 5; count > 0; count--) {
      test.state = { ...test.state, count };
      test.run(1, look, 1 / 30);
    }
    vi.unstubAllGlobals();
    // Ze blijven ruim uit de buurt, dus er kan er ook geen blijven steken.
    expect(nearest).toBeGreaterThan(1);
  }, 30_000);
});

describe('het beeld', () => {
  it('trekt elk dier elk kledingstuk aan, en laat het alleen in de lobby zien', async () => {
    vi.stubGlobal('document', { createElement: fakeCanvas });
    const { createAnimal } = await import('../src/render/animals');
    const { BowlGlow } = await import('../src/render/bowlGlow');
    const { WashView } = await import('../src/render/wash/washView');
    const { WashShow } = await import('../src/washShow');
    const sounds = { pegSnap: vi.fn(), clothFlap: vi.fn() };
    const wash = new WashView(new BowlGlow());
    const ear = { body: { x: 0, y: 0, z: 0, yaw: 0 }, camera: { x: 0, y: 0, z: 0, yaw: 0 }, reach: 5 };
    for (const { kind } of ANIMALS) {
      const model = createAnimal(kind);
      const view = { wash, showWash: (state: Parameters<typeof wash.update>[0], dt: number) => wash.update(state, (id) => (id === 7 ? { model, kind } : null), dt, false) };
      const show = new WashShow(view as never, sounds as never);
      const worn = () => model.root.children.filter(({ name }) => name.startsWith('kleren'));
      const frames = (lobby: { weather: Weather; wearer: number | null }, round: object | null = null) => {
        for (let i = 0; i < 40; i++) show.update({ lobby, round, map: garden, spray: null } as never, [], ear as never, 1 / 60);
      };
      for (const weather of WEATHERS) {
        frames({ weather, wearer: 7 });
        expect(worn().map(({ name }) => name), `${kind} ${weather}`).toEqual([`kleren ${weather}`]);
        const { geometry } = worn()[0] as unknown as { geometry: import('three').BufferGeometry };
        for (const name of ['position', 'normal', 'skinWeight']) expect(geometry.attributes[name]!.array.every(Number.isFinite), `${kind} ${weather} ${name}`).toBe(true);
        frames({ weather, wearer: 7 }, {});
        expect(worn()).toEqual([]);
      }
      frames({ weather: 'night', wearer: null });
      expect(worn()).toEqual([]);
    }
    expect(sounds.pegSnap).toHaveBeenCalled();
    vi.unstubAllGlobals();
  }, 60_000);

  it('doet in een andere tuin niets meer, behalve uitkleden en bijhouden hoe hard het stormt', async () => {
    vi.stubGlobal('document', { createElement: fakeCanvas });
    const { Group } = await import('three');
    const { createAnimal } = await import('../src/render/animals');
    const { BowlGlow } = await import('../src/render/bowlGlow');
    const { BREEZE } = await import('../src/render/wash/fabric');
    const { WashView } = await import('../src/render/wash/washView');
    const [wash, home] = [new WashView(new BowlGlow()), new Group()];
    home.add(wash.root);
    const model = createAnimal('frog');
    const frames = (state: { weather: Weather; wearer: number | null }) => {
      for (let i = 0; i < 240; i++) wash.update(state, () => ({ model, kind: 'frog' }), 1 / 60, false);
      return JSON.stringify(Object.values(wash['pieces']).map(({ hook }) => hook.matrix.elements));
    };
    const dressed = () => model.root.children.some(({ name }) => name.startsWith('kleren'));
    const swinging = frames({ weather: 'storm', wearer: 7 });
    expect(dressed()).toBe(true);
    home.visible = false;
    expect(frames({ weather: 'storm', wearer: null })).toBe(swinging);
    expect(dressed()).toBe(false);
    expect(BREEZE.value).toBeGreaterThan(2.6);
    frames({ weather: 'sun', wearer: null });
    expect(BREEZE.value).toBeLessThan(1.1);
    home.visible = true;
    expect(frames({ weather: 'sun', wearer: null })).not.toBe(swinging);
    vi.unstubAllGlobals();
  });
});
