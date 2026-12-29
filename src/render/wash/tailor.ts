import * as THREE from 'three';
import type { AnimalKind } from '../../sim/animals';
import type { Weather } from '../../sim/weather';
import { lerp, smooth, unit, type V3 } from '../animals/flesh';
import type { AnimalModel } from '../animals/animal';
import { Gradual, type Steps } from '../animals/steps';
import { ABOVE_SHADOW } from '../groundShadow';
import { drum } from '../metric';
import { wornFabric, type Fabric } from './fabric';
import { Figure, type Role } from './figure';
import { COLORS, cut, fringe, nightStripe, pompom, stripes, sunglasses } from './patterns';
import { Sewing } from './sewing';

/** Maakt elk kledingstuk op maat, voor elk dier apart. */

const { PI, abs, cos, sin, hypot, max, min } = Math;
const TURN = PI * 2;
/** Achter hangt een cape eerst dit deel van zijn rijen tot de hoogte waar de zijkant al los hangt. */
const LEVEL = 0.35;

interface Fit {
  /** Het midden van de bril, en zijn glazen. `arm` is waar de poten achter de kop eindigen, gezien vanaf het midden. */
  glasses: { at: V3; half: number; wide: number; high: number; turn: number; arm: V3 };
  /** De rand van de slaapmuts, hoe wijd die is, en hoe ver hij achterover helt. */
  cap: { at: V3; wide: number; deep: number; tilt: number; long: number };
  /** Waar de sjaal zit, en welke kant de hals daar op wijst. */
  neck: { at: V3; way: V3; thick: number; tight?: number };
  /** Van waar tot waar de cape loopt, hoe hoog de zijkant losraakt van het lijf en waar de zoom hangt. Met `tail` gaat hij ook over een platte staart. */
  cape: { front: number; back: number; middle: number; hem: number; off: number; tail?: boolean };
  /** Het midden van de capuchon, hoe ver hij open is (0.5 is tot halverwege de kop) en hoe hoog de opening kijkt. */
  hood: { at: V3; open: number; up: number; off: number };
  /** Waar de steel van de paraplu het lijf raakt. */
  grip: V3;
}

const PIGEON: Fit = {
  glasses: { at: [0, 0.379, -0.184], half: 0.0335, wide: 0.0275, high: 0.024, turn: 0.72, arm: [0.036, 0.002, 0.075] },
  cap: { at: [0, 0.392, -0.132], wide: 0.035, deep: 0.038, tilt: 0.34, long: 0.155 },
  neck: { at: [0, 0.3, -0.108], way: [0, 0.92, -0.38], thick: 0.024 },
  cape: { front: -0.142, back: 0.315, middle: 0.185, hem: 0.095, off: 0.014, tail: true },
  hood: { at: [0, 0.366, -0.132], open: 0.44, up: 0.1, off: 0.008 },
  grip: [0.105, 0.23, -0.03],
};
const HEN: Fit = {
  glasses: { at: [0, 0.438, -0.184], half: 0.0345, wide: 0.0285, high: 0.0245, turn: 0.72, arm: [0.036, 0, 0.075] },
  cap: { at: [0, 0.443, -0.142], wide: 0.037, deep: 0.044, tilt: 0.12, long: 0.17 },
  neck: { at: [0, 0.352, -0.122], way: [0, 0.95, -0.3], thick: 0.027 },
  cape: { front: -0.155, back: 0.18, middle: 0.24, hem: 0.12, off: 0.0085 },
  hood: { at: [0, 0.418, -0.132], open: 0.44, up: 0.1, off: 0.008 },
  grip: [0.125, 0.28, -0.03],
};
const RABBIT: Fit = {
  glasses: { at: [0, 0.218, -0.206], half: 0.039, wide: 0.032, high: 0.0275, turn: 0.7, arm: [0.056, 0.004, 0.095] },
  cap: { at: [0, 0.247, -0.133], wide: 0.043, deep: 0.04, tilt: 0.2, long: 0.17 },
  neck: { at: [0, 0.178, -0.118], way: [0, 0.5, -0.87], thick: 0.028 },
  cape: { front: -0.135, back: 0.25, middle: 0.14, hem: 0.05, off: 0.019 },
  hood: { at: [0, 0.205, -0.135], open: 0.5, up: 0.12, off: 0.013 },
  grip: [0.105, 0.2, -0.03],
};
const FITS: Record<AnimalKind, Fit> = {
  pigeon: PIGEON, 'chicken-brown': HEN, 'chicken-white': HEN, 'chicken-black': HEN,
  rooster: { ...HEN, cap: { ...HEN.cap, at: [0, 0.442, -0.142], wide: 0.041, deep: 0.05 } },
  'rabbit-brown': RABBIT, 'rabbit-white': RABBIT, 'rabbit-dutch': RABBIT, 'rabbit-lop': { ...RABBIT, hood: { ...RABBIT.hood, off: 0.03 } },
  hedgehog: {
    glasses: { at: [0, 0.112, -0.216], half: 0.038, wide: 0.03, high: 0.0255, turn: 0.66, arm: [0.062, 0.004, 0.09] },
    cap: { at: [0, 0.172, -0.142], wide: 0.056, deep: 0.05, tilt: -0.3, long: 0.18 },
    neck: { at: [0, 0.1, -0.128], way: [0, 0.2, -0.98], thick: 0.034, tight: 0.72 },
    cape: { front: -0.135, back: 0.262, middle: 0.105, hem: 0.035, off: 0.012 },
    hood: { at: [0, 0.105, -0.14], open: 0.52, up: 0.1, off: 0.013 },
    grip: [0.15, 0.17, -0.03],
  },
  frog: {
    glasses: { at: [0, 0.2, -0.163], half: 0.071, wide: 0.048, high: 0.041, turn: 0.24, arm: [0.12, -0.004, 0.14] },
    cap: { at: [0, 0.213, -0.066], wide: 0.05, deep: 0.045, tilt: 0.1, long: 0.18 },
    neck: { at: [0, 0.125, -0.012], way: [0, 0.24, -0.97], thick: 0.032 },
    cape: { front: -0.05, back: 0.192, middle: 0.12, hem: 0.062, off: 0.01 },
    hood: { at: [0, 0.14, -0.062], open: 0.53, up: 0.25, off: 0.03 },
    grip: [0.12, 0.16, 0.0],
  },
};

const isTorso = (role: Role) => role !== 'rest' && role !== 'head';
const isTrunk = (role: Role) => role !== 'rest';

/** Van "hoe ver steekt het uit" naar "waar ligt de strak gespannen stof", voor elke richting. */
const hullOf = (reach: Float32Array, span: number, full: boolean): number[] => {
  const n = reach.length - 1;
  return Array.from({ length: n + 1 }, (_, i) => {
    let r = Infinity;
    for (let j = 0; j <= n; j++) {
      let turn = ((i - j) / n) * span;
      if (full) turn = Math.atan2(sin(turn), cos(turn));
      if (abs(turn) < 1.3) r = min(r, max(0, reach[j]!) / cos(turn));
    }
    return Number.isFinite(r) ? r : 0;
  });
};

/** Leest tussen de waarden in een lijst door. */
const read = (list: readonly number[], at: number): number => {
  const i = min(list.length - 1, max(0, at * (list.length - 1)));
  const low = Math.floor(i);
  return lerp(list[low]!, list[min(list.length - 1, low + 1)]!, i - low);
};

function glasses(sew: Sewing, { glasses: { at, ...size } }: Fit): void {
  sew.hold = 'head';
  sew.place.makeTranslation(...at);
  sunglasses(sew, size);
}

function nightcap(sew: Sewing, { cap: { at, wide, deep, tilt, long } }: Fit): void {
  sew.hold = 'head';
  sew.place.makeRotationX(tilt).setPosition(...at);
  const n = cut(28);
  // De punt valt naar achteren en opzij, zodat je hem ook van achteren ziet.
  const line: V3[] = [[0, 0.004, 0], [0.003, long * 0.3, 0.008], [0.018, long * 0.52, 0.032], [0.045, long * 0.5, 0.068], [0.062, long * 0.22, 0.094], [0.067, -long * 0.06, 0.104]];
  sew.sweep(line, (t) => {
    const slim = (1 - t) ** 0.8;
    return [(wide - 0.006) * slim + 0.0065, (deep - 0.006) * slim + 0.0065];
  }, (_, t) => ({ color: nightStripe(t), rough: 1, loose: 0.55 * smooth(0.45, 1, t) }), cut(46), n);
  sew.sheet(n, 8, (u, v) => {
    const [a, b] = [cos(v * TURN) * 0.0068, sin(v * TURN) * 0.011];
    return [cos(u * TURN) * (wide + a), b, sin(u * TURN) * (deep + a)];
  }, () => ({ color: COLORS.cream, rough: 1 }), true);
  pompom(sew, [0.068, -long * 0.06 - 0.016, 0.105], 0.0205, 0.55);
}

function* scarf(sew: Sewing, { neck: { at, way: along, thick, tight = 0.84 } }: Fit, figure: Figure): Steps<void> {
  const way = unit(along);
  const right: V3 = [1, 0, 0];
  // Dwars op de hals, naar de rug toe.
  const up: V3 = [0, -way[2], way[1]];
  const sides = 36;
  const hull = hullOf(figure.around(at, right, up, 0.022, sides, TURN, isTrunk), TURN, true);
  const n = cut(48);
  const flat = thick * 0.62;
  const ring = (angle: number, out: number, slide: number): V3 => {
    // Een sjaal drukt de veren en haren een stuk in.
    const r = read(hull, (((angle / TURN) % 1) + 1) % 1) * tight + out;
    const [a, b] = [cos(angle) * r, sin(angle) * r];
    return [at[0] + a, at[1] + up[1] * b + way[1] * slide, at[2] + up[2] * b + way[2] * slide];
  };
  const round = hull.reduce((sum, r) => sum + r, 0) / hull.length * TURN;
  const width = round / Math.round(round / 0.036 / 2) / 2;
  // Twee slagen over elkaar, zodat het een echte dikke sjaal is.
  for (const [slide, out, turned] of [[-thick * 0.55, 0, 0], [thick * 0.45, 0.004, 1.7]] as const) {
    sew.sheet(n, 10, (u, v) => {
      const [a, b] = [cos(v * TURN), sin(v * TURN)];
      return ring(u * TURN, out + flat * 0.55 + a * flat + 0.0015 * sin(u * TURN * 5 + turned), slide + b * thick * 0.72 + 0.003 * sin(u * TURN * 3 + turned));
    }, (u) => ({ color: stripes(u * round + turned * 0.02, width), rough: 1 }), true);
    yield;
  }
  // De knoop zit linksachter, met twee slippen die over de rug wapperen.
  const knot = PI * 0.7;
  const [x, y, z] = ring(knot, flat + 0.004, 0);
  sew.sheet(cut(14), cut(10), (u, v) => {
    const [s, c] = [sin(v * PI), cos(v * PI)];
    return [x + cos(u * TURN) * s * thick * 1.05, y + c * thick * 0.95, z + sin(u * TURN) * s * thick * 1.05];
  }, () => ({ color: COLORS.red, rough: 1 }), true);
  for (const [aside, long, lift] of [[-0.35, 0.165, 0.012], [0.25, 0.13, 0.026]] as const) {
    const half = thick * 0.95;
    const end = (t: number): V3 => {
      const back = z + 0.004 + t * long * 0.86;
      const over = x + aside * t * long * 0.62;
      // Net boven de rug, en verderop een beetje omhoog in de wind.
      const back_y = figure.top(over, back, 0.034);
      return [over, max(back_y + 0.011, y - t * long * 0.75) + lift * t * t, back];
    };
    const n2 = cut(16);
    sew.sheet(cut(12), n2, (u, v) => {
      const [cx, cy, cz] = end(v);
      const angle = u * TURN;
      const a = Math.sign(cos(angle)) * abs(cos(angle)) ** 0.6 * half * (0.7 + 0.3 * v);
      return [cx + a, cy + sin(angle) * 0.0055 + 0.004 * sin(v * 7 + aside * 9), cz + a * aside * -0.5];
    }, (_, v) => ({ color: stripes(v * long + 0.02), rough: 1, loose: 1.2 * v * v }), true);
    yield;
    const [ex, ey, ez] = end(1);
    fringe(sew, (t) => [ex + (t - 0.5) * half * 1.8, ey + 0.004 * sin(7 + aside * 9), ez + (t - 0.5) * half * aside * -0.9], [aside * 0.006, -0.005, 0.026], (i) => (i % 2 ? COLORS.red : COLORS.cream));
  }
}

function* raincoat(sew: Sewing, { cape: { front, back, middle, hem, off, tail = false }, hood }: Fit, figure: Figure): Steps<void> {
  const { rubber, seam, band, button } = COLORS;
  const slices = 26;
  const angles = 24;
  const rough = 0.32;
  // Per plak van voor naar achter hoe ver de stof van het midden af ligt.
  const taut: Float32Array[] = [];
  for (let i = 0; i <= slices; i++) {
    taut.push(figure.around([0, middle, lerp(front, back, i / slices)], [1, 0, 0], [0, 1, 0], 0.014, angles, PI, (role, { y, z }) => isTorso(role) || (tail && role === 'rest' && z > 0.12 && y > 0.12)));
    if (i % 8 === 7) yield;
  }
  // Eerst alles wat dichtbij uitsteekt, en dan de overgangen zacht: zo komt er nergens iets door de stof.
  const smoothed = (rows: number[][]): number[][] => rows.map((_, i) => rows[i]!.map((own, j) => {
    let [sum, weight] = [0, 0];
    for (let k = -2; k <= 2; k++) {
      const row = rows[i + k];
      if (!row) continue;
      sum += max(row[j]!, own) * (3 - abs(k));
      weight += 3 - abs(k);
    }
    return sum / weight;
  }));
  const folds = smoothed(taut.map((row) => hullOf(row, PI, false)));
  // Opzij telt ook wat lager uitsteekt, zoals een dij: daar valt de stof overheen.
  const sides = smoothed(taut.map((row) => [max(0, row[angles]!), max(0, row[0]!)]));
  yield;
  const between = (rows: readonly number[][], v: number, at: number): number => {
    const low = min(slices - 1, Math.floor(v * slices));
    return lerp(read(rows[low]!, at), read(rows[low + 1]!, at), v * slices - low);
  };
  const over = 0.6;
  const last = 1.26;
  /** Hoe ver de stof hier los naar beneden hangt: 0 is waar hij nog tegen het lijf ligt, 1 is de zoom. */
  const drop = (u: number, v: number): number => {
    const beside = (abs(u * 2 - 1) / over - 1) / (1 / over - 1);
    const behind = (max(0, v - 1) / (last - 1) - LEVEL) / (1 - LEVEL);
    return max(0, beside, behind);
  };
  /** `u` loopt van de ene zoom over de rug naar de andere, en `v` van voor naar achter. Na 1 valt de stof achter de staart omlaag. */
  const cloth = (u: number, v: number, out = 0): V3 => {
    const along = min(1, v);
    const s = u * 2 - 1;
    const side = Math.sign(s) || 1;
    const share = abs(s) / over;
    const widest = between(sides, along, side > 0 ? 1 : 0) + off + out;
    let [x, y] = [side * widest, middle];
    if (share <= 1) {
      const angle = PI / 2 - (s / over) * (PI / 2);
      const r = between(folds, along, angle / PI) + off + out;
      // Naar de zijkant toe gaat de strakke stof over in wat recht naar beneden valt.
      const loose = share ** 5;
      [x, y] = [lerp(cos(angle) * r, side * max(widest, abs(cos(angle) * r)), loose), middle + sin(angle) * r];
    }
    const down = max(0, v - 1) / (last - 1);
    const t = drop(u, v);
    y = t > 0 ? lerp(middle, hem, t) : lerp(y, middle, min(1, down / LEVEL));
    // Aan de voor- en achterkant valt de zoom wat naar buiten.
    const end = smooth(0.7, 1, v) - smooth(0.25, 0, v) * 0.6;
    x += side * min(1, share) * t * (0.02 + sin(along * 19 + side * 0.7) * 0.011);
    return [x, y + t * 0.006 * sin(v * 23 + side), lerp(front, back, along) + end * 0.02 * t + 0.02 * sin(down * PI * 0.5) + 0.005 * sin(v * 31 + (v > 1 ? s * 14 : 0)) * t];
  };
  const isEnd = (u: number, v: number) => u < 0.001 || u > 0.999 || v < 0.001 || v > last - 0.001;
  const dye = (u: number, v: number) => {
    const t = drop(u, v);
    const isBand = t > 0.52 && t < 0.76;
    return { color: isEnd(u, v) ? seam : isBand ? band : rubber, rough: isBand ? 0.5 : rough, loose: 0.75 * t * t };
  };
  sew.sheet(cut(48), cut(44), (u, v) => cloth(u, v * last), (u, v) => dye(u, v * last));
  yield;
  // Een omgezette rand geeft de jas dikte.
  sew.sheet(cut(48), 2, (u, v) => cloth(u, v * 0.03, 0.0025 * sin(v * PI)), (u, v) => ({ ...dye(u, v * 0.03), color: seam }));

  // De capuchon: een schil om de kop, open aan de voorkant.
  const [cx, cy, cz] = hood.at;
  const face = unit([0, hood.up, -1]);
  const crown: V3 = [0, -face[2], face[1]];
  const start = PI * hood.open;
  const shell = (u: number, v: number, out = 0): V3 => {
    const [around, polar] = [u * TURN, lerp(start, PI, v)];
    const [a, b, c] = [sin(around) * sin(polar), cos(around) * sin(polar), cos(polar)];
    const way: V3 = [a, crown[1] * b + face[1] * c, crown[2] * b + face[2] * c];
    // Ook wat een klein stukje verderop zit telt mee, anders krijgt de stof deuken.
    const r = read(radii[Math.round(v * 12)]!, u);
    // Boven op de kop loopt hij uit in een klein puntje naar achteren.
    const tip = 0.012 * max(0, b) * smooth(0.25, 0.6, v) * smooth(1, 0.7, v);
    const rim = 0.004 * smooth(0.12, 0, v);
    const size = r + hood.off + tip + rim + out;
    return [cx + way[0] * size, cy + way[1] * size, cz + way[2] * size];
  };
  const radii: number[][] = [];
  for (let row = 0; row <= 12; row++) {
    radii.push(Array.from({ length: 25 }, (_, column) => {
      const [around, polar] = [(column / 24) * TURN, lerp(start, PI, row / 12)];
      const [a, b, c] = [sin(around) * sin(polar), cos(around) * sin(polar), cos(polar)];
      return figure.toward([cx, cy, cz], [a, crown[1] * b + face[1] * c, crown[2] * b + face[2] * c], (role, point) => role === 'head' || (role === 'neck' && hypot(point.x - cx, point.y - cy, point.z - cz) < 0.075));
    }));
    yield;
  }
  for (let pass = 0; pass < 4; pass++) {
    const before = radii.map((row) => [...row]);
    // Aan de achterkant komt alles in één punt bij elkaar.
    before[12]!.fill(before[12]!.reduce((sum, r) => sum + r, 0) / 25);
    radii.forEach((row, i) => row.forEach((_, j) => {
      const beside = before[i]![(j + 1) % 24]! + before[i]![(j + 23) % 24]!;
      const along = before[max(0, i - 1)]![j]! + before[min(12, i + 1)]![j]!;
      row[j] = (before[i]![j]! * 2 + beside + along) / 6;
    }));
    radii[12]!.fill(radii[12]!.reduce((sum, r) => sum + r, 0) / 25);
  }
  const rows = 12;
  sew.sheet(cut(32), rows, (u, v) => shell(u, v), () => ({ color: rubber, rough }), true);
  sew.sheet(cut(32), 6, (u, v) => {
    const [x, y, z] = shell(u, 0, 0.0035 * cos(v * TURN));
    const slip = 0.0045 * sin(v * TURN);
    return [x + face[0] * slip, y + face[1] * slip, z + face[2] * slip];
  }, () => ({ color: seam, rough }), true);
  // Twee knopen op de borst, waar de cape dichtgaat.
  for (const side of [-1, 1]) {
    const [x, y, z] = cloth(0.5 + side * 0.24, 0.035, 0);
    sew.solid(new THREE.SphereGeometry(0.0062, cut(14), cut(8)), { color: button, rough: 0.25 }, [x, y, z]);
  }
}

function umbrella(sew: Sewing, { grip }: Fit): void {
  const { blue, deep, lemon, steel, wood } = COLORS;
  sew.hold = 'body';
  // Hij leunt naar achteren en opzij, zodat je er zelf goed langs kijkt.
  sew.place.makeRotationFromEuler(new THREE.Euler(0.3, 0, -0.26)).setPosition(...grip);
  const top = 0.27;
  sew.sweep([[-0.03, -0.045, 0], [-0.028, -0.068, 0], [-0.013, -0.08, 0], [0, -0.066, 0], [0, -0.03, 0], [0, 0.03, 0]], () => [0.0072, 0.0072], () => ({ color: wood, rough: 0.42 }), cut(22), cut(12));
  sew.solid(drum(0.0032, 0.0032, top, 8), { color: steel, rough: 0.3, metal: 0.8 }, [0, 0.01 + top / 2, 0]);
  // Binnenstebuiten: de baleinen wijzen omhoog en het doek staat als een kelk in de wind.
  const ribs = 8;
  const [n, rows] = [ribs * cut(6), cut(12)];
  const cup = (u: number, v: number): V3 => {
    const between = abs(sin(u * PI * ribs));
    const flip = 0.02 * sin(u * TURN * 2 + 0.6) * v;
    const r = 0.158 * sin(v * 1.28) / sin(1.28) * (1 - 0.1 * between * v);
    return [sin(u * TURN) * r, top - 0.035 + 0.115 * v ** 1.7 - 0.02 * between * v + flip, cos(u * TURN) * r];
  };
  sew.sheet(n, rows, cup, (u, v) => ({
    color: v > 0.94 ? lemon : blue.clone().lerp(deep, Math.floor(u * ribs) % 2 ? 0.75 : 0), rough: 0.5, loose: 1.25 * v * v * abs(sin(u * PI * ribs)) + 0.25 * v,
  }), true);
  for (let i = 0; i < ribs; i++) {
    const at = (v: number, down: number): V3 => {
      const [x, y, z] = cup(i / ribs, v);
      return [x, y - down, z];
    };
    sew.sweep([at(0.02, 0.003), at(0.35, 0.003), at(0.7, 0.003), at(1, 0.002), at(1, -0.009)], () => [0.0016, 0.0016], (_, t) => ({ color: steel, rough: 0.3, metal: 0.7, loose: 0.25 * t }), cut(12), 5);
    // Een balein die is losgeschoten.
    sew.sweep([[0, top - 0.09, 0], at(0.48, 0.004)], () => [0.0013, 0.0013], () => ({ color: steel, rough: 0.3, metal: 0.7 }), 2, 4);
  }
}

const FABRICS: Record<Weather, Fabric> = { sun: 'glad', rain: 'glad', mist: 'wol', storm: 'glad', night: 'wol' };
const MAKE: Record<Weather, (sew: Sewing, fit: Fit, figure: Figure) => Steps<void> | void> = { sun: glasses, rain: raincoat, mist: scarf, storm: umbrella, night: nightcap };

const figures = new Map<AnimalKind, Figure>();
const made = new Map<string, Gradual<THREE.BufferGeometry>>();

/** Een kledingstuk op maat voor dit dier. `root` is er een van die soort, om de maat van te nemen. */
function tailor(kind: AnimalKind, weather: Weather, root: THREE.Object3D): Gradual<THREE.BufferGeometry> {
  const key = `${kind} ${weather}`;
  const known = made.get(key);
  if (known) return known;
  const figure = figures.get(kind) ?? new Figure(kind, root);
  figures.set(kind, figure);
  const clothes = new Gradual(function* () {
    const sew = new Sewing();
    const steps = MAKE[weather](sew, FITS[kind], figure);
    if (steps) yield* steps;
    yield;
    const shape = sew.build();
    yield* figure.pin(shape, weather === 'rain');
    return shape;
  });
  made.set(key, clothes);
  return clothes;
}

/** Naait alvast een stukje, terwijl het van de lijn naar dit dier vliegt. Een regenjas in één keer is een beeld lang hapering. */
export function sewAhead({ root }: AnimalModel, kind: AnimalKind, weather: Weather, milliseconds: number): void {
  const end = performance.now() + milliseconds;
  const clothes = tailor(kind, weather, root);
  while (performance.now() < end && !clothes.advance());
}

/** Trekt een dier iets aan. Het kledingstuk krijgt hetzelfde skelet als het dier, dus het doet elke beweging mee. Weghalen doet het uit. */
export function dress(model: AnimalModel, kind: AnimalKind, weather: Weather): THREE.SkinnedMesh {
  const { root } = model;
  model.coated = weather === 'rain';
  const skins: THREE.SkinnedMesh[] = [];
  root.traverse((part) => { if (part instanceof THREE.SkinnedMesh) skins.push(part); });
  const [{ skeleton, bindMatrix }] = skins as [THREE.SkinnedMesh];
  const mesh = new THREE.SkinnedMesh(tailor(kind, weather, root).get(), wornFabric(FABRICS[weather]));
  mesh.name = `kleren ${weather}`;
  mesh.bind(skeleton, bindMatrix);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.renderOrder = ABOVE_SHADOW;
  mesh.frustumCulled = false;
  root.add(mesh);
  return mesh;
}
