import { afterEach, describe, expect, it, vi } from 'vitest';
import { isRattle } from '../src/audio/rattleSounds';
import { PEAK } from '../src/audio/henSynth';
import { RATTLE_RECIPES } from '../src/audio/rattleTakes';
import type { HenSound } from '../src/audio/henSounds';
import { CAGE, beforeCage, layout } from '../src/maps/layout';
import { garden } from '../src/maps/garden';
import { roundMaps } from '../src/maps/rounds';
import { createAnimal } from '../src/render/animals';
import type { HenGuest } from '../src/render/hens/world';
import { REACH, REST, SILENCE } from '../src/render/hens/uproar';
import { CHOICES, type GameChoice, type RoundInfo } from '../src/sim/modes';
import { NO_INPUT, PIGEON_RADIUS, RUN_SPEED, STEP, WALK_SPEED, spawnPigeon, stepPigeon } from '../src/sim/pigeon';
import { gapTo, type Spot } from '../src/sim/walker';
import { WET_TIME, soak } from '../src/sim/wet';
import { CoopTest } from './henWorld';
import { seeded } from './seeded';
import { skinnedPoints } from './skinned';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

interface Said { time: number; sound: HenSound; x: number; strength: number; later: number }

/** De rij kooien met spelers erlangs, en alles wat er te horen is. */
class Row extends CoopTest {
  readonly said: Said[] = [];
  readonly motors: (number | null)[] = [];
  calm = false;
  /** Hoe nat iedereen is. */
  wet = 0;
  readonly people = new Map<number, HenGuest>();

  constructor(choice: GameChoice = 'tournament') {
    super(choice);
    this.run(1.5);
    this.said.length = 0;
  }

  override step(dt = 1 / 60): void {
    this.time += dt;
    for (const door of Object.values(this.doors)) door.update(dt);
    this.coop.update({ ...this.state, guests: [...this.people.values()] }, { map: this.map, dt, calm: this.calm, camera: { x: 0.4, y: 0.8, z: 4.9 }, sees: () => true }, {
      play: (sound, { x }, strength = 1, later = 0) => this.said.push({ time: this.time, sound, x, strength, later }), motor: (speed) => this.motors.push(speed),
    });
  }

  put(id: number, { x, z }: Spot, speed = 0, y = garden.terrain(x, z)): void {
    this.people.set(id, { id, x, z, y, yaw: 0, pecks: 0, ready: false, speed, wet: this.wet });
  }

  get cries(): GameChoice[] {
    return this.said.filter(({ sound }) => sound.startsWith('gil-')).map(({ sound }) => sound.slice(4) as GameChoice);
  }

  times(sound: HenSound): number {
    return this.said.filter((one) => one.sound === sound).length;
  }

  get mood() {
    return this.coop.uproar.mood;
  }

  /** Loopt langs deze punten, en geeft terug hoe lang dat duurde. `sees` zegt in welke beelden de nieuwe plek al binnen is. */
  go(id: number, path: readonly Spot[], speed: number, { dt = 1 / 60, sees = () => true }: { dt?: number; sees?: () => boolean } = {}): void {
    const at = { ...path[0]! };
    this.put(id, at, speed);
    this.step(dt);
    for (const goal of path.slice(1)) {
      for (let left = gapTo(at, goal); left > 0.001; left = gapTo(at, goal)) {
        const share = Math.min(1, (speed * dt) / left);
        at.x += (goal.x - at.x) * share;
        at.z += (goal.z - at.z) * share;
        if (sees()) this.put(id, at, speed);
        this.step(dt);
      }
    }
    this.put(id, at, speed);
    this.step(dt);
    this.put(id, at);
  }
}

/** Langs alle kooien, van links naar rechts, op deze afstand van de tralies. Negatief is achterlangs. */
const along = (gap = 0.25): Spot[] => {
  const away = Math.sign(gap) * (CAGE.depth / 2 + Math.abs(gap));
  const spots = CHOICES.map((id) => beforeCage(layout.cages[id], away));
  const [first, second, last, before] = [spots[0]!, spots[1]!, spots.at(-1)!, spots.at(-2)!];
  return [{ x: 2 * first.x - second.x, z: 2 * first.z - second.z }, ...spots, { x: 2 * last.x - before.x, z: 2 * last.z - before.z }];
};
const back = (gap?: number) => along(gap).reverse();
/** Alle kippen die thuis zijn als dit spel gekozen is. */
const homeIn = (choice: GameChoice) => CHOICES.filter((id) => id !== choice);

describe('langs de tralies rennen', () => {
  it.each([['voor', 0.25], ['achter', -0.25]] as const)('laat elke kip één keer gillen, op volgorde en als je er bent (%s)', (_, gap) => {
    const row = new Row();
    row.go(1, along(gap), RUN_SPEED);
    expect(row.cries).toEqual(homeIn('tournament'));
    // De kip gilt vanuit haar kooi, op het moment dat de speler ervoor staat.
    const start = along(gap);
    for (const { sound, x, time } of row.said.filter(({ sound: name }) => name.startsWith('gil-'))) {
      const id = sound.slice(4) as GameChoice;
      expect(Math.abs(x - layout.cages[id].x)).toBeLessThan(0.3);
      const spot = CHOICES.indexOf(id) + 1;
      let metres = 0;
      for (let i = 0; i < spot; i++) metres += gapTo(start[i]!, start[i + 1]!);
      expect(time - row.said[0]!.time, id).toBeGreaterThan(metres / RUN_SPEED - 0.35);
      expect(time - row.said[0]!.time, id).toBeLessThan(metres / RUN_SPEED + 0.1);
    }
    expect(row.mood).toBe('rustig');
  });

  it('gaat de andere kant op net zo goed', () => {
    const row = new Row('impostor');
    row.go(1, back(), RUN_SPEED);
    expect(row.cries).toEqual(homeIn('impostor').reverse());
  });

  it('de lege kooi ratelt alleen', () => {
    const row = new Row('tag');
    const { x } = layout.cages.tag;
    row.go(1, along(), RUN_SPEED);
    expect(row.cries).toEqual(homeIn('tag'));
    expect(row.said.filter((one) => one.sound === 'spijl' && Math.abs(one.x - x) < 0.3).length).toBeGreaterThanOrEqual(4);
  });

  it('de spijlen tikken gelijkmatig, en sneller als je harder gaat', () => {
    const pauses = (speed: number) => {
      const row = new Row();
      row.go(1, along(), speed);
      const ticks = row.said.filter(({ sound }) => sound === 'spijl' || sound === 'paal').map(({ time, later }) => time + later);
      return ticks.slice(1).map((at, i) => at - ticks[i]!);
    };
    const [fast, slower] = [pauses(RUN_SPEED), pauses(2.1)];
    const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
    expect(fast).toHaveLength(5 * CHOICES.length - 1);
    expect(mean(fast)).toBeCloseTo(0.14 / RUN_SPEED, 2);
    expect(mean(slower) / mean(fast)).toBeGreaterThan(1.2);
    for (const pause of fast) expect(pause).toBeGreaterThan(0.02);
    for (const pause of fast) expect(pause).toBeLessThan(0.08);
  });

  it('wie loopt, tikt hooguit zacht tegen een paal', () => {
    const row = new Row();
    row.go(1, along(), WALK_SPEED);
    expect(row.cries).toEqual([]);
    expect(row.times('spijl')).toBe(0);
    expect(row.times('paal')).toBe(CHOICES.length);
    for (const { sound, strength } of row.said) if (sound === 'paal') expect(strength).toBeLessThan(0.3);
    expect(row.coop.uproar.reachOf(1)).toBe(0);
  });

  it('stilstaan, een spel kiezen, erop af rennen en verderop langsrennen doen niets', () => {
    const row = new Row();
    const rattles = () => row.said.filter(({ sound }) => isRattle(sound));
    for (const id of CHOICES) {
      row.put(1, beforeCage(layout.cages[id], CAGE.depth / 2 + 0.3));
      row.run(0.2);
      row.go(1, [beforeCage(layout.cages[id], 2), beforeCage(layout.cages[id], CAGE.depth / 2 + PIGEON_RADIUS)], RUN_SPEED);
    }
    row.go(1, along(REACH + 0.1), RUN_SPEED);
    expect(rattles()).toEqual([]);
    // Over de daken rennen raakt ook geen tralies.
    for (const spot of [...along(), ...back()]) {
      row.put(1, spot, RUN_SPEED, garden.terrain(spot.x, spot.z) + CAGE.height + 0.05);
      row.run(0.05);
    }
    expect(rattles()).toEqual([]);
  });

  it('een echt dier dat schuin tegen de rij aan rent, schuurt er goed langs', () => {
    const row = new Row();
    const [first] = along(0.4);
    let state = { ...spawnPigeon(garden, 0), ...first!, y: garden.terrain(first!.x, first!.z) };
    for (let i = 0; i < 90; i++) {
      // Langs de kooi waar hij nu het dichtst bij is, maar steeds twintig graden te schuin ertegenaan.
      const { turn } = Object.values(layout.cages).reduce((near, cage) => (gapTo(cage, state) < gapTo(near, state) ? cage : near));
      state = stepPigeon(state, { ...NO_INPUT, moveX: Math.cos(turn + 0.35), moveZ: -Math.sin(turn + 0.35), sprint: true, yaw: -1.2 }, garden);
      row.put(1, state, Math.hypot(state.vx, state.vz));
      row.step(STEP);
    }
    expect(row.cries.length).toBeGreaterThanOrEqual(6);
    expect(row.cries).toEqual(homeIn('tournament').slice(-row.cries.length));
  });

  it('wie door de hangmat rent of eruit springt, laat niemand schrikken', () => {
    const row = new Row();
    const { x, z, turn, length } = layout.hammock;
    for (const across of [-0.9, -0.45, 0, 0.45, 0.9]) {
      const end = (side: number) => ({ x: x + Math.cos(turn) * side * (length / 2) + Math.sin(turn) * across, z: z - Math.sin(turn) * side * (length / 2) + Math.cos(turn) * across });
      row.go(1, [end(-1), end(1), end(-1)], RUN_SPEED);
    }
    expect(row.said.filter(({ sound }) => isRattle(sound))).toEqual([]);
  });

  it('een straal water langs de tralies is geen rennen, maar wie nat verder rent ratelt gewoon', () => {
    for (const side of [-1, 1]) {
      const row = new Row();
      const { turn } = layout.cages.ffa;
      const at = beforeCage(layout.cages.ffa, CAGE.depth / 2 + 0.3);
      let state = soak({ ...spawnPigeon(garden, 0), ...at, y: garden.terrain(at.x, at.z), vx: 0, vz: 0 }, { x: Math.cos(turn) * side, z: -Math.sin(turn) * side, strength: 1 });
      row.put(1, at);
      row.step(STEP);
      let fastest = 0;
      for (let i = 0; i < 1.5 / STEP; i++) {
        const speed = Math.hypot(state.vx, state.vz);
        fastest = Math.max(fastest, speed);
        state = stepPigeon(state, NO_INPUT, garden);
        row.put(1, state, speed);
        Object.assign(row.people.get(1)!, { wet: state.wet });
        row.step(STEP);
      }
      // Hij gleed harder dan lopen en kwam echt langs een andere kooi, en toch bleef het stil.
      expect(fastest).toBeGreaterThan(2);
      expect(gapTo(state, at)).toBeGreaterThan(0.6);
      expect(row.said.filter(({ sound }) => isRattle(sound))).toEqual([]);
    }
    const wet = new Row();
    wet.wet = WET_TIME - 1;
    wet.go(1, along(), RUN_SPEED);
    expect(wet.cries).toEqual(homeIn('tournament'));
  });

  it.each([1 / 144, 1 / 60, 1 / 20, 0.1])('klopt bij elke beeldsnelheid (%f)', (dt) => {
    const row = new Row();
    row.go(1, along(), RUN_SPEED, { dt });
    expect(row.cries).toEqual(homeIn('tournament'));
    expect(row.times('spijl')).toBe(4 * CHOICES.length);
  });

  it('klopt ook als de plek van een ander met horten en stoten binnenkomt', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const random = seeded(seed);
      let wait = 0;
      const sees = () => {
        if (wait-- > 0) return false;
        wait = Math.floor(random() ** 3 * 26);
        return true;
      };
      const [run, walk] = [new Row(), new Row()];
      run.go(2, along(), RUN_SPEED, { sees });
      run.run(0.5);
      expect(run.cries).toEqual(homeIn('tournament'));
      expect(run.times('spijl')).toBe(4 * CHOICES.length);
      walk.go(2, along(), WALK_SPEED, { sees });
      expect(walk.cries).toEqual([]);
    }
  });

  it('wie ineens ergens anders staat, heeft niet gerateld', () => {
    const row = new Row();
    const [first, last] = [along()[1]!, along().at(-2)!];
    row.put(1, first, RUN_SPEED);
    row.step();
    row.put(1, last, RUN_SPEED);
    row.step();
    expect(row.said.filter(({ sound }) => isRattle(sound))).toEqual([]);
  });

  it('een nat dier hangt naar de tralies terwijl het zich droog schudt, en staat daarna weer recht', () => {
    const model = createAnimal('pigeon');
    model.settle();
    const pose = { x: 0, y: 0, z: 0, yaw: 0, speed: RUN_SPEED, pecks: 0 };
    const tilt = (reach: number, twist: number) => {
      model.reach = reach;
      for (let i = 0; i < 90; i++) {
        model.wring(twist);
        model.update(pose, 0, 1 / 60);
      }
      return model.root.rotation.z;
    };
    const lean = tilt(1, 0);
    expect(Math.abs(lean)).toBeGreaterThan(0.1);
    expect(tilt(-1, 0)).toBeCloseTo(-lean, 3);
    expect(tilt(1, 0.3)).toBeCloseTo(lean + 0.3, 3);
    expect(tilt(0, 0)).toBeCloseTo(0, 3);
  });

  it('het dier reikt naar de tralies, aan de goede kant', () => {
    const reachAt = (gap: number, yaw: number) => {
      const row = new Row();
      const path = along(gap);
      row.go(1, path.slice(0, 5), RUN_SPEED);
      const at = { ...path[4]! };
      for (let i = 0; i < 4; i++) {
        at.x += RUN_SPEED / 60;
        row.people.set(1, { ...row.people.get(1)!, ...at, yaw, speed: RUN_SPEED });
        row.step();
      }
      return row.coop.uproar.reachOf(1);
    };
    // Naar rechts rennen, met de snavel vooruit: voorlangs zijn de kooien links, en achterlangs rechts.
    expect(reachAt(0.25, -Math.PI / 2)).toBeLessThan(-0.3);
    expect(reachAt(-0.25, -Math.PI / 2)).toBeGreaterThan(0.3);
  });
});

/** Heen en weer tot het losbarst. */
function burst(row: Row): void {
  for (let i = 0; i < 6 && row.mood === 'rustig'; i++) row.go(1, i % 2 ? back() : along(), RUN_SPEED);
}

describe('het kabaal', () => {
  it('één keer langs is een golf, en heen en weer zet iedereen tegelijk aan', () => {
    const row = new Row();
    row.go(1, along(), RUN_SPEED);
    expect(row.mood).toBe('rustig');
    row.said.length = 0;
    const from = row.time;
    row.go(1, back(), RUN_SPEED);
    expect(row.mood).toBe('kabaal');
    row.run(1);
    // Binnen een halve seconde gilt de hele rij, en de gouden kip bij Start doet mee.
    const windows = row.said.filter(({ sound }) => sound.startsWith('gil-'));
    const all = windows.some(({ time }) => new Set(windows.filter((one) => one.time >= time && one.time < time + 0.5).map(({ sound }) => sound)).size === CHOICES.length);
    expect(all).toBe(true);
    expect(row.time - from).toBeLessThan(5);
  });

  it('komt niet als je er rustig de tijd voor neemt', () => {
    const row = new Row();
    for (let i = 0; i < 5; i++) {
      row.go(1, i % 2 ? back() : along(), RUN_SPEED);
      row.run(9);
      expect(row.mood).toBe('rustig');
    }
  });

  it('met zijn tweeën tegelijk lukt het in één keer', () => {
    const row = new Row();
    const [one, two] = [along(), back(0.3)];
    const paths = [one, two].map((path) => {
      const spots: Spot[] = [];
      for (let i = 0; i + 1 < path.length; i++) for (let n = 0; n < 15; n++) spots.push({ x: path[i]!.x + ((path[i + 1]!.x - path[i]!.x) * n) / 15, z: path[i]!.z + ((path[i + 1]!.z - path[i]!.z) * n) / 15 });
      return spots;
    });
    paths[0]!.forEach((_, i) => {
      paths.forEach((spots, id) => row.put(id, spots[i]!, RUN_SPEED));
      row.step();
    });
    expect(row.mood).toBe('kabaal');
  });

  it('dan is het ineens stil, zegt één kip tok, en is er tien seconden rust', () => {
    const row = new Row();
    burst(row);
    expect(row.mood).toBe('kabaal');
    while (row.mood === 'kabaal') row.step();
    const wild = row.said.filter(({ sound }) => sound.startsWith('gil-')).slice(16);
    expect(row.time - wild[0]!.time).toBeGreaterThan(1.8);
    expect(row.time - wild[0]!.time).toBeLessThan(5);
    expect(row.said.at(-1)!.sound).toBe('stilte');
    const quiet = row.time;
    row.said.length = 0;
    while (row.mood !== 'rust') row.step();
    // In de stilte pikt er ook niemand voer: er is precies één geluid.
    const voices = row.said.filter(({ strength }) => strength > 0);
    expect(voices.map(({ sound }) => sound)).toEqual(['natok']);
    expect(voices[0]!.time - quiet).toBeCloseTo(SILENCE, 1);

    // In de rust ratelen de tralies nog wel, maar de kippen kijken alleen.
    row.said.length = 0;
    const rest = row.time;
    row.go(1, along(), RUN_SPEED);
    expect(row.times('spijl')).toBe(4 * CHOICES.length);
    row.go(1, back(), RUN_SPEED);
    const looking = [...row.coop.hens.values()].filter(({ heeds }) => heeds !== null);
    expect(looking.length).toBeGreaterThan(0);
    for (const hen of looking) expect(hen.heeds!.puff).toBe(0);
    while (row.mood === 'rust') row.step();
    expect(row.time - rest).toBeCloseTo(REST, 0);
    expect(row.cries).toEqual([]);
    // Daarna begint het gewoon opnieuw.
    row.go(1, along(), RUN_SPEED);
    expect(row.cries).toEqual(homeIn('tournament'));
  });

  it('houdt op, ook als iemand maar door blijft rennen', () => {
    const row = new Row();
    burst(row);
    const from = row.time;
    for (let i = 0; row.mood === 'kabaal' && i < 5; i++) row.go(1, i % 2 ? back() : along(), RUN_SPEED);
    expect(row.time - from).toBeLessThan(8);
    expect(row.mood).not.toBe('kabaal');
  });

  it('is niet steeds dezelfde kip die nog iets zegt, en nooit de losse', () => {
    const row = new Row('hide');
    const who = new Set<number>();
    for (let i = 0; i < 4; i++) {
      burst(row);
      while (row.mood !== 'tok') row.step();
      const { x } = row.said.findLast(({ sound }) => sound === 'natok')!;
      who.add(Math.round(x * 10));
      expect(Math.abs(x - layout.cages.hide.x)).toBeGreaterThan(0.4);
      row.run(REST + 3);
    }
    expect(who.size).toBeGreaterThan(2);
  });

  it('is bij iedereen even groot, ook wie de ander ziet haperen', () => {
    const [own, other] = [new Row(), new Row()];
    burst(own);
    const random = seeded(4);
    let wait = 0;
    for (let i = 0; i < 6 && other.mood === 'rustig'; i++) other.go(1, i % 2 ? back() : along(), RUN_SPEED, { sees: () => (wait-- > 0 ? false : ((wait = Math.floor(random() * 9)), true)) });
    expect(own.mood).toBe('kabaal');
    expect(other.mood).toBe('kabaal');
    expect(Math.abs(own.time - other.time)).toBeLessThan(0.5);
  });

  it.each(['petryk', 'race'] as const)('in de stilte houdt ook de losse kip bij Start zich in (%s)', (choice) => {
    const row = new Row(choice);
    burst(row);
    while (row.mood === 'kabaal') row.step();
    row.said.length = 0;
    while (row.mood === 'stil') row.step();
    expect(row.said.filter(({ sound, strength }) => strength > 0 && sound !== 'natok')).toEqual([]);
    expect(row.motors.at(-1)).toBeNull();
    row.run(4);
    if (choice === 'race') expect(row.motors.at(-1)).not.toBeNull();
  });

  it('kan ook bij één kooi beginnen, zoals na een bal: van daaruit naar beide kanten', () => {
    const row = new Row();
    row.coop.uproar.wave('tag');
    row.run(1.5);
    expect(row.cries).toHaveLength(8);
    expect(row.cries[0]).toBe('tag');
    const gaps = row.cries.map((id) => Math.round(gapTo(layout.cages[id], layout.cages.tag) * 1000));
    expect(gaps).toEqual([...gaps].sort((a, b) => a - b));
    expect(row.mood).toBe('rustig');
    row.coop.uproar.wave('impostor');
    row.run(0.1);
    expect(row.mood).toBe('kabaal');
  });
});

describe('het rammelen stoort niets', () => {
  it('bij het aftellen gilt er niemand, en telt de losse kip gewoon door', () => {
    const row = new Row();
    burst(row);
    row.said.length = 0;
    for (let count = 5; count > 0; count--) {
      row.state = { ...row.state, count };
      row.run(1);
    }
    expect(row.said[0]!.sound).toBe('stilte');
    row.go(1, along(), RUN_SPEED);
    expect(row.cries).toEqual([]);
    expect(row.times('tel')).toBe(5);
    expect(row.times('spijl')).toBeGreaterThan(0);
  });

  it.each(CHOICES)('een ander spel kiezen midden in het kabaal werkt gewoon (%s)', (to) => {
    const from = to === 'tag' ? 'ffa' : 'tag';
    const row = new Row(from);
    burst(row);
    row.run(0.4);
    row.state = { ...row.state, choice: to };
    row.run(10);
    expect(row.chosen.where).toBe('start');
    expect(row.coop.hens.get(from)!.where).toBe('kooi');
    row.run(20);
    for (const hen of row.coop.hens.values()) expect(hen.heeds).toBeNull();
  });

  it('gebeurt nooit in een ronde, en niet in een andere tuin', () => {
    const row = new Row();
    burst(row);
    row.said.length = 0;
    row.state = { ...row.state, round: { mode: 'hide', phase: 'playing' } as unknown as RoundInfo };
    row.go(1, along(), RUN_SPEED);
    row.go(1, back(), RUN_SPEED);
    row.go(1, along(), RUN_SPEED);
    row.map = roundMaps.tag;
    row.go(1, back(), RUN_SPEED);
    expect(row.said.filter(({ sound }) => isRattle(sound))).toEqual([]);
    expect(row.mood).toBe('rustig');
    expect(row.coop.uproar.straw.mesh.visible).toBe(false);
    // Terug in de lobby is alles vergeten.
    row.map = garden;
    row.state = { ...row.state, round: null };
    row.run(0.5);
    row.said.length = 0;
    row.go(1, along(), RUN_SPEED);
    expect(row.cries).toEqual(homeIn('tournament'));
  });

  it.each([1, 2, 3])('iedereen past daarbij nog in haar kooi, en staat er daarna gewoon weer bij (%i)', (seed) => {
    vi.spyOn(Math, 'random').mockImplementation(seeded(seed));
    const row = new Row();
    const most: Record<string, string> = {};
    const measure = () => {
      for (const id of homeIn('tournament')) {
        const hen = row.coop.hens.get(id)!;
        const { x, z, turn } = layout.cages[id];
        for (const point of skinnedPoints(hen.rig.stand)) {
          const [dx, dz] = [point.x - x, point.z - z];
          const side = Math.abs(dx * Math.cos(turn) - dz * Math.sin(turn));
          const front = Math.abs(dx * Math.sin(turn) + dz * Math.cos(turn));
          const high = point.y - garden.terrain(x, z);
          // Haar schaduw op de bodem telt niet, en op haar kop komt de parkourkip altijd al een stukje naar voren.
          if (high < 0.1) continue;
          if (side > CAGE.width / 2 + 0.02 || (id !== 'parkour' && front > CAGE.depth / 2 + 0.05) || high > CAGE.height) most[id] = `${side.toFixed(3)} ${front.toFixed(3)} ${high.toFixed(3)}`;
        }
      }
    };
    burst(row);
    while (row.mood === 'kabaal') {
      row.run(0.05);
      measure();
    }
    expect(most).toEqual({});
    row.run(15);
    // Sommige kippen staan uit zichzelf al eens bol. Bolder dan in een rij waar niemand langskwam is het daarna niet meer.
    const puffs = (one: Row) => {
      const top = new Map<GameChoice, number>();
      for (let i = 0; i < 300; i++) {
        one.run(0.1);
        for (const id of homeIn('tournament')) top.set(id, Math.max(top.get(id) ?? 0, one.coop.hens.get(id)!.rig.now.puff));
      }
      return top;
    };
    const [after, usual] = [puffs(row), puffs(new Row())];
    for (const id of homeIn('tournament')) {
      expect(row.coop.hens.get(id)!.heeds).toBeNull();
      expect(after.get(id)!, id).toBeLessThan(usual.get(id)! + 0.1);
    }
  }, 60_000);

  it('wie weinig beweging wil, hoort hetzelfde en ziet geen gespring of stro', () => {
    const row = new Row();
    row.calm = true;
    const jumps = new Set<GameChoice>();
    row.go(1, along(), RUN_SPEED);
    for (let i = 0; i < 40; i++) {
      row.step();
      // De parkourkip staat vanzelf al vaak op haar kop.
      for (const id of homeIn('tournament')) if (id !== 'parkour' && row.coop.hens.get(id)!.rig.air > 0.02) jumps.add(id);
    }
    expect(row.cries).toEqual(homeIn('tournament'));
    expect([...jumps]).toEqual([]);
    expect(row.coop.uproar.straw.mesh.visible).toBe(false);
  });
});

describe.each(Object.keys(RATTLE_RECIPES) as (keyof typeof RATTLE_RECIPES)[])('de opnames van %s', (name) => {
  it('beginnen meteen, zijn kort en net', () => {
    for (const seed of [1, 2, 3]) {
      const samples = RATTLE_RECIPES[name][0]!(48000, seeded(seed));
      const peak = samples.reduce((top, value) => Math.max(top, Math.abs(value)), 0);
      expect(samples.every(Number.isFinite)).toBe(true);
      expect(peak).toBeLessThanOrEqual(PEAK + 1e-6);
      expect(samples.length / 48000).toBeLessThan(0.5);
      expect(samples.findIndex((value) => Math.abs(value) > peak * 0.3) / 48000).toBeLessThan(0.08);
      expect(Math.abs(samples.at(-1)!)).toBeLessThan(0.02);
    }
  });
});
