import type { PigeonState } from './pigeon';

/** Zoveel seconden is een dier drijfnat na een straal water. In de laatste schudt het zich droog. */
export const WET_TIME = 7;
export const SHAKE_TIME = 1.1;
/** Zo lang glijdt het weg, met hoeveel grip het begint, en hoe hard het dan gaat. Nooit harder dan rennen: dat kan elke botsing aan. */
export const SLIP_TIME = 0.9;
const LEAST_GRIP = 0.24;
const SLIDE_SPEED = 2.7;
/** Zoveel van zijn eigen vaart houdt het dier. */
const KEPT = 0.3;

/** Een duw van het water: de richting over de grond (samen lengte 1) en hoe hard, van 0 tot 1. */
export interface Push { x: number; z: number; strength: number }

/** Hoeveel grip een dier heeft. Zonder water is dat 1. */
export function gripOf(wet: number): number {
  const slid = WET_TIME - wet;
  return slid >= SLIP_TIME ? 1 : LEAST_GRIP + (1 - LEAST_GRIP) * Math.max(0, slid / SLIP_TIME) ** 3;
}

/** Het dier wordt nat en glijdt met de straal mee. Verandert de oude toestand niet. */
export function soak(state: PigeonState, { x, z, strength }: Push): PigeonState {
  const speed = SLIDE_SPEED * (0.6 + 0.4 * strength);
  const [vx, vz] = [state.vx * KEPT + x * speed, state.vz * KEPT + z * speed];
  const most = Math.min(1, SLIDE_SPEED / Math.hypot(vx, vz));
  return { ...state, vx: vx * most, vz: vz * most, wet: WET_TIME };
}

/** Hoe hard het dier zich nu droog schudt, van 0 tot 1. */
export const shakeOff = (wet: number): number => (wet > 0 && wet < SHAKE_TIME ? Math.sin((wet / SHAKE_TIME) * Math.PI) ** 0.6 : 0);
/** Hoe nat het dier eruitziet, van 0 tot 1. Tijdens het schudden droogt het op. */
export const soaked = (wet: number): number => Math.min(1, wet / SHAKE_TIME);
