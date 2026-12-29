import { describe, expect, it } from 'vitest';
import { goals } from '../src/maps/football';
import { garden, layout } from '../src/maps/garden';
import { toWorld, isOver } from '../src/sim/shape';
import { CameraRig } from '../src/sim/cameraRig';
import { MAX_PLAYERS } from '../src/sim/lobby';
import { NO_INPUT, PIGEON_RADIUS, resolveCollisions, spawnPigeon, stepPigeon } from '../src/sim/pigeon';
import { bowlBoard, cloth } from '../src/maps/gardenThings';
import { NAME_BOARD, beforeCage } from '../src/maps/layout';
import { CHOICES } from '../src/sim/modes';
import { walkTo } from './walk';

const { bowls, sign } = layout;
type Bowl = { x: number; z: number; turn: number; reach: number; size?: number; lift?: number };
const all = Object.entries<Bowl>(bowls);
const gap = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/** Een plek naast of voor een bak, meegedraaid met die bak. */
const beside = ({ x, z, turn, size = 1 }: Bowl, right: number, forward: number) =>
  toWorld({ kind: 'box', x, z, turn, halfW: 0, halfD: 0, height: 0 }, right * size, forward * size);

/** Punten verspreid over de voorkant van een bordje. */
const boardOf = (bowl: Bowl) => [-0.3, 0, 0.3].flatMap((right) => [0.34, 0.5, 0.66].map((y) => ({ ...beside(bowl, right, bowlBoard.front + 0.02), y: y * (bowl.size ?? 1) + (bowl.lift ?? 0) })));

/** Waar de camera staat als je net op het kleed bent geland. */
function cameraAt(index: number, side: number, yaw = garden.spawn.yaw) {
  const rig = new CameraRig();
  const start = spawnPigeon(garden, index);
  for (let i = 0; i < 120; i++) rig.update(garden, start, yaw, 0.24, side, 1 / 60);
  return rig;
}

describe('plekken van de voerbakken', () => {
  it('hebben Start naast de zandbak, Dier links tussen het kleed en het veldje en Instellingen bij de kamercode', () => {
    expect(gap(bowls.start, layout.sandbox)).toBeLessThan(1.6);
    const { rug, pitch } = layout;
    expect(bowls.animal.x).toBeLessThan(rug.x - 1);
    expect(bowls.animal.z).toBeLessThan(rug.z - rug.depth / 2 - 0.8);
    expect(bowls.animal.z).toBeGreaterThan(pitch.z + pitch.width / 2 + 0.6);
    // Vanaf het kleed ben je er in een paar passen.
    for (let player = 0; player < MAX_PLAYERS; player++) expect(gap(spawnPigeon(garden, player), bowls.animal)).toBeLessThan(3.8);
    for (const [, bowl] of all) if (bowl !== bowls.settings) expect(gap(bowl, sign)).toBeGreaterThan(gap(bowls.settings, sign));
    expect(gap(bowls.settings, sign)).toBeLessThan(2.3);
  });

  it('hebben Instellingen tussen de kamercode en het bankje, waar je aan alle kanten langs kunt', () => {
    const { settings } = bowls;
    expect(settings.z).toBeGreaterThan(sign.z);
    expect(settings.z).toBeLessThan(layout.bench.z);
    expect(settings.x).toBeLessThan(-4.8);
    const code = garden.interactables.find(({ id }) => id === 'sign')!;
    expect(gap(settings, code)).toBeGreaterThan(settings.reach + code.reach);
    // Een rondje achter het bordje langs en weer terug, vanaf het bord met de kamercode tot tussen bak en bankje.
    const around = [[-5.6, 1], [-5.7, 1.7], [-5.74, 2.67], [-5.1, 2.7], [-4.5, 2.5], [-4.5, 1.4], [-5.6, 1]].map(([x, z]) => ({ x: x!, z: z! }));
    let state = { ...spawnPigeon(garden, 0), ...around[0]! };
    for (const goal of [...around, ...[...around].reverse()]) {
      for (let i = 0; i < 90 && gap(state, goal) > 0.08; i++) {
        const yaw = Math.atan2(state.x - goal.x, state.z - goal.z);
        state = stepPigeon(state, { ...NO_INPUT, yaw, moveX: -Math.sin(yaw) * 0.5, moveZ: -Math.cos(yaw) * 0.5 }, garden);
      }
      expect(gap(state, goal), `${goal.x}, ${goal.z}`).toBeLessThan(0.1);
    }
  });

  it('hebben cirkels die elkaar niet raken, ook niet met die van de kooien en de kamercode', () => {
    const spots = garden.interactables;
    for (const [i, one] of spots.entries()) for (const other of spots.slice(i + 1)) {
      if (CHOICES.some((id) => id === one.id) && CHOICES.some((id) => id === other.id)) continue;
      expect(gap(one, other), `${one.id} en ${other.id}`).toBeGreaterThan(one.reach + other.reach);
    }
  });

  it('laten vanaf het kleed het krijtbord vrij', () => {
    const { x, z, turn } = layout.scoreboard;
    for (let player = 0; player < MAX_PLAYERS; player++) for (const side of [1, -1]) {
      const { position } = cameraAt(player, side);
      for (const right of [-0.2, 0, 0.2]) for (const y of [0.2, 0.35, 0.55]) {
        const point = toWorld({ kind: 'box', x, z, turn, halfW: 0, halfD: 0, height: 0 }, right, 0.17);
        for (let i = 1; i < 300; i++) {
          const at = (from: number, to: number) => from + ((to - from) * i) / 300;
          const [along, up, deep] = [at(position.x, point.x), at(position.y, y), at(position.z, point.z)];
          expect(garden.colliders.some((c) => up < c.height && up > (c.base ?? 0) && isOver(c, along, deep, 0)), `${player} ${side} ${right} ${y} bij ${along.toFixed(2)}, ${deep.toFixed(2)}`).toBe(false);
        }
      }
    }
  });

  it('laten vanaf het kleed ook de kamercode vrij', () => {
    for (let player = 0; player < MAX_PLAYERS; player++) for (const side of [1, -1]) {
      const { position } = cameraAt(player, side, 1);
      for (const z of [-0.55, 0, 0.55]) for (const y of [0.5, 0.75]) {
        for (let i = 1; i < 300; i++) {
          const at = (from: number, to: number) => from + ((to - from) * i) / 300;
          const [x, height, depth] = [at(position.x, sign.x + 0.06), at(position.y, y), at(position.z, sign.z + z)];
          expect(garden.colliders.some((c) => height < c.height && height > (c.base ?? 0) && isOver(c, x, depth, 0)), `${player} ${side} ${z} ${y} bij ${x.toFixed(2)}, ${depth.toFixed(2)}`).toBe(false);
        }
      }
    }
  });

  it('geven iedereen tegelijk plek om Start', () => {
    const { x, z, reach } = bowls.start;
    const places = Array.from({ length: 48 }, (_, i) => (i * Math.PI) / 24)
      .map((angle) => ({ x: x + Math.sin(angle) * reach * 0.9, z: z + Math.cos(angle) * reach * 0.9 }))
      .filter((spot) => gap(resolveCollisions(spot.x, spot.z, PIGEON_RADIUS, garden), spot) === 0);
    const standing: { x: number; z: number }[] = [];
    for (const spot of places) if (standing.every((other) => gap(other, spot) > PIGEON_RADIUS * 2)) standing.push(spot);
    expect(standing.length).toBeGreaterThanOrEqual(MAX_PLAYERS);
  });

  it('staan op vlakke grond, met hun bordjes', () => {
    for (const bowl of Object.values<Bowl>(bowls)) {
      for (const right of [-0.34, 0, 0.34]) for (const forward of [-0.38, 0, 0.3]) {
        const { x, z } = beside(bowl, right, forward);
        expect(garden.terrain(x, z)).toBeLessThan(0.005);
      }
    }
  });

  it.each([['rechter', 1], ['linker', -1]])('zijn vanaf het kleed allemaal te lezen, over de %s schouder', (_, side) => {
    for (let player = 0; player < MAX_PLAYERS; player++) {
      const { position, yaw } = cameraAt(player, side);
      for (const [name, bowl] of all) {
        for (const point of boardOf(bowl)) {
          const steps = 300;
          for (let i = 1; i < steps; i++) {
            const at = (from: number, to: number) => from + ((to - from) * i) / steps;
            const [x, y, z] = [at(position.x, point.x), at(position.y, point.y), at(position.z, point.z)];
            const blocker = garden.colliders.find((c) => y < c.height && y > (c.base ?? 0) && isOver(c, x, z, 0));
            if (blocker) expect(blocker, `${name} vanaf startplek ${player}`).toBeUndefined();
          }
          // Binnen beeld op een breed scherm: ruim 46 graden naar elke kant.
          // Instellingen staat bewust langs de schutting, naast het bord met de kamercode. Daarvoor kijk je even opzij.
          if (name === 'settings') continue;
          const angle = Math.atan2(position.x - point.x, position.z - point.z) - yaw;
          expect(Math.abs(angle), `${name} vanaf startplek ${player}`).toBeLessThan(0.93);
        }
        // En je kijkt er nooit scherp van opzij tegenaan.
        const askew = Math.atan2(position.x - bowl.x, position.z - bowl.z) - bowl.turn;
        expect(Math.abs(askew), name).toBeLessThan(0.7);
      }
    }
  });
});

describe('de naamborden boven de kooien', () => {
  /** Hoeken en midden van de voorkant van een bord. */
  const cornersOf = (id: (typeof CHOICES)[number]) => {
    const { turn } = layout.cages[id];
    const { x, z } = beforeCage(layout.cages[id], NAME_BOARD.thick - NAME_BOARD.back);
    return [-1, 0, 1].flatMap((side) => [0.1, 0.9].map((up) => ({
      side, x: x + Math.cos(turn) * side * NAME_BOARD.width * 0.47, z: z - Math.sin(turn) * side * NAME_BOARD.width * 0.47, y: NAME_BOARD.base + NAME_BOARD.height * up,
    })));
  };

  it.each([['rechter', 1], ['linker', -1]])('staan vanaf het kleed nergens achter en niet voor elkaar, over de %s schouder', (_, side) => {
    for (let player = 0; player < MAX_PLAYERS; player++) {
      const { position, yaw } = cameraAt(player, side);
      let before = -Infinity;
      for (const id of CHOICES) {
        const angles: number[] = [];
        for (const point of cornersOf(id)) {
          for (let i = 1; i < 400; i++) {
            const at = (from: number, to: number) => from + ((to - from) * i) / 400;
            const [x, y, z] = [at(position.x, point.x), at(position.y, point.y), at(position.z, point.z)];
            const blocker = garden.colliders.find((c) => y < c.height && y > (c.base ?? 0) && isOver(c, x, z, 0));
            if (blocker) expect(blocker, `${id} vanaf startplek ${player}`).toBeUndefined();
          }
          const angle = Math.atan2(point.x - position.x, position.z - point.z) + yaw;
          angles.push(angle);
          expect(Math.abs(angle), `${id} vanaf startplek ${player}`).toBeLessThan(0.93);
        }
        expect(Math.min(...angles), `${id} vanaf startplek ${player}`).toBeGreaterThan(before);
        before = Math.max(...angles);
      }
    }
  });
});

describe('de open tuin', () => {
  const walks = (from: { x: number; z: number }, to: { x: number; z: number }) => walkTo(garden, { ...spawnPigeon(garden, 0), ...from }, to, (at) => gap(at, to) < 0.12);

  it('heeft een vrij gazon in het midden, op de doelen, het krijtbord en de voerbak Dier na', () => {
    const things = [...goals, layout.scoreboard, bowls.animal];
    for (let x = -3.8; x <= 1; x += 0.2) for (let z = -2.6; z <= 1.8; z += 0.2) {
      if (things.some((thing) => gap(thing, { x, z }) < 0.9)) continue;
      expect(resolveCollisions(x, z, PIGEON_RADIUS, garden, garden.terrain(x, z)), `${x}, ${z}`).toEqual({ x, z });
    }
  });

  it('laat je achter de kooien langs, en tussen de hangmat en de schutting door', () => {
    const { cages, hammock } = layout;
    const [left, right] = [beforeCage(cages[CHOICES[0]!], -0.7), beforeCage(cages[CHOICES.at(-1)!], -0.7)];
    expect(walks(left, right)?.metres).toBeLessThan(gap(left, right) * 1.3);
    expect(walks(right, left)?.metres).toBeLessThan(gap(left, right) * 1.3);
    const beside = { x: hammock.x - 0.7, z: hammock.z };
    for (const end of [-1, 1]) {
      const beyond = { x: hammock.x - 0.4, z: hammock.z + end * (cloth.length / 2 + 0.75) };
      expect(walks(beside, beyond), `kant ${end}`).not.toBeNull();
      expect(walks(beyond, beside), `kant ${end}`).not.toBeNull();
    }
  });
});
