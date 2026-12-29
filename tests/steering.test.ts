import { describe, expect, it } from 'vitest';
import { TiltWheel, type SteerFeel } from '../src/input/tilt';
import { roundMaps } from '../src/maps/rounds';
import { placeOn, spotAt } from '../src/maps/track';
import { NO_EMOTE } from '../src/sim/emotes';
import { NO_INPUT, STEP, wrapAngle } from '../src/sim/pigeon';
import { DRIVE_SHARE, freshCar, stepCar, type Driving } from '../src/sim/raceCar';

const map = roundMaps.race;
const { track } = map;
const RAD = Math.PI / 180;
/** Een lang recht stuk begint op de finish. */
const STRAIGHT = 2;

const carAt = (at: number): Driving => {
  const { x, z, yaw } = spotAt(track.line, at);
  return { x, z, y: map.terrain(x, z), yaw, head: 0, vx: 0, vz: 0, vy: 0, peckLeft: 0, pecks: 0, slowLeft: 0, carries: false, life: 0, stamina: null, ...NO_EMOTE, car: freshCar() };
};
/** Eén stap met zoveel stuur en gas. */
const go = (car: Driving, steer: number, gas = 1) => stepCar(car, { ...NO_INPUT, moveX: steer / DRIVE_SHARE, moveZ: -gas / DRIVE_SHARE }, map);

describe('de auto', () => {
  it('stuurt nooit zelf mee: zonder te sturen rijd je overal rechtdoor, ook voor een bocht', () => {
    for (let at = 1; at < track.length; at += 3) {
      let car = carAt(at);
      const { yaw } = car;
      // Tot hij ergens tegenaan rijdt.
      for (let i = 0; i < 20 && placeOn(track, car.x, car.z).isOn; i++) {
        car = go(car, 0);
        expect(wrapAngle(car.yaw - yaw)).toBeCloseTo(0, 9);
      }
    }
  });
});

describe('sturen met gewone handen', () => {
  /** Rijdt een halve minuut met handen die te laat zijn, trillen en afdwalen, en te veel of te weinig sturen. */
  function drive(feel: SteerFeel, { late, drifts, shakes, eager }: { late: number; drifts: number; shakes: number; eager: number }, seed: number) {
    let dice = seed;
    const random = () => (dice = (dice * 16807) % 2147483647) / 2147483647;
    const spread = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
    const wheel = new TiltWheel();
    wheel.sense = feel;
    let car = carAt(STRAIGHT);
    let [hands, drift, off, lost, turning] = [0, 0, 0, 0, 0];
    const plans: number[] = [];
    const steps = Math.round(30 / STEP);
    for (let i = 0; i < steps; i++) {
      const place = placeOn(track, car.x, car.z);
      if (!place.isOn) off++;
      lost = place.isOn ? 0 : lost + STEP;
      // Wie de weg kwijt is, wordt teruggezet.
      if (lost > 3) [car, lost, turning] = [carAt(place.at || 0.01), 0, 0];
      const goal = spotAt(track.line, (place.at + 3.2) % track.length);
      // Een mens telt mee dat de auto al aan het draaien is.
      const turn = -wrapAngle(Math.atan2(car.x - goal.x, car.z - goal.z) - car.yaw - turning * late * 0.6);
      plans.push(Math.max(-50, Math.min(50, turn * eager)));
      hands += Math.max(-5, Math.min(5, (plans[Math.max(0, i - Math.round(late / STEP))]! - hands) * 0.35));
      drift += (-drift * STEP) / 0.5 + spread() * drifts * Math.sqrt(4 * STEP);
      // Liggend, half achterover.
      const [lean, held] = [45 * RAD, (hands + drift + shakes * Math.sin(i * STEP * 50)) * RAD];
      const [right, up, out] = [-Math.sin(held) * Math.cos(lean), Math.cos(held) * Math.cos(lean), Math.sin(lean)];
      wheel.feel(Math.atan2(up, Math.hypot(right, out)) / RAD, Math.atan(-right / out) / RAD, 0, i * STEP);
      const { yaw } = car;
      // Voor een scherpe bocht laat je het gas los.
      car = go(car, wheel.steer, Math.abs(plans[Math.max(0, i - Math.round(late / STEP))]!) > 0.7 * eager ? 0.45 : 1);
      turning = wrapAngle(car.yaw - yaw) / STEP;
    }
    return off / steps;
  }

  it.each([
    ['rustige', { late: 0.2, drifts: 0.7, shakes: 0.3 }, 0.05],
    ['gewone', { late: 0.27, drifts: 1.5, shakes: 0.5 }, 0.15],
  ])('is met %s handen te doen, zonder dat de auto helpt', (_name, hands, most) => {
    const seeds = [3, 77, 991, 4242];
    expect(seeds.reduce((sum, seed) => sum + drive('normal', { ...hands, eager: 70 }, seed), 0) / seeds.length).toBeLessThan(most);
  });
});
