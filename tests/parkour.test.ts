import { afterEach, describe, expect, it, vi } from 'vitest';
import { floorOf, obstacleOf, respawnAt, standsOn, topOf } from '../src/maps/course';
import { parkourCourse as course } from '../src/maps/parkourCourse';
import { parkourGarden, sail } from '../src/maps/sail';
import type { GameMap } from '../src/maps/types';
import { emptyField, parkourField } from '../src/preview/parkourField';
import { CameraRig } from '../src/sim/cameraRig';
import { JUMP_HEIGHT, NO_INPUT, STEP, groundHeight, idle, resolveCollisions, PIGEON_RADIUS, spawnPigeon, stepPigeon, type PigeonState } from '../src/sim/pigeon';
import { freshStamina } from '../src/sim/stamina';
import { fakeCanvas } from './fakeCanvas';
import { findGaps } from './gaps';
import { hop, play } from './runner';

/** Alle tuinen met een baan. */
const GARDENS = [{ name: 'testveld', empty: emptyField, map: parkourField }, { name: 'de Zeiltuin', empty: sail.start.open, map: parkourGarden.start.open }];

const at = (map: GameMap, x: number, y: number, z: number, yaw = 0): PigeonState => ({ ...spawnPigeon(map, 0), x, y, z, yaw });
const isShortcut = (from: string, to: string) => course.shortcuts.some((s) => s.from === from && s.to === to);
/** De enige sprong op de veilige weg waar je voor moet rennen. */
const mustRun = (from: string, to: string) => (from === 'balk2' && to === 'kratten3') || isShortcut(from, to);
/** De snelle weg: alle korte routes. */
const fast = course.shortcuts.reduce<readonly string[]>((ids, { from, to }) => ids.filter((_, i) => i <= ids.indexOf(from) || i >= ids.indexOf(to)), course.route);

describe('springkracht', () => {
  const jump = (sprint: boolean) => {
    const field = { ...emptyField, colliders: [], terrain: () => 0, bounds: { minX: -20, maxX: 20, minZ: -20, maxZ: 20 } };
    let state = at(field, 0, 0, 0);
    for (let i = 0; i < 20; i++) state = stepPigeon(state, { ...NO_INPUT, moveX: 1, sprint }, field);
    const from = state.x;
    let high = 0;
    let first = true;
    do {
      state = stepPigeon(state, { ...NO_INPUT, moveX: 1, sprint, jump: first }, field);
      high = Math.max(high, state.y);
      first = false;
    } while (state.y > 0);
    return { high, far: state.x - from };
  };
  // Een sprong kent geen diersoort, dus dit geldt voor alle dieren.
  it('is 68 cm hoog, en 1,3 meter ver als je loopt en 2,1 als je rent', () => {
    for (const [sprint, far] of [[false, 1.3], [true, 2.15]] as const) {
      const jumped = jump(sprint);
      expect(jumped.high).toBeCloseTo(JUMP_HEIGHT, 1);
      expect(jumped.far).toBeGreaterThan(far - 0.1);
      expect(jumped.far).toBeLessThan(far + 0.1);
    }
  });
});

describe.each(GARDENS)('parkourbaan in $name', ({ empty, map }) => {
  const beginning = () => {
    const { x, z, yaw } = course.start;
    return { ...at(map, x, floorOf(empty, x, z), z, yaw), stamina: freshStamina() };
  };

  it('klopt: elk ding staat er één keer en ligt binnen de tuin', () => {
    expect(new Set(course.obstacles.map(({ id }) => id)).size).toBe(course.obstacles.length);
    expect([...course.route].sort()).toEqual(course.obstacles.map(({ id }) => id).sort());
    for (const { x, z, w, d } of course.obstacles) {
      expect(Math.abs(x) + Math.min(w, d) / 2).toBeLessThan(5.3);
      expect(Math.abs(z) + Math.min(w, d) / 2).toBeLessThan(9.9);
    }
  });

  it('begint laag en wordt steeds hoger, met lage stukken ertussen', () => {
    const tops = course.route.map((id) => obstacleOf(course, id).h);
    const highest = [0, 1, 2, 3].map((part) => Math.max(...tops.slice(part * 11, (part + 1) * 11)));
    expect(tops[0]).toBeLessThan(0.4);
    expect(tops.at(-1)).toBe(Math.max(...tops));
    highest.slice(1).forEach((top, i) => expect(top).toBeGreaterThan(highest[i]!));
    expect(tops.slice(1).filter((top, i) => top < tops[i]! - 0.35).length).toBeGreaterThanOrEqual(5);
  });

  it.each([1, 0.85])('is helemaal te lopen, ook met %f van je snelheid', (pace) => {
    const run = play(empty, map, course, course.route, beginning(), { pace, runs: mustRun });
    expect(run.failed).toBeNull();
    expect(run.had).toBe(course.checkpoints.length + 1);
  });

  it.each([1, 0.85])('kan ook via alle korte routes, met %f van je snelheid', (pace) => {
    const run = play(empty, map, course, fast, beginning(), { pace, runs: mustRun });
    expect(run.failed).toBeNull();
    expect(run.had).toBe(course.checkpoints.length + 1);
  });

  it('duurt voor een geoefende speler ongeveer een minuut, en de korte route is sneller', () => {
    const safe = play(empty, map, course, course.route, beginning(), { pause: 0.35, runs: mustRun }).seconds;
    const quick = play(empty, map, course, fast, beginning(), { pause: 0.35, runs: mustRun }).seconds;
    expect(safe).toBeGreaterThan(45);
    expect(safe).toBeLessThan(90);
    expect(quick).toBeLessThan(safe - 3);
  });

  it('heeft bij elke sprong ruimte over', () => {
    const height = 0.8 * JUMP_HEIGHT;
    for (const [from, to] of [...course.route.slice(1).map((id, i) => [course.route[i]!, id] as const), ...course.shortcuts.map((s) => [s.from, s.to] as const)]) {
      const [a, b] = [obstacleOf(course, from), obstacleOf(course, to)];
      const rise = topOf(empty, b) - topOf(empty, a);
      expect(rise, `${from} naar ${to} omhoog`).toBeLessThan(height);
      const { off, land } = hop(a, b);
      const time = (Math.sqrt(2 * 9.5 * JUMP_HEIGHT) + Math.sqrt(2 * 9.5 * (JUMP_HEIGHT - Math.max(0, rise)))) / 9.5;
      const reach = time * (mustRun(from, to) ? 2.8 : 1.7);
      expect(Math.hypot(land.x - off.x, land.z - off.z) / reach, `${from} naar ${to} opzij`).toBeLessThan(0.9);
    }
  });

  /** Alle plekken op de grond waar je kunt staan, om de 20 cm. */
  const standing: { x: number; z: number }[] = [];
  for (let x = -5.8; x < 5.9; x += 0.2) for (let z = -9.8; z < 9.9; z += 0.2) {
    const y = floorOf(empty, x, z);
    const free = resolveCollisions(x, z, PIGEON_RADIUS, map, y);
    if (Math.hypot(free.x - x, free.z - z) < 1e-6) standing.push({ x, z });
  }

  /** Ook boven op wat er al in de tuin stond, als je daar vanaf de grond op kunt springen: een tuinstoel, en vandaar de tafel. */
  const perches = standing.map((spot) => ({ ...spot, y: floorOf(empty, spot.x, spot.z) }));
  let higher: { x: number; z: number; y: number }[] = [];
  for (let x = -5.8; x < 5.9; x += 0.1) for (let z = -9.8; z < 9.9; z += 0.1) for (const top of [0.6, 1.02, 2]) {
    const y = groundHeight(x, z, top, empty);
    const free = resolveCollisions(x, z, PIGEON_RADIUS, map, y);
    if (y > floorOf(empty, x, z) + 0.05 && Math.hypot(free.x - x, free.z - z) < 1e-6) higher.push({ x, z, y });
  }
  for (let more = true; more;) {
    const now = higher.filter((spot) => perches.some(({ x, y, z }) => Math.hypot(x - spot.x, z - spot.z) < 1 && y > spot.y - JUMP_HEIGHT - 0.03));
    more = now.length > 0;
    perches.push(...now);
    higher = higher.filter((spot) => !now.includes(spot));
  }

  it('kun je vanaf de grond of de tuinset alleen bij de start op', () => {
    const climbed = new Set<string>();
    for (const { x, y, z } of perches) for (let turn = 0; turn < 8; turn++) {
      const input = { ...NO_INPUT, moveX: Math.sin((turn * Math.PI) / 4), moveZ: Math.cos((turn * Math.PI) / 4), sprint: true };
      let state = at(map, x, y, z);
      for (let i = 0; i < 30; i++) {
        state = stepPigeon(state, { ...input, jump: true }, map);
        if (state.vy === 0) for (const o of course.obstacles) if (standsOn(empty, o, state)) climbed.add(o.id);
        // Eenmaal op de opstap ga je gewoon de baan op.
        if (climbed.size && course.entry.some((id) => standsOn(empty, obstacleOf(course, id), state))) break;
      }
    }
    expect([...climbed].filter((id) => !course.entry.includes(id))).toEqual([]);
  });

  it('zit je na een val nergens klem: overal vandaan loop je terug naar de start', () => {
    // Van plek naar plek over de grond, zonder te springen.
    const key = (x: number, z: number) => `${Math.round(x * 5)},${Math.round(z * 5)}`;
    const open = new Map(standing.map((spot) => [key(spot.x, spot.z), spot]));
    const { start } = course;
    const queue = [[...open.values()].reduce((a, b) => (Math.hypot(a.x - start.x, a.z - start.z) < Math.hypot(b.x - start.x, b.z - start.z) ? a : b))];
    const seen = new Set([key(queue[0]!.x, queue[0]!.z)]);
    while (queue.length) {
      const { x, z } = queue.pop()!;
      for (const [dx, dz] of [[0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]] as const) {
        const next = key(x + dx, z + dz);
        if (!open.has(next) || seen.has(next)) continue;
        seen.add(next);
        queue.push(open.get(next)!);
      }
    }
    // Laat overal waar je vanaf de baan kunt vallen een dier los, ook naast en tussen de spullen.
    const stuck: string[] = [];
    for (let x = -5.8; x < 5.9; x += 0.1) for (let z = -9.8; z < 9.9; z += 0.1) {
      if (!course.obstacles.some((o) => Math.hypot(Math.max(0, Math.abs(x - o.x) - o.w / 2), Math.max(0, Math.abs(z - o.z) - o.d / 2)) < 1.5)) continue;
      let state = at(map, x, 4, z);
      for (let i = 0; i < 60; i++) state = stepPigeon(state, idle(state), map);
      const floor = floorOf(empty, state.x, state.z);
      if (state.y > floor + 0.05) continue;
      const near = [0, 1, 2, 3, 4, 5, 6, 7].some((turn) => {
        let walker = state;
        for (let i = 0; i < 24; i++) {
          if (seen.has(key(walker.x, walker.z))) return true;
          walker = stepPigeon(walker, { ...NO_INPUT, moveX: Math.sin((turn * Math.PI) / 4), moveZ: Math.cos((turn * Math.PI) / 4) }, map);
        }
        return false;
      });
      if (!near) stuck.push(`${x.toFixed(1)}, ${z.toFixed(1)}`);
    }
    expect(stuck).toEqual([]);
  });

  it('zet je na een val goed neer op elk controlepunt', () => {
    course.checkpoints.forEach((id, i) => {
      const { x, y, z, yaw } = respawnAt(empty, course, i + 1);
      let state = at(map, x, y, z, yaw);
      for (let k = 0; k < 10; k++) state = stepPigeon(state, idle(state), map);
      expect(standsOn(empty, obstacleOf(course, id), state)).toBe(true);
    });
  });

  it('houdt de camera onderweg genoeg afstand', () => {
    const rig = new CameraRig();
    const { yaw: first } = course.start;
    let yaw = first;
    let [close, count] = [0, 0];
    rig.jump(0.15);
    play(empty, map, course, course.route, beginning(), {
      pause: 0.2, runs: mustRun, watch: (state, goal) => {
        const [dx, dz] = [goal.x - state.x, goal.z - state.z];
        const wanted = Math.hypot(dx, dz) > 0.15 ? Math.atan2(-dx, -dz) : yaw;
        yaw += Math.max(-0.1, Math.min(0.1, Math.atan2(Math.sin(wanted - yaw), Math.cos(wanted - yaw))));
        rig.update(map, state, yaw, 0.3, 1, STEP);
        count++;
        if (Math.hypot(rig.position.x - state.x, rig.position.y - state.y - 0.4, rig.position.z - state.z) < 0.9) close++;
      },
    });
    expect(close / count).toBeLessThan(0.05);
  });
});

describe('beeld van de parkourbaan', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is overal net zo solide als het eruitziet', async () => {
    vi.stubGlobal('document', { createElement: fakeCanvas });
    const { buildCourse } = await import('../src/render/course');
    expect(findGaps(buildCourse(emptyField, course), parkourField).join('\n')).toBe('');
  });
});
