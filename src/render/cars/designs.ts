import * as THREE from 'three';
import type { CarKind } from '../../sim/cars';
import { profile } from '../sculpt';
import { BLACK, BONE, CHROME, RUBBER, STEEL, look, type CarPlan, type Kit } from './kit';
import type { Shell } from './shell';

type Spot = readonly [x: number, y: number, z: number];

/** Waar iets op de auto komt dat niet in de grote vorm past. */
export interface Fittings {
  shell: Shell;
  /** Startnummers op de zijkanten: midden en grootte. */
  doors: readonly { z: number; y: number; size: number }[];
  /** Startnummer op de motorkap. */
  hood: { z: number; size: number };
  /** Bordje achterop, met het nummer dat je achterligger ziet. `tilt` boven nul kijkt iets omhoog. */
  plate: { y: number; z: number; tilt: number };
  /** Achterlichten links en rechts, met hun halve breedte en hoogte. */
  lights: { at: Spot; w: number; h: number };
  /** Uitlaten: hier komt de vlam uit, naar achteren of omhoog. */
  pipes: readonly { at: Spot; up?: boolean }[];
}

export interface Design extends CarPlan {
  build(kit: Kit): Fittings;
}

const line = (...rows: (readonly [number, number])[]) => {
  const at = profile(rows);
  return (z: number) => at(z, 0);
};
const CREAM = look('#efe3c6', 0.24, 0, 0.9);
const BRASS = look('#c99a45', 0.24, 0.9, 0.2);
const GLASS = look('#38444a', 0.06, 0, 0.1);

/** Bordje achterop met vier schroefjes, en de aan-uitknop eronder. */
function plate(kit: Kit, { y, z, tilt }: Fittings['plate'], toggle: Spot): Fittings['plate'] {
  kit.put(kit.box(0.142, 0.086, 0.008, 0.003), BLACK, [0, y, z], [-tilt, 0, 0]);
  kit.toggle(toggle);
  return { y, z, tilt };
}

/** Een uitlaatpijp met een donker gat, naar achteren. */
function pipe(kit: Kit, [x, y, z]: Spot, r: number, long: number): void {
  kit.put(kit.rod(r, r * 0.92, long, 14), CHROME, [x, y, z - long / 2], [Math.PI / 2, 0, 0]);
  kit.put(new THREE.CircleGeometry(r * 0.78, 14), look('#0c0b0a', 1, 0, 0), [x, y, z + 0.0008]);
}

/** Een rechtopstaande schoorsteen. */
function stack(kit: Kit, [x, y, z]: Spot, r: number, long: number, material = CHROME): void {
  kit.put(kit.rod(r, r, long, 14), material, [x, y - long / 2, z]);
  kit.put(kit.rod(r * 1.35, r * 1.35, long * 0.42, 14), material, [x, y - long * 0.55, z]);
  kit.put(new THREE.CircleGeometry(r * 0.8, 14), look('#0c0b0a', 1, 0, 0), [x, y + 0.0008, z], [-Math.PI / 2, 0, 0]);
}

/** Raamlijst voor de kuip, laag genoeg om er met een snavel overheen te kijken. */
function screen(kit: Kit, base: number, high: number, half: number, material = BLACK, r = 0.006): void {
  const [z, lean] = [-0.195, 0.025];
  kit.add(kit.tube([[-half, base, z - lean], [-half * 0.97, base + high * 0.8, z - lean * 0.2], [-half * 0.8, base + high, z], [half * 0.8, base + high, z], [half * 0.97, base + high * 0.8, z - lean * 0.2], [half, base, z - lean]], r), material);
}

const buggy: Design = {
  rim: 0.24,
  front: { x: 0.236, z: -0.3, r: 0.09, wide: 0.07, tyre: 'noppen', rim: look('#f2efe6', 0.25) },
  rear: { x: 0.227, z: 0.29, r: 0.115, wide: 0.095, tyre: 'noppen', rim: look('#f2efe6', 0.25) },
  antenna: new THREE.Vector3(0.1, 0.225, 0.315),
  build(kit) {
    const lid = line([-0.405, 0.185], [-0.3, 0.232], [-0.17, 0.27], [0.24, 0.24], [0.36, 0.215]);
    const cap = kit.shell({
      front: -0.405, back: 0.36, square: 3.4, round: 0.028, tuck: 0.035,
      bottom: line([-0.405, 0.135], [-0.2, 0.09], [0.25, 0.09], [0.36, 0.13]),
      width: line([-0.405, 0.075], [-0.3, 0.115], [-0.17, 0.196], [0, 0.204], [0.17, 0.188], [0.28, 0.15], [0.36, 0.12]),
      top: (x, z) => lid(z) - x * x * 1.1 + (Math.abs(x) < 0.03 && z < -0.2 ? 0.004 : 0),
    }, kit.painted());
    kit.put(kit.box(0.2, 0.014, 0.62), BLACK, [0, 0.092, 0]);
    // De kooi: aan elke kant een beugel, open aan de achterkant voor een staart.
    for (const s of [-1, 1]) {
      kit.add(kit.tube([[s * 0.176, 0.235, -0.15], [s * 0.193, 0.33, -0.085], [s * 0.196, 0.375, 0.03], [s * 0.19, 0.37, 0.17], [s * 0.15, 0.285, 0.29], [s * 0.115, 0.2, 0.35]], 0.0085), STEEL);
      kit.add(kit.tube([[s * 0.198, 0.2, 0.03], [s * 0.203, 0.29, 0.05], [s * 0.196, 0.375, 0.06]], 0.0065), STEEL);
      kit.spring([s * 0.158, 0.095, -0.3], [s * 0.112, 0.245, -0.285]).spring([s * 0.158, 0.125, 0.3], [s * 0.128, 0.27, 0.27]);
      kit.put(kit.rod(0.026, 0.026, 0.012, 14), look('#2e2c2a', 0.6), [s * 0.112, 0.25, -0.285], [0, 0, 0]);
      kit.headlight([s * 0.055, 0.262, -0.33], 0.024, BLACK);
      kit.screw([s * 0.075, cap.top(0.075, -0.24) + 0.001, -0.24]);
    }
    // Rubberen neusbumper en het motorblok met koelribben.
    kit.add(kit.tube([[-0.13, 0.13, -0.385], [-0.06, 0.135, -0.418], [0.06, 0.135, -0.418], [0.13, 0.13, -0.385]], 0.0125), RUBBER);
    kit.put(kit.box(0.13, 0.05, 0.09), STEEL, [0, 0.235, 0.325]);
    if (kit.rich) for (let i = 0; i < 6; i++) kit.put(kit.box(0.14, 0.004, 0.095, 0.001), STEEL, [0, 0.216 + i * 0.0085, 0.325]);
    for (const s of [-1, 1]) pipe(kit, [s * 0.088, 0.2, 0.415], 0.016, 0.1);
    return {
      shell: cap, doors: [{ z: 0, y: 0.165, size: 0.105 }], hood: { z: -0.255, size: 0.072 },
      plate: plate(kit, { y: 0.158, z: 0.39, tilt: 0 }, [0, 0.1, 0.382]),
      lights: { at: [0.1, 0.155, 0.386], w: 0.02, h: 0.014 }, pipes: [{ at: [-0.088, 0.2, 0.415] }, { at: [0.088, 0.2, 0.415] }],
    };
  },
};

const monster: Design = {
  rim: 0.36,
  front: { x: 0.219, z: -0.28, r: 0.14, wide: 0.112, tyre: 'noppen', rim: CHROME, hub: 'ster' },
  rear: { x: 0.219, z: 0.28, r: 0.14, wide: 0.112, tyre: 'noppen', rim: CHROME, hub: 'ster' },
  antenna: new THREE.Vector3(0.16, 0.365, 0.35),
  build(kit) {
    const lid = line([-0.41, 0.36], [-0.3, 0.395], [-0.18, 0.4], [0.24, 0.365], [0.41, 0.365]);
    const cap = kit.shell({
      front: -0.41, back: 0.41, square: 7, round: 0.022, tuck: 0.012, bottom: () => 0.222,
      width: line([-0.41, 0.19], [-0.15, 0.222], [0.15, 0.222], [0.41, 0.2]),
      // Een luchthapper midden op de kap.
      top: (x, z) => lid(z) - x * x * 0.35 + (z > 0 ? 0 : 0.02) * (1 - THREE.MathUtils.smoothstep(Math.abs(x), 0.05, 0.085)) * THREE.MathUtils.smoothstep(z, -0.38, -0.31),
    }, kit.painted());
    kit.put(kit.box(0.13, 0.035, 0.72), BLACK, [0, 0.205, 0]);
    for (const wheel of [this.front, this.rear]) kit.fender({ ...wheel, x: 0.2 }, 0.066, BLACK, 0.68, Math.PI - 0.68, 0.046);
    for (const z of [-0.28, 0.28]) {
      kit.put(kit.ball(0.034), STEEL, [0, 0.14, z], [0, 0, 0], BONE.ground);
      for (const s of [-1, 1]) {
        kit.spring([s * 0.13, 0.145, z - Math.sign(z) * 0.03], [s * 0.115, 0.27, z - Math.sign(z) * 0.06], 0.022);
        kit.add(kit.tube([[s * 0.05, 0.2, z * 0.25], [s * 0.1, 0.15, z * 0.85]], 0.008), look('#c93a2a', 0.35), (_x, _y, at) => [BONE.ground, BONE.chassis, 1 - Math.min(1, Math.abs(at / z))]);
      }
    }
    for (const s of [-1, 1]) {
      kit.headlight([s * 0.14, 0.325, -0.408], 0.03);
      stack(kit, [s * 0.165, 0.56, 0.285], 0.0145, 0.24);
      // Een witte bliksemstreep op de zijkant.
      kit.put(kit.box(0.004, 0.02, 0.2, 0.001), CREAM, [s * (cap.side(0, 0.255) + 0.0005), 0.25, 0], [0.12, 0, 0]);
      kit.screw([s * 0.15, cap.top(0.15, -0.36) + 0.001, -0.36]).screw([s * 0.15, cap.top(0.15, 0.37) + 0.001, 0.37]);
    }
    // Grille met tanden, en dikke bumpers.
    kit.put(kit.box(0.19, 0.055, 0.012), look('#141414', 0.7), [0, 0.32, -0.408]);
    for (let i = 0; i < 7; i++) kit.put(kit.box(0.012, 0.055, 0.012, 0.002), CHROME, [(i - 3) * 0.026, 0.32, -0.414]);
    for (const z of [-0.424, 0.424]) kit.put(kit.box(0.4, 0.034, 0.03), CHROME, [0, 0.245, z * 0.985]);
    screen(kit, 0.385, 0.055, 0.15, CHROME);
    return {
      shell: cap, doors: [{ z: 0, y: 0.305, size: 0.095 }], hood: { z: -0.275, size: 0.085 },
      plate: plate(kit, { y: 0.32, z: 0.412, tilt: 0 }, [0.12, 0.29, 0.412]),
      lights: { at: [0.15, 0.335, 0.41], w: 0.02, h: 0.024 }, pipes: [{ at: [-0.165, 0.56, 0.285], up: true }, { at: [0.165, 0.56, 0.285], up: true }],
    };
  },
};

const oldtimer: Design = {
  rim: 0.26,
  front: { x: 0.236, z: -0.29, r: 0.105, wide: 0.046, tyre: 'straat', rim: BRASS, hub: 'spaken' },
  rear: { x: 0.236, z: 0.28, r: 0.105, wide: 0.046, tyre: 'straat', rim: BRASS, hub: 'spaken' },
  antenna: new THREE.Vector3(0.12, 0.25, 0.32),
  build(kit) {
    const lid = line([-0.4, 0.295], [-0.2, 0.305], [0.2, 0.265], [0.33, 0.25], [0.39, 0.2]);
    const cap = kit.shell({
      front: -0.395, back: 0.385, square: 4, round: 0.035, tuck: 0.02, bottom: () => 0.105,
      width: line([-0.395, 0.09], [-0.28, 0.112], [-0.19, 0.16], [-0.1, 0.2], [0.17, 0.196], [0.3, 0.165], [0.385, 0.13]),
      top: (x, z) => lid(z) - x * x * 3 * THREE.MathUtils.smoothstep(-z, 0.1, 0.25),
    }, kit.painted());
    // Zwierige spatborden in crème, met een treeplank ertussen.
    kit.fender(this.front, 0.074, CREAM, 0.25, Math.PI * 1.02, 0.022, 0.03);
    kit.fender(this.rear, 0.074, CREAM, 0.05, Math.PI * 0.93, 0.022, 0.012);
    for (const s of [-1, 1]) {
      kit.put(kit.box(0.072, 0.012, 0.32), CREAM, [s * 0.236, 0.1, -0.005]);
      if (kit.rich) for (let i = 0; i < 4; i++) kit.put(kit.box(0.006, 0.004, 0.27, 0.001), RUBBER, [s * (0.212 + i * 0.016), 0.1075, -0.005]);
      kit.headlight([s * 0.125, 0.262, -0.375], 0.038, BRASS);
      kit.add(kit.tube([[s * 0.125, 0.225, -0.365], [s * 0.12, 0.17, -0.35], [s * 0.06, 0.15, -0.35]], 0.006), BRASS);
      // Luchtsleuven in de motorkap.
      if (kit.rich) for (let i = 0; i < 6; i++) kit.put(kit.box(0.004, 0.05, 0.006, 0.001), BLACK, [s * (cap.side(-0.34 + i * 0.024, 0.22) + 0.0005), 0.215, -0.34 + i * 0.024]);
      kit.screw([s * 0.236, 0.107, -0.145]).screw([s * 0.236, 0.107, 0.135]);
    }
    // De grille: een koperen boog met spijlen, en een dopje erbovenop.
    kit.put(kit.box(0.13, 0.165, 0.016), look('#1a1712', 0.7), [0, 0.2, -0.396]);
    kit.add(kit.tube([[-0.068, 0.115, -0.402], [-0.07, 0.25, -0.402], [-0.045, 0.292, -0.402], [0.045, 0.292, -0.402], [0.07, 0.25, -0.402], [0.068, 0.115, -0.402]], 0.0085), BRASS);
    for (let i = 0; i < 7; i++) kit.put(kit.rod(0.0028, 0.0028, 0.165, 6), BRASS, [(i - 3) * 0.0175, 0.2, -0.406]);
    kit.put(kit.ball(0.013), BRASS, [0, 0.308, -0.392]);
    for (const z of [-0.418, 0.415]) kit.add(kit.tube([[-0.2, 0.11, z * 0.965], [-0.12, 0.112, z], [0.12, 0.112, z], [0.2, 0.11, z * 0.965]], 0.009), BRASS);
    screen(kit, 0.285, 0.075, 0.145, BRASS, 0.005);
    // De toeter rechts, met een rubberen bal.
    kit.put(new THREE.LatheGeometry([[0.006, 0], [0.007, 0.05], [0.012, 0.075], [0.026, 0.09]].map(([a, b]) => new THREE.Vector2(a!, b!)), 16), { ...BRASS, wear: 0 }, [0.186, 0.285, -0.12], [-Math.PI / 2, 0, 0]);
    kit.put(kit.ball(0.017), RUBBER, [0.186, 0.285, -0.105]);
    // De koffer achterop, met riemen en ernaast het nummerbord.
    kit.put(kit.box(0.2, 0.075, 0.062, 0.01), look('#7a4a2a', 0.55), [0, 0.215, 0.372]);
    for (const s of [-1, 1]) kit.put(kit.box(0.014, 0.079, 0.066, 0.003), look('#3a2415', 0.6), [s * 0.085, 0.215, 0.372]);
    pipe(kit, [-0.11, 0.105, 0.415], 0.0125, 0.1);
    return {
      shell: cap, doors: [{ z: 0, y: 0.19, size: 0.11 }], hood: { z: -0.27, size: 0.075 },
      plate: plate(kit, { y: 0.213, z: 0.409, tilt: 0 }, [0.08, 0.14, 0.4]),
      lights: { at: [0.125, 0.18, 0.392], w: 0.016, h: 0.016 }, pipes: [{ at: [-0.11, 0.105, 0.415] }],
    };
  },
};

const racer: Design = {
  rim: 0.205,
  front: { x: 0.229, z: -0.285, r: 0.088, wide: 0.09, tyre: 'glad', rim: look('#e0b03a', 0.25, 0.4) },
  rear: { x: 0.223, z: 0.28, r: 0.1, wide: 0.104, tyre: 'glad', rim: look('#e0b03a', 0.25, 0.4) },
  antenna: new THREE.Vector3(0.09, 0.2, 0.29),
  build(kit) {
    const lid = line([-0.415, 0.1], [-0.33, 0.145], [-0.18, 0.222], [0.24, 0.205], [0.4, 0.165]);
    const cap = kit.shell({
      front: -0.415, back: 0.395, square: 3.4, round: 0.022, tuck: 0.012, bottom: () => 0.062,
      width: line([-0.415, 0.045], [-0.3, 0.075], [-0.19, 0.155], [-0.05, 0.212], [0.12, 0.2], [0.24, 0.15], [0.395, 0.085]),
      top: (x, z) => lid(z) - x * x * 0.8,
    }, kit.painted());
    kit.put(kit.box(0.34, 0.008, 0.42, 0.003), BLACK, [0, 0.056, 0.02]);
    // Voorvleugel met twee flappen en opstaande eindplaten.
    kit.put(kit.box(0.5, 0.007, 0.075, 0.003), CREAM, [0, 0.062, -0.385], [0.1, 0, 0]);
    for (const s of [-1, 1]) {
      kit.put(kit.box(0.17, 0.006, 0.038, 0.002), kit.painted(), [s * 0.155, 0.083, -0.368], [0.35, 0, 0]);
      kit.put(kit.box(0.007, 0.06, 0.1, 0.002), kit.painted(0.8), [s * 0.25, 0.083, -0.375]);
      // Draagarmen naar de voorwielen: binnen aan de auto, buiten aan de as.
      const hang = (x: number): readonly [number, number, number] => [BONE.ground, BONE.chassis, 1 - THREE.MathUtils.clamp((Math.abs(x) - 0.07) / 0.1, 0, 1)];
      for (const [y, dz] of [[0.075, 0.035], [0.12, -0.03]] as const) kit.add(kit.tube([[s * 0.05, y, -0.3 - dz], [s * 0.19, 0.088, -0.285]], 0.0055), STEEL, hang);
      // Zijkasten met een donkere inlaat.
      kit.put(kit.box(0.03, 0.05, 0.006, 0.002), look('#111111', 0.8, 0, 0.2), [s * 0.158, 0.125, -0.188], [0, s * 0.5, 0]);
      // De achtervleugel staat laag, zodat er een staart overheen kan. De eindplaten zijn hoog.
      kit.put(kit.box(0.008, 0.15, 0.12, 0.003), kit.painted(0.8), [s * 0.246, 0.262, 0.365], [-0.12, 0, 0]);
      kit.put(kit.box(0.014, 0.075, 0.03, 0.003), BLACK, [s * 0.075, 0.185, 0.36], [-0.25, 0, 0]);
      kit.screw([s * 0.246, 0.226, 0.34], [0, 0, 0]);
      pipe(kit, [s * 0.036, 0.105, 0.414], 0.018, 0.07);
    }
    kit.put(kit.box(0.485, 0.01, 0.085, 0.004), CREAM, [0, 0.222, 0.36], [0.12, 0, 0]);
    kit.put(kit.box(0.485, 0.007, 0.03, 0.002), kit.painted(), [0, 0.24, 0.408], [0.45, 0, 0]);
    kit.add(kit.tube([[-0.12, 0.213, -0.185], [-0.08, 0.243, -0.21], [0, 0.254, -0.22], [0.08, 0.243, -0.21], [0.12, 0.213, -0.185]], 0.0055), GLASS);
    return {
      shell: cap, doors: [{ z: 0.02, y: 0.135, size: 0.095 }], hood: { z: -0.255, size: 0.08 },
      plate: plate(kit, { y: 0.178, z: 0.398, tilt: 0 }, [0.1, 0.12, 0.395]),
      lights: { at: [0.21, 0.29, 0.424], w: 0.022, h: 0.012 }, pipes: [{ at: [-0.036, 0.105, 0.414] }, { at: [0.036, 0.105, 0.414] }],
    };
  },
};

const pickup: Design = {
  rim: 0.27,
  front: { x: 0.233, z: -0.285, r: 0.1, wide: 0.076, tyre: 'straat', rim: look('#c9c9c4', 0.28, 0.7) },
  rear: { x: 0.233, z: 0.285, r: 0.1, wide: 0.076, tyre: 'straat', rim: look('#c9c9c4', 0.28, 0.7) },
  antenna: new THREE.Vector3(-0.16, 0.285, -0.24),
  build(kit) {
    const lid = line([-0.41, 0.272], [-0.35, 0.29], [-0.18, 0.3], [0.2, 0.27], [0.25, 0.215], [0.41, 0.212]);
    const cap = kit.shell({
      front: -0.41, back: 0.41, square: 10, round: 0.014, tuck: 0.01, bottom: () => 0.105,
      width: () => 0.236, top: (x, z) => lid(z) + (z < -0.19 && Math.abs(x) < 0.12 ? 0.007 : 0),
    }, kit.painted());
    for (const wheel of [this.front, this.rear]) kit.fender(wheel, 0.052, BLACK, 0.12, Math.PI - 0.12, 0.036);
    kit.put(kit.box(0.24, 0.02, 0.76), BLACK, [0, 0.1, 0]);
    // De laadbak: wanden, klep en een vloer met ribbels.
    for (const s of [-1, 1]) {
      kit.put(kit.box(0.018, 0.082, 0.185, 0.004), kit.painted(), [s * 0.222, 0.247, 0.318]);
      kit.put(kit.box(0.024, 0.01, 0.19, 0.003), BLACK, [s * 0.222, 0.29, 0.318]);
      kit.put(kit.box(0.044, 0.036, 0.01, 0.004), look('#fff6da', 0.1, 0, 0), [s * 0.178, 0.23, -0.409]);
      kit.put(kit.box(0.052, 0.044, 0.008, 0.004), CHROME, [s * 0.178, 0.23, -0.407]);
      // Spiegels op een steeltje.
      kit.add(kit.tube([[s * 0.215, 0.28, -0.17], [s * 0.245, 0.305, -0.175]], 0.004), BLACK);
      kit.put(kit.box(0.036, 0.03, 0.012, 0.004), BLACK, [s * 0.254, 0.32, -0.175]).put(kit.box(0.028, 0.022, 0.002, 0), CHROME, [s * 0.254, 0.32, -0.168]);
      kit.put(kit.box(0.006, 0.011, 0.04, 0.002), CHROME, [s * 0.237, 0.23, 0.085]);
      for (const z of [-0.37, -0.23]) kit.screw([s * 0.2, cap.top(0.2, z) + 0.001, z]);
    }
    kit.put(kit.box(0.45, 0.075, 0.016, 0.004), kit.painted(), [0, 0.243, 0.405]);
    if (kit.rich) for (let i = 0; i < 9; i++) kit.put(kit.box(0.018, 0.004, 0.15, 0.001), BLACK, [(i - 4) * 0.045, 0.215, 0.32]);
    // Lading: een gereedschapskist, een opgerold touw en een schepje. Het midden blijft vrij voor een staart.
    kit.put(kit.box(0.085, 0.05, 0.12, 0.006), look('#b8372c', 0.35), [-0.155, 0.242, 0.315]).put(kit.box(0.087, 0.006, 0.122, 0.002), STEEL, [-0.155, 0.257, 0.315]);
    kit.add(kit.tube([[-0.155, 0.267, 0.28], [-0.155, 0.285, 0.29], [-0.155, 0.285, 0.34], [-0.155, 0.267, 0.35]], 0.0045), BLACK);
    for (let i = 0; i < 3; i++) kit.put(new THREE.TorusGeometry(0.036 - i * 0.002, 0.0075, 6, 20), look('#c8a873', 0.95), [0.155, 0.226 + i * 0.013, 0.345], [Math.PI / 2, 0, 0]);
    kit.put(kit.rod(0.005, 0.005, 0.24, 8), look('#b98a52', 0.7), [0.09, 0.235, 0.3], [Math.PI / 2, 0, 0.35]);
    // Grille, koeienvanger en bumpers.
    kit.put(kit.box(0.26, 0.06, 0.01, 0.003), look('#171717', 0.7), [0, 0.228, -0.409]);
    for (let i = 0; i < 4; i++) kit.put(kit.box(0.255, 0.006, 0.01, 0.002), CHROME, [0, 0.207 + i * 0.014, -0.412]);
    for (const z of [-0.412, 0.412]) kit.put(kit.box(0.46, 0.04, 0.026), BLACK, [0, 0.14, z]);
    kit.add(kit.tube([[-0.1, 0.13, -0.418], [-0.1, 0.25, -0.418], [-0.07, 0.275, -0.418], [0.07, 0.275, -0.418], [0.1, 0.25, -0.418], [0.1, 0.13, -0.418]], 0.0085), CHROME);
    screen(kit, 0.29, 0.065, 0.165, BLACK, 0.0085);
    pipe(kit, [-0.15, 0.1, 0.424], 0.014, 0.08);
    return {
      shell: cap, doors: [{ z: -0.01, y: 0.195, size: 0.115 }], hood: { z: -0.29, size: 0.105 },
      plate: plate(kit, { y: 0.238, z: 0.413, tilt: 0 }, [0.14, 0.14, 0.427]),
      lights: { at: [0.19, 0.24, 0.414], w: 0.016, h: 0.028 }, pipes: [{ at: [-0.15, 0.1, 0.424] }],
    };
  },
};

const tractor: Design = {
  rim: 0.29,
  front: { x: 0.234, z: -0.315, r: 0.09, wide: 0.056, tyre: 'trekker', rim: look('#ece3cf', 0.28), hub: 'schijf' },
  rear: { x: 0.234, z: 0.215, r: 0.17, wide: 0.082, tyre: 'trekker', rim: look('#ece3cf', 0.28), hub: 'schijf' },
  antenna: new THREE.Vector3(0.1, 0.275, 0.29),
  build(kit) {
    const lid = line([-0.4, 0.315], [-0.3, 0.335], [-0.18, 0.345], [0.2, 0.29], [0.34, 0.27]);
    const cap = kit.shell({
      front: -0.4, back: 0.335, square: 5, round: 0.024, tuck: 0.012, bottom: line([-0.4, 0.15], [-0.2, 0.13], [0.335, 0.13]),
      width: line([-0.4, 0.088], [-0.24, 0.096], [-0.19, 0.125], [-0.12, 0.188], [0.2, 0.19], [0.335, 0.15]),
      top: (x, z) => lid(z) - x * x * 0.9,
    }, kit.painted());
    kit.put(kit.box(0.09, 0.05, 0.62), look('#3b3d3c', 0.5, 0.3, 1), [0, 0.125, -0.06]);
    kit.fender(this.rear, 0.092, kit.painted(), 0.42, Math.PI * 0.86, 0.024);
    for (const s of [-1, 1]) {
      kit.headlight([s * 0.108, 0.285, -0.375], 0.024, BLACK);
      // Drie sleuven waar de motor doorheen ademt.
      if (kit.rich) for (let i = 0; i < 3; i++) kit.put(kit.box(0.004, 0.01, 0.05, 0.001), look('#141414', 0.8), [s * (cap.side(-0.345, 0.2) + 0.0005), 0.18 + i * 0.02, -0.345]);
      kit.put(kit.box(0.05, 0.01, 0.075), BLACK, [s * 0.215, 0.13, -0.075]);
      kit.screw([s * 0.07, cap.top(0.07, -0.21) + 0.001, -0.21]);
    }
    // De radiateur met spijlen, een schoorsteen met een klepje en een trekhaak.
    kit.put(kit.box(0.135, 0.13, 0.012), look('#151515', 0.7), [0, 0.24, -0.4]);
    for (let i = 0; i < 5; i++) kit.put(kit.box(0.128, 0.007, 0.012, 0.002), look('#ece3cf', 0.3), [0, 0.192 + i * 0.024, -0.404]);
    kit.put(kit.box(0.15, 0.03, 0.03), look('#3b3d3c', 0.5, 0.3, 1), [0, 0.15, -0.405]);
    stack(kit, [0.05, 0.505, -0.29], 0.0115, 0.2, look('#4a4643', 0.5, 0.6, 0.3));
    kit.put(kit.box(0.09, 0.02, 0.09), look('#3b3d3c', 0.5, 0.3, 1), [0, 0.14, 0.36]).put(kit.ball(0.014), CHROME, [0, 0.163, 0.395]);
    // Een rugleuning, zo laag dat een staart eroverheen kan.
    kit.put(kit.box(0.2, 0.05, 0.02, 0.008), look('#2c2a28', 0.6), [0, 0.292, 0.262], [-0.2, 0, 0]);
    return {
      shell: cap, doors: [{ z: -0.245, y: 0.245, size: 0.085 }], hood: { z: -0.22, size: 0.075 },
      plate: plate(kit, { y: 0.228, z: 0.345, tilt: 0 }, [0.1, 0.17, 0.34]),
      lights: { at: [0.234, 0.31, 0.375], w: 0.02, h: 0.014 }, pipes: [{ at: [0.05, 0.505, -0.29], up: true }],
    };
  },
};

export const DESIGNS: Record<CarKind, Design> = { buggy, monster, oldtimer, racer, pickup, tractor };
