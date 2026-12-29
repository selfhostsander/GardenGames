import { describe, expect, it } from 'vitest';
import { Pedals } from '../src/input/pedals';
import { DEAD_ZONE, FEELS, MAX_REST, STEER_FEELS, TiltWheel, steerAt, tiltOf } from '../src/input/tilt';

const RAD = Math.PI / 180;
const FULL_LOCK = FEELS.normal.fullLock;
/**
 * De hoeken die een telefoon meldt. `lean` is hoe ver hij achterover ligt (0 is rechtop, 90 is plat), `wheel` hoeveel graden je hem
 * als een stuur naar rechts draait, en `turned` hoe het beeld gedraaid is.
 */
function held(lean: number, wheel: number, turned: number): { beta: number; gamma: number } {
  const [l, w, t] = [lean * RAD, wheel * RAD, turned * RAD];
  // Waar boven is, eerst op het beeld en dan op de telefoon zelf.
  const [right, up, out] = [-Math.sin(w) * Math.cos(l), Math.cos(w) * Math.cos(l), Math.sin(l)];
  const [x, y] = [right * Math.cos(t) + up * Math.sin(t), -right * Math.sin(t) + up * Math.cos(t)];
  // Zo rekent een browser het terug: beta van -180 tot 180 en gamma van -90 tot 90.
  const gamma = out === 0 ? Math.sign(-x) * 90 : Math.atan(-x / out) / RAD;
  const beta = Math.atan2(y, Math.sign(out || 1) * Math.hypot(x, out)) / RAD;
  return { beta, gamma };
}
const tilt = (lean: number, wheel: number, turned: number) => {
  const { beta, gamma } = held(lean, wheel, turned);
  return tiltOf(beta, gamma, turned)!;
};
const POSES = [['rechtop', 0], ['liggend, bovenkant links', 90], ['liggend, bovenkant rechts', 270], ['ondersteboven', 180]] as const;

describe('hoe schuin je telefoon staat', () => {
  it.each(POSES)('is %s recht als je hem recht houdt', (_name, turned) => {
    for (const lean of [0, 20, 45, 70, 90]) expect(tilt(lean, 0, turned)).toBeCloseTo(0);
  });

  it.each(POSES)('is %s naar rechts positief en naar links even ver negatief', (_name, turned) => {
    for (const lean of [0, 30, 50]) for (const wheel of [5, 15, 25, 40]) {
      expect(tilt(lean, wheel, turned)).toBeGreaterThan(wheel * 0.65);
      expect(tilt(lean, wheel, turned)).toBeLessThan(wheel * 1.2);
      expect(tilt(lean, -wheel, turned)).toBeCloseTo(-tilt(lean, wheel, turned));
    }
  });

  it.each(POSES)('telt %s bij een telefoon die rechtop staat precies de graden', (_name, turned) => {
    expect(tilt(0.01, 20, turned)).toBeCloseTo(20, 1);
  });

  it('kent de echte hoeken van een telefoon', () => {
    // Staand en bijna rechtop, met de rechterkant iets omlaag.
    expect(tiltOf(80, 30, 0)).toBeGreaterThan(3);
    // Plat op tafel, en dan de rechterkant omlaag.
    expect(tiltOf(0, 0, 0)).toBeCloseTo(0);
    expect(tiltOf(0, 15, 0)).toBeGreaterThan(15);
    // Liggend met de bovenkant links: de bovenkant omhoog is een bocht naar rechts, en omgekeerd.
    expect(tiltOf(15, -60, 90)).toBeGreaterThan(10);
    expect(tiltOf(-15, -60, 90)).toBeLessThan(-10);
    expect(tiltOf(15, 60, 270)).toBeLessThan(-10);
  });

  it('springt niet waar de hoeken van de sensor omslaan', () => {
    // Liggend gaat gamma van 90 naar -90 als je de telefoon net voorbij rechtop kantelt, en beta springt dan mee.
    for (const turned of [0, 90, 270]) for (const wheel of [-20, 0, 20]) {
      const before = tilt(0.5, wheel, turned);
      expect(Math.abs(tilt(-0.5, wheel, turned) - before)).toBeLessThan(0.5);
    }
    expect(tiltOf(179.9, 0, 0)).toBeCloseTo(tiltOf(-179.9, 0, 0)!);
    expect(tiltOf(10, 89.9, 270)! - tiltOf(170, -89.9, 270)!).toBeCloseTo(0, 0);
  });

  it.each([[null, null], [null, 3], [3, null], [undefined, undefined], [NaN, 3], [3, Infinity]])('zegt niets bij %s en %s', (beta, gamma) => {
    expect(tiltOf(beta, gamma, 0)).toBeNull();
  });
});

describe('van kantelen naar sturen', () => {
  it('doet niets in de dode zone, en daarna meteen heel weinig', () => {
    for (const degrees of [0, 1, -1, DEAD_ZONE, -DEAD_ZONE]) expect(steerAt(degrees)).toBeCloseTo(0);
    expect(steerAt(DEAD_ZONE + 0.5)).toBeGreaterThan(0);
    expect(steerAt(DEAD_ZONE + 0.5)).toBeLessThan(0.02);
  });

  it('is precies rond het midden en gaat steeds sneller', () => {
    const steps = [6, 12, 18, 24, 30].map((degrees) => steerAt(degrees));
    expect(steps[1]).toBeLessThan(0.2);
    for (let i = 2; i < steps.length; i++) expect(steps[i]! - steps[i - 1]!).toBeGreaterThan(steps[i - 1]! - steps[i - 2]!);
  });

  it('komt nooit voorbij helemaal ingestuurd, ruim voor het beeld omdraait', () => {
    expect([FULL_LOCK, 40, 90, -FULL_LOCK, -170].map((degrees) => steerAt(degrees))).toEqual([1, 1, 1, -1, -1]);
    for (const feel of STEER_FEELS) expect(FEELS[feel].fullLock + MAX_REST).toBeLessThan(45);
  });

  it('stuurt rustig minder ver in dan fel, en helpt dan meer', () => {
    const [calm, normal, sharp] = STEER_FEELS.map((feel) => FEELS[feel]);
    expect(steerAt(15, calm!.fullLock)).toBeLessThan(steerAt(15, normal!.fullLock));
    expect(steerAt(15, normal!.fullLock)).toBeLessThan(steerAt(15, sharp!.fullLock));
    expect(calm!.help).toBeGreaterThan(normal!.help);
    expect(normal!.help).toBeGreaterThan(sharp!.help);
  });

  it('stuurt links en rechts even sterk', () => {
    for (let degrees = 0; degrees < 40; degrees++) expect(steerAt(-degrees)).toBeCloseTo(-steerAt(degrees));
  });
});

describe('je telefoon als stuur', () => {
  /** Houdt de telefoon zoveel seconden vast zoals `pose` zegt, met 60 metingen per seconde. */
  function hold(wheel: TiltWheel, seconds: number, from: number, pose: (time: number) => readonly [wheel: number, turned: number]): number {
    for (let i = 1; i <= Math.round(seconds * 60); i++) {
      const [degrees, turned] = pose(i / 60);
      const { beta, gamma } = held(35, degrees, turned);
      expect(wheel.feel(beta, gamma, turned, from + i / 60)).toBe(true);
    }
    return from + seconds;
  }

  it('begint recht, ook als je hem een beetje scheef houdt', () => {
    const wheel = new TiltWheel();
    expect(wheel.steer).toBe(0);
    let now = hold(wheel, 1, 0, () => [8, 90]);
    expect(wheel.steer).toBeCloseTo(0);
    now = hold(wheel, 1, now, () => [52, 90]);
    expect(wheel.steer).toBe(1);
    hold(wheel, 1, now, () => [-38, 90]);
    expect(wheel.steer).toBe(-1);
  });

  it('zet je weer recht als je daarom vraagt', () => {
    const wheel = new TiltWheel();
    const now = hold(wheel, 1, 0, () => [0, 0]);
    hold(wheel, 2, now, () => [11, 0]);
    expect(wheel.steer).toBeGreaterThan(0.1);
    wheel.center();
    expect(wheel.steer).toBeCloseTo(0);
  });

  it('laat je ruststand nooit zo scheef worden dat je maar één kant op kunt', () => {
    const wheel = new TiltWheel();
    let now = hold(wheel, 3, 0, () => [80, 90]);
    wheel.center();
    now = hold(wheel, 1, now, () => [0, 90]);
    expect(wheel.steer).toBeLessThan(0);
    now = hold(wheel, 1, now, () => [54, 90]);
    expect(wheel.steer).toBe(1);
    hold(wheel, 1, now, () => [-38, 90]);
    expect(wheel.steer).toBe(-1);
  });

  it('volgt je handen binnen een vijfde seconde', () => {
    const wheel = new TiltWheel();
    const now = hold(wheel, 1, 0, () => [0, 90]);
    hold(wheel, 0.2, now, () => [42, 90]);
    expect(wheel.steer).toBeGreaterThan(0.8);
  });

  it('trilt niet mee', () => {
    const wheel = new TiltWheel();
    const now = hold(wheel, 1, 0, () => [0, 90]);
    const seen: number[] = [];
    for (let i = 1; i <= 120; i++) {
      const { beta, gamma } = held(35, 15 + (i % 2 ? 1.5 : -1.5), 90);
      wheel.feel(beta, gamma, 90, now + i / 60);
      if (i > 60) seen.push(wheel.steer);
    }
    expect(Math.max(...seen) - Math.min(...seen)).toBeLessThan(0.06);
  });

  it('is meteen weer waterpas als het beeld omdraait', () => {
    const wheel = new TiltWheel();
    const now = hold(wheel, 1, 0, () => [10, 90]);
    hold(wheel, 1 / 60, now, () => [0, 270]);
    expect(wheel.steer).toBeCloseTo(0);
    hold(wheel, 0.5, now + 1, () => [44, 270]);
    expect(wheel.steer).toBe(1);
  });

  it('slaat een lege meting over en houdt vast wat het wist', () => {
    const wheel = new TiltWheel();
    let now = hold(wheel, 1, 0, () => [0, 90]);
    now = hold(wheel, 1, now, () => [20, 90]);
    const { steer } = wheel;
    expect(wheel.feel(null, null, 90, now + 0.1)).toBe(false);
    expect(wheel.steer).toBe(steer);
    wheel.forget();
    expect(wheel.steer).toBe(0);
  });
});

describe('pedalen en stuurbalk', () => {
  it('geven gas, remmen, en met allebei wint de rem', () => {
    const pedals = new Pedals();
    expect(pedals.gas).toBe(0);
    pedals.press(1, 'gas');
    expect(pedals.gas).toBe(1);
    pedals.press(2, 'brake');
    expect(pedals.gas).toBe(-1);
    expect([pedals.isPressed('gas'), pedals.isPressed('brake')]).toEqual([true, true]);
    pedals.lift(2);
    expect(pedals.gas).toBe(1);
    pedals.lift(1);
    expect(pedals.gas).toBe(0);
  });

  it('laten pas los als de laatste vinger weg is', () => {
    const pedals = new Pedals();
    pedals.press(1, 'gas');
    pedals.press(2, 'gas');
    pedals.lift(1);
    pedals.lift(9);
    expect(pedals.gas).toBe(1);
    pedals.clear();
    expect(pedals.gas).toBe(0);
  });

  it('sturen met je duim, los van de pedalen, en veren terug', () => {
    const pedals = new Pedals();
    pedals.press(1, 'gas');
    pedals.hold(2, 0.02);
    expect(pedals.steer).toBe(0);
    pedals.move(2, 5);
    expect([pedals.steer, pedals.thumb]).toEqual([1, 1]);
    pedals.move(2, -0.8);
    expect(pedals.steer).toBeCloseTo(-1);
    // Een tweede vinger, of een vinger van een pedaal, pakt het stuur niet over.
    pedals.hold(3, 1);
    pedals.move(1, 1);
    expect(pedals.steer).toBeCloseTo(-1);
    pedals.lift(2);
    expect([pedals.steer, pedals.gas]).toEqual([0, 1]);
  });
});
