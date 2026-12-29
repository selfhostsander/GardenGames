import * as THREE from 'three';
import type { V3 } from '../animals/flesh';
import { smooth } from '../animals/flesh';
import { drum } from '../metric';
import { quality } from '../quality';
import { Sewing, type Dye } from './sewing';

/** De vormen die aan de lijn en aan een dier hetzelfde zijn, en de kleding zoals die aan de lijn hangt. */

const tint = (color: string) => new THREE.Color(color);
export const COLORS = {
  frame: tint('#ee2f86'), lens: tint('#0c0d12'), glare: tint('#5a6478'), rubber: tint('#f6bd0c'), seam: tint('#c98a06'), button: tint('#fff3d0'), band: tint('#dfe4e2'),
  red: tint('#c81f1c'), cream: tint('#f3e8d2'), blue: tint('#2b86d6'), deep: tint('#1a5ca6'), lemon: tint('#ffd92e'), steel: tint('#b9bec4'), wood: tint('#7a4320'),
  night: tint('#444fd0'), moon: tint('#a9b2f5'),
};

export const isFine = () => quality().detail > 0.5;
/** Op een telefoon ongeveer de helft van de vakjes. */
export const cut = (fine: number): number => (isFine() ? fine : Math.max(3, Math.round(fine * 0.55)));
const { cos, sin, PI, abs } = Math;
const TURN = PI * 2;

/** De omtrek van een glas: boven bijna recht, onder rond. Van -1 tot 1. */
const rimOf = (angle: number): readonly [number, number] => {
  const [x, y] = [cos(angle), sin(angle)];
  return [Math.sign(x) * abs(x) ** 0.72 * (y < 0 ? 1 - 0.16 * y * y : 1.02), y > 0 ? 0.82 * abs(y) ** 0.55 : -(abs(y) ** 0.9)];
};

/**
 * Een zonnebril met de neus op `place`, die naar -z kijkt. `half` is hoe ver het midden van een glas opzij zit, `turn` hoe
 * ver de glazen om de kop heen buigen, en `arm` waar de poten achter de kop eindigen.
 */
export function sunglasses(sew: Sewing, { half, wide, high, turn, arm }: { half: number; wide: number; high: number; turn: number; arm: V3 }): void {
  const { frame, lens, glare } = COLORS;
  const thick = wide * 0.135;
  const pink: Dye = { color: frame, rough: 0.28 };
  for (const side of [-1, 1]) {
    // Elk glas draait om de kant van de neus.
    const inner = half - wide;
    const at = (x: number, y: number, z: number): V3 => {
      const along = x * side + wide;
      return [side * (inner + along * cos(turn) + z * sin(turn)), y, along * sin(turn) + z * cos(turn)];
    };
    const n = cut(40);
    sew.sheet(n, 3, (u, v) => {
      const [x, y] = rimOf(u * TURN);
      return at(x * wide * v * 0.97, y * high * v * 0.97, -0.14 * wide * (1 - v * v));
    }, (u, v) => ({ color: lens.clone().lerp(glare, smooth(0.62, 0.72, sin(u * TURN) * v * 0.6 - cos(u * TURN) * v * side * 0.55 + 0.2) * 0.75), rough: 0.06 }), true);
    sew.sheet(n, 8, (u, v) => {
      const [x, y] = rimOf(u * TURN);
      const [out, deep] = [cos(v * TURN) * thick, sin(v * TURN) * thick * 0.8];
      return at(x * (wide + out), y * (high + out), deep - thick * 0.15);
    }, () => pink, true);
    // De poot, met een knik achter de kop.
    const from = at(side * wide * 1.02, high * 0.55, 0);
    const behind: V3 = [side * arm[0], arm[1], arm[2]];
    sew.sweep([from, [side * Math.max(arm[0], abs(from[0])) * 1.0, from[1], from[2] + thick * 2], [(from[0] + behind[0] * 2) / 3, (from[1] + behind[1] * 2) / 3 + 0.002, (from[2] + behind[2] * 2) / 3], [behind[0], behind[1], behind[2]], [behind[0] * 0.97, behind[1] - high * 0.55, behind[2] + wide * 0.3]],
      () => [thick * 0.55, thick * 0.75], () => pink, cut(14), 6);
  }
  const bridge = high * 0.34;
  sew.sweep([[-(half - wide * 0.92), bridge, 0], [0, bridge + high * 0.16, -thick * 0.4], [half - wide * 0.92, bridge, 0]], () => [thick * 0.8, thick * 0.8], () => pink, 6, 8);
}

/** Een kromme wollen of houten steel met een haak eraan. */
const hook = (sew: Sewing, points: readonly V3[], thick: number): void => {
  sew.sweep(points, (t) => [thick * (t > 0.97 ? 0.7 : 1), thick * (t > 0.97 ? 0.7 : 1)], () => ({ color: COLORS.wood, rough: 0.42 }), cut(22), cut(12));
};

/** Een rij franjes aan het eind van een sjaal. `at` geeft de plek op het uiteinde, `down` waar ze heen hangen. */
export function fringe(sew: Sewing, at: (t: number) => V3, down: V3, color: (i: number) => THREE.Color): void {
  const count = isFine() ? 7 : 5;
  for (let i = 0; i < count; i++) {
    const [x, y, z] = at((i + 0.5) / count);
    const bend = sin(i * 2.4) * 0.12;
    sew.sweep([[x, y, z], [x + down[0] * 0.5 + down[1] * bend * 0.4, y + down[1] * 0.5, z + down[2] * 0.5], [x + down[0] + down[1] * bend, y + down[1], z + down[2]]],
      (t) => [0.0042 + 0.0022 * sin(t * PI), 0.0042], () => ({ color: color(i), rough: 1, loose: 0.8 }), 3, 5);
  }
}

/** Rode en witte banen, `at` in meters langs de sjaal. */
export const stripes = (at: number, width = 0.036): THREE.Color => (((at / width) % 2) + 2) % 2 < 1 ? COLORS.red : COLORS.cream;

/** Een pompon van wol: een bol met deukjes. */
export function pompom(sew: Sewing, at: V3, r: number, loose = 0): void {
  const n = cut(18);
  sew.sheet(n, Math.round(n * 0.7), (u, v) => {
    const lump = r * (1 + 0.11 * sin(u * TURN * 5 + v * 9) * sin(v * PI) + 0.07 * sin(u * TURN * 9 - v * 21) * sin(v * PI));
    return [at[0] + cos(u * TURN) * sin(v * PI) * lump, at[1] + cos(v * PI) * lump, at[2] - sin(u * TURN) * sin(v * PI) * lump];
  }, () => ({ color: COLORS.cream, rough: 1, loose }), true);
}

// --- Aan de lijn. De lijn loopt door nul, de voorkant kijkt naar +z. ---

function hangingGlasses(): Sewing {
  const sew = new Sewing();
  sew.place.makeRotationY(PI).setPosition(0, -0.052, 0.02);
  sunglasses(sew, { half: 0.08, wide: 0.064, high: 0.056, turn: 0.1, arm: [0.125, 0.01, 0.1] });
  return sew;
}

function hangingCoat(): Sewing {
  const sew = new Sewing();
  const { rubber, seam, button, band } = COLORS;
  const n = cut(44);
  const [long, top] = [0.345, -0.035];
  /** Halve breedte en diepte van de jas, van schouder tot zoom. */
  const wide = (v: number) => 0.074 + 0.028 * smooth(0, 0.16, v) + 0.042 * v;
  const deep = (v: number) => 0.018 + 0.03 * v;
  const fold = (u: number, v: number) => 1 + 0.07 * v * v * sin(u * TURN * 7 + 0.6);
  const shell = (u: number, v: number, off = 0): V3 => {
    const angle = u * TURN;
    const [x, z] = [sin(angle), cos(angle)];
    return [x * (wide(v) + off) * fold(u, v), top - long * v - 0.016 * x * x * (1 - v), Math.sign(z) * abs(z) ** 0.8 * (deep(v) + off) * fold(u, v)];
  };
  sew.sheet(n, cut(16), (u, v) => shell(u, v), (_, v) => ({ color: v > 0.8 && v < 0.885 ? band : v > 0.965 ? seam : rubber, rough: v > 0.8 && v < 0.885 ? 0.5 : 0.3, loose: 0.7 * v * v }), true);
  // De sluiting met knopen, en twee zakken.
  sew.sheet(3, cut(12), (u, v) => shell((u - 0.5) * 0.05 / (0.6 + v * 0.5), 0.02 + v * 0.97, 0.003), (u, v) => ({ color: u === 0 || u === 1 ? seam : rubber, rough: 0.3, loose: 0.7 * v * v }));
  for (const v of [0.1, 0.3, 0.5, 0.7]) {
    const [x, y, z] = shell(0, v, 0.006);
    sew.solid(drum(0.0085, 0.0085, 0.005, cut(16)).rotateX(PI / 2), { color: button, rough: 0.25 }, [x, y, z]);
  }
  for (const side of [-1, 1]) {
    sew.sheet(6, 4, (u, v) => shell(side * (0.085 + (u - 0.5) * 0.085), 0.52 + v * 0.17, 0.005), (_, v) => ({ color: v < 0.3 ? seam : rubber, rough: 0.3, loose: 0.3 }));
    // Een mouw hangt een beetje opzij.
    sew.sweep([[side * 0.068, top - 0.022, 0], [side * 0.112, top - 0.06, 0.004], [side * 0.142, top - 0.13, 0.008], [side * 0.152, top - 0.178, 0.01]],
      (t) => [0.026 + 0.008 * t, 0.017 + 0.007 * t], (_, t) => ({ color: t > 0.9 ? seam : rubber, rough: 0.3, loose: 0.5 * t }), cut(12), cut(14));
  }
  // De capuchon hangt open aan de lijn: een kommetje met een rand.
  sew.sheet(cut(20), cut(10), (u, v) => {
    const [angle, open] = [(u - 0.5) * PI * 1.25, sin(v * PI * 0.5)];
    return [sin(angle) * 0.058 * open, top + 0.046 * cos(angle) * open - 0.012, -0.034 + 0.052 * (1 - cos(v * PI * 0.5)) + 0.006];
  }, (_, v) => ({ color: v > 0.93 ? seam : rubber, rough: 0.3 }));
  return sew;
}

function hangingScarf(): Sewing {
  const sew = new Sewing();
  // Over de lijn gevouwen: het voorste eind hangt lager.
  for (const [x, z, long, slip] of [[-0.036, 0.011, 0.36, 0], [0.04, -0.009, 0.265, 0.014]] as const) {
    const half = 0.034;
    sew.sheet(cut(18), cut(30), (u, v) => {
      const angle = u * TURN;
      const [a, b] = [cos(angle), sin(angle)];
      const sag = 1 - 0.1 * sin(v * PI);
      return [x + Math.sign(a) * abs(a) ** 0.6 * half * sag + 0.006 * sin(v * 5 + slip * 90), 0.008 - long * v, z + Math.sign(b) * abs(b) ** 0.6 * 0.0075 + 0.005 * sin(v * 8 + x * 40) * v];
    }, (_, v) => ({ color: stripes(v * long + slip), rough: 1, loose: 0.9 * v }), true);
    fringe(sew, (t) => [x + (t - 0.5) * half * 1.8 + 0.006 * sin(5 + slip * 90), 0.01 - long, z], [0, -0.035, 0.002], (i) => (i % 2 ? COLORS.red : COLORS.cream));
  }
  // De vouw over de lijn.
  sew.sweep([[-0.062, 0.004, 0.001], [0.07, 0.004, 0.001]], () => [0.013, 0.015], (_, t) => ({ color: t < 0.52 ? COLORS.red : COLORS.cream, rough: 1 }), 8, 10);
  return sew;
}

function hangingUmbrella(): Sewing {
  const sew = new Sewing();
  const { blue, deep, lemon, steel } = COLORS;
  hook(sew, [[-0.036, -0.03, 0], [-0.037, -0.008, 0], [-0.029, 0.01, 0], [-0.014, 0.016, 0], [0, 0.009, 0], [0.004, -0.012, 0], [0.004, -0.05, 0], [0.004, -0.09, 0]], 0.0085);
  const n = cut(56);
  // Opgevouwen doek: acht plooien die om de stok gedraaid zijn.
  const round = (v: number) => 0.012 + 0.04 * sin(Math.min(1, v * 1.5) * PI * 0.5) ** 1.4 * (1 - smooth(0.35, 1, v) * 0.93);
  const pleat = (u: number, v: number) => 1 - 0.2 * abs(sin(u * PI * 8 + v * 2.2));
  const skirt = (u: number, v: number, off = 0): V3 => {
    const r = (round(v) + off) * pleat(u, v);
    return [0.004 + sin(u * TURN) * r, -0.085 - 0.285 * v - (v < 0.1 ? 0.012 * abs(sin(u * PI * 8)) : 0), cos(u * TURN) * r];
  };
  sew.sheet(n, cut(20), skirt, (u, v) => ({ color: blue.clone().lerp(deep, abs(sin(u * PI * 8 + v * 2.2)) < 0.25 ? 0.85 : 0), rough: 0.5, loose: 0.25 * (1 - v) }), true);
  sew.sheet(n, 2, (u, v) => skirt(u, 0.36 + v * 0.07, 0.0035), () => ({ color: lemon, rough: 0.45 }), true);
  sew.solid(new THREE.SphereGeometry(0.008, 10, 8), { color: lemon, rough: 0.3 }, [0.004, -0.2, 0.056]);
  sew.solid(drum(0.004, 0.0022, 0.04, 8), { color: steel, rough: 0.3, metal: 0.8 }, [0.004, -0.387, 0]);
  return sew;
}

/** Banen van de slaapmuts, van rand tot punt. */
export const nightStripe = (t: number): THREE.Color => ([0.2, 0.4, 0.6, 0.8].some((at) => abs(t - at) < 0.042) ? COLORS.moon : COLORS.night);

function hangingNightcap(): Sewing {
  const sew = new Sewing();
  const { cream } = COLORS;
  const n = cut(28);
  sew.sweep([[0, -0.018, 0], [0, -0.09, 0], [0.004, -0.17, 0.002], [0.014, -0.25, 0.004], [0.028, -0.3, 0.006]], (t) => [0.084 * (1 - t) ** 0.85 + 0.008, 0.03 * (1 - t) ** 0.7 + 0.007],
    (_, t) => ({ color: nightStripe(t), rough: 1, loose: 0.7 * t }), cut(48), n);
  // De omgeslagen rand.
  sew.sheet(n, 6, (u, v) => {
    const bulge = 0.008 * sin(v * PI) + 0.003;
    return [cos(u * TURN) * (0.09 + bulge), 0.004 - v * 0.04, sin(u * TURN) * (0.034 + bulge)];
  }, () => ({ color: cream, rough: 1 }), true);
  pompom(sew, [0.032, -0.322, 0.007], 0.029, 0.7);
  return sew;
}

/** Van welke stof elk stuk is, en hoe het aan de lijn hangt. */
export const HANGING = {
  sun: { fabric: 'glad', make: hangingGlasses, clips: [-0.082, 0.082], low: 0.12 },
  rain: { fabric: 'glad', make: hangingCoat, clips: [-0.05, 0.05], low: 0.38 },
  mist: { fabric: 'wol', make: hangingScarf, clips: [-0.036, 0.04], low: 0.39 },
  storm: { fabric: 'glad', make: hangingUmbrella, clips: [-0.05, 0.03], low: 0.4 },
  night: { fabric: 'wol', make: hangingNightcap, clips: [-0.066, 0.066], low: 0.35 },
} as const;
