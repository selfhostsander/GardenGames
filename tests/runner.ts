import { ROUND_KINDS, obstacleOf, reached, standsOn, topOf, type Course, type Obstacle } from '../src/maps/course';
import type { GameMap } from '../src/maps/types';
import { NO_INPUT, STEP, stepPigeon, type PigeonInput, type PigeonState } from '../src/sim/pigeon';
import { toLocal, toWorld } from '../src/sim/shape';

type Spot = { x: number; z: number };
const round = ({ kind }: Obstacle) => (ROUND_KINDS as readonly string[]).includes(kind);

/** De plek op een ding die het dichtst bij `to` ligt, met `inset` meter ruimte tot de rand. */
export function nearest(o: Obstacle, to: Spot, inset: number): Spot {
  if (round(o)) {
    const [dx, dz] = [to.x - o.x, to.z - o.z];
    const share = Math.min(1, Math.max(0, o.w / 2 - inset) / (Math.hypot(dx, dz) || 1));
    return { x: o.x + dx * share, z: o.z + dz * share };
  }
  const shape = { kind: 'box', x: o.x, z: o.z, halfW: o.w / 2, halfD: o.d / 2, turn: o.turn ?? 0, height: 0 } as const;
  const { dx, dz } = toLocal(shape, to.x, to.z);
  const [w, d] = [Math.max(0, o.w / 2 - inset), Math.max(0, o.d / 2 - inset)];
  return toWorld(shape, Math.max(-w, Math.min(w, dx)), Math.max(-d, Math.min(d, dz)));
}

/** Waar je afzet en waar je landt. */
export function hop(from: Obstacle, to: Obstacle): { off: Spot; land: Spot } {
  let off: Spot = from;
  let land: Spot = to;
  for (let i = 0; i < 12; i++) [off, land] = [nearest(from, land, 0.06), nearest(to, off, 0.12)];
  return { off, land };
}

export interface Run { state: PigeonState; seconds: number; failed: string | null; had: number }
interface Options {
  /** Zoveel van zijn snelheid gebruikt de speler. */
  pace?: number;
  /** Zoveel seconden denkt hij na voor elke sprong. */
  pause?: number;
  /** De sprongen waarvoor hij rent. */
  runs?: (from: string, to: string) => boolean;
  watch?: (state: PigeonState, goal: Spot) => void;
  /** Speelt een echte ronde: deze stuurt zelf het dier aan. */
  drive?: (input: PigeonInput) => PigeonState;
}

/** Een nagespeelde speler: loopt naar de rand, springt, en stuurt bij in de lucht. Hij gebruikt alleen gewone knoppen. */
export function play(empty: GameMap, map: GameMap, course: Course, ids: readonly string[], state: PigeonState, { pace = 1, pause = 0, runs = () => false, watch, drive = (input) => stepPigeon(state, input, map) }: Options = {}): Run {
  let steps = 0;
  let had = 0;
  const step = (goal: Spot, jump: boolean, sprint: boolean) => {
    const [dx, dz] = [goal.x - state.x, goal.z - state.z];
    const far = Math.hypot(dx, dz);
    // Dichtbij laat hij de joystick wat los, dan schiet hij niet door.
    const push = Math.min(1, far / (sprint ? 0.4 : 0.22)) * pace;
    const yaw = far > 0.1 ? Math.atan2(-dx, -dz) : state.yaw + state.head;
    state = drive({ ...NO_INPUT, moveX: far ? (dx / far) * push : 0, moveZ: far ? (dz / far) * push : 0, yaw, jump, sprint });
    had = reached(empty, course, had, state);
    steps++;
    watch?.(state, goal);
  };
  const done = (failed: string | null): Run => ({ state, seconds: steps * STEP, failed, had });
  const lands = (goal: Spot, to: Obstacle, sprint: boolean) => {
    step(goal, true, sprint);
    for (let i = 0; i < 45 && (state.vy !== 0 || !standsOn(empty, to, state)); i++) step(goal, false, sprint);
    return standsOn(empty, to, state);
  };

  let from: Obstacle | null = null;
  for (const id of ids) {
    const to = obstacleOf(course, id);
    if (!from) {
      // Vanaf de grond: loop ernaartoe tot hij ertegenaan staat.
      const edge = nearest(to, state, 0.12);
      for (let i = 0; i < 300 && Math.hypot(edge.x - state.x, edge.z - state.z) > 0.4; i++) step(edge, false, false);
      if (!lands(edge, to, false)) return done(`start naar ${id}`);
    } else {
      const { off, land } = hop(from, to);
      const sprint = runs(from.id, id);
      if (sprint) {
        // Een aanloop, zover als er plek is.
        const long = Math.hypot(land.x - off.x, land.z - off.z);
        const back = nearest(from, { x: off.x - ((land.x - off.x) / long) * 0.6, z: off.z - ((land.z - off.z) / long) * 0.6 }, 0.06);
        for (let i = 0; i < 120 && Math.hypot(back.x - state.x, back.z - state.z) > 0.04; i++) step(back, false, false);
      }
      for (let i = 0; i < pause / STEP; i++) step(state, false, false);
      const ahead = { x: land.x - off.x, z: land.z - off.z };
      const isPast = () => (state.x - off.x) * ahead.x + (state.z - off.z) * ahead.z >= -0.02 * Math.hypot(ahead.x, ahead.z);
      for (let i = 0; i < 400 && !(isPast() && (sprint || Math.hypot(off.x - state.x, off.z - state.z) < 0.08)); i++) step(sprint ? land : off, false, sprint);
      if (!lands(land, to, sprint)) return done(`${from.id} naar ${id}, op ${[state.x, state.y, state.z].map((n) => n.toFixed(2))}, bovenkant ${topOf(empty, to).toFixed(2)}`);
    }
    from = to;
  }
  return done(null);
}
