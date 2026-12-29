import { describe, expect, it } from 'vitest';
import { roadSteer, withHelp } from '../src/input/roadHelp';
import { FEELS, STEER_FEELS, TiltWheel, type SteerFeel } from '../src/input/tilt';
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

const carAt = (at: number, turned = 0, aside = 0): Driving => {
  const { x, z, yaw } = spotAt(track.line, at, aside);
  return { x, z, y: map.terrain(x, z), yaw: yaw + turned, head: 0, vx: 0, vz: 0, vy: 0, peckLeft: 0, pecks: 0, slowLeft: 0, carries: false, life: 0, stamina: null, ...NO_EMOTE, car: freshCar() };
};
const speedOf = ({ yaw, vx, vz }: Driving) => -Math.sin(yaw) * vx - Math.cos(yaw) * vz;
/** Eén stap met vol gas en zoveel eigen stuur. */
const go = (car: Driving, own: number, feel: SteerFeel) =>
  stepCar(car, { ...NO_INPUT, moveX: withHelp(own, roadSteer({ ...car, speed: speedOf(car) }, track), FEELS[feel].help) / DRIVE_SHARE, moveZ: -1 / DRIVE_SHARE }, map);

describe('de hulp bij het sturen', () => {
  it('draait terug naar de weg, en doet recht op de weg bijna niets', () => {
    const at = (turned: number) => roadSteer({ ...carAt(STRAIGHT, turned), speed: 6 }, track);
    expect(at(0)).toBeCloseTo(0, 1);
    // Naar links gedraaid, dus terug naar rechts.
    expect(at(0.3)).toBeGreaterThan(0.3);
    expect(at(-0.3)).toBeLessThan(-0.3);
  });

  it('doet niets als je stilstaat, achteruitrijdt of een andere kant op wilt', () => {
    expect(roadSteer({ ...carAt(STRAIGHT, 0.3), speed: 0 }, track)).toBe(0);
    expect(roadSteer({ ...carAt(STRAIGHT, 0.3), speed: -2 }, track)).toBe(0);
    for (const turned of [1.7, -1.7, Math.PI]) expect(roadSteer({ ...carAt(STRAIGHT, turned), speed: 6 }, track)).toBeCloseTo(0);
  });

  it('laat jou de baas: helemaal ingestuurd telt alleen jouw stuur', () => {
    for (const { help } of Object.values(FEELS)) for (const road of [-1, 0, 1]) for (const own of [-1, 1]) expect(withHelp(own, road, help)).toBe(own);
    for (let own = -1; own <= 1; own += 0.1) for (const road of [-1, 1]) expect(Math.abs(withHelp(own, road, FEELS.calm.help))).toBeLessThanOrEqual(1);
  });

  it('laat je uitwijken: binnen een seconde rijd je een meter opzij, en daar blijf je', () => {
    for (const feel of STEER_FEELS) for (const side of [-1, 1]) {
      let car = carAt(STRAIGHT, 0, -side * 0.5);
      for (let i = 0; i < 30; i++) car = go(car, 0, feel);
      const before = placeOn(track, car.x, car.z).aside;
      for (let i = 0; i < 24; i++) car = go(car, side * 0.45, feel);
      const { aside } = placeOn(track, car.x, car.z);
      expect((aside - before) * side).toBeGreaterThan(1);
    }
  });

  it('laat je de korte weg nemen', () => {
    const { from, to, line } = track.shortcut!;
    const [own, end] = [track.length, line.at(-1)!.at];
    let car = carAt(from - 6);
    let short = 0;
    for (let i = 0; i < 6 / STEP; i++) {
      const { at, isShortcut } = placeOn(track, car.x, car.z);
      if (isShortcut) short++;
      if (at > to + 1) break;
      const goal = isShortcut ? spotAt(line, Math.min(end, ((at - from) / (to - from)) * end + 2)) : at + 2.5 > from && at < to - 3 ? spotAt(line, Math.max(0.01, at + 2.5 - from)) : spotAt(track.line, (at + 2.5) % own);
      const turn = -wrapAngle(Math.atan2(car.x - goal.x, car.z - goal.z) - car.yaw);
      car = go(car, Math.max(-0.9, Math.min(0.9, turn * 2)), 'normal');
    }
    expect(short * STEP).toBeGreaterThan(0.5);
  });
});

describe('sturen met gewone handen', () => {
  /** Rijdt een halve minuut met handen die te laat zijn, trillen en afdwalen, en te veel of te weinig sturen. */
  function drive(feel: SteerFeel, { late, drifts, shakes, eager }: { late: number; drifts: number; shakes: number; eager: number }, seed: number) {
    let dice = seed;
    const random = () => (dice = (dice * 16807) % 2147483647) / 2147483647;
    const spread = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
    const wheel = new TiltWheel();
    wheel.fullLock = FEELS[feel].fullLock;
    let car = carAt(STRAIGHT);
    let [hands, drift, off, turning] = [0, 0, 0, 0];
    const plans: number[] = [];
    const steps = Math.round(30 / STEP);
    for (let i = 0; i < steps; i++) {
      const place = placeOn(track, car.x, car.z);
      if (!place.isOn) off++;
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
      car = go(car, wheel.steer, feel);
      turning = wrapAngle(car.yaw - yaw) / STEP;
    }
    return off / steps;
  }

  it.each([
    ['rustige', { late: 0.2, drifts: 0.7, shakes: 0.3 }],
    ['gewone', { late: 0.27, drifts: 1.5, shakes: 0.5 }],
    ['onhandige', { late: 0.33, drifts: 2.5, shakes: 1 }],
  ])('blijft met %s handen op de baan, of je nu veel of weinig stuurt', (_name, hands) => {
    for (const eager of [45, 70]) for (const seed of [3, 991]) expect(drive('normal', { ...hands, eager }, seed)).toBeLessThan(0.05);
  });

  it('blijft bij Rustig ook met kinderhanden op de baan', () => {
    for (const eager of [25, 45, 70]) for (const seed of [3, 991]) expect(drive('calm', { late: 0.38, drifts: 3.5, shakes: 1.5, eager }, seed)).toBeLessThan(0.05);
  });

  it('rijdt bij Gewoon de bochten niet vanzelf: zonder te sturen raak je van de baan', () => {
    expect(drive('normal', { late: 0.27, drifts: 1.5, shakes: 0.5, eager: 0 }, 3)).toBeGreaterThan(0.05);
  });
});
