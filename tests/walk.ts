import type { GameMap } from '../src/maps/types';
import { nextStep } from '../src/sim/path';
import { NO_INPUT, stepPigeon, type PigeonState } from '../src/sim/pigeon';

type Spot = { x: number; z: number };

/**
 * Loopt zoals een speler die weet waar hij heen wil: recht op zijn doel af, en om dingen heen als dat niet kan. Springt nooit.
 * Stopt zodra `there` waar is, en geeft null als dat na 20 seconden nog niet zo is. `metres` is hoe ver hij liep.
 */
export function walkTo(map: GameMap, start: PigeonState, goal: Spot, there: (state: PigeonState) => boolean): { state: PigeonState; metres: number } | null {
  let state = start;
  let metres = 0;
  let step: Spot | null = null;
  for (let i = 0; i < 600; i++) {
    if (there(state)) return { state, metres };
    if (i % 6 === 0) step = nextStep(map, state, goal);
    if (!step) return null;
    const [dx, dz] = [step.x - state.x, step.z - state.z];
    const far = Math.hypot(dx, dz);
    const next = stepPigeon(state, { ...NO_INPUT, moveX: dx / Math.max(far, 0.15), moveZ: dz / Math.max(far, 0.15), yaw: Math.atan2(-dx, -dz) }, map);
    metres += Math.hypot(next.x - state.x, next.z - state.z);
    state = next;
  }
  return null;
}
