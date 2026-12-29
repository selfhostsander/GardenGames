import * as THREE from 'three';
import type { V3 } from '../animals/flesh';
import { slab } from '../metric';
import { merge } from '../shapes';
import { finish, plain } from '../surface';
import { bundle, merged, wrap } from './ffaGear';

/** De drie lampen, van boven naar beneden. */
export const LAMPS = ['rood', 'oranje', 'groen'] as const;
export type Lamp = (typeof LAMPS)[number];

/** Maten van het kastje, met zijn achterkant tegen haar borst en zijn bovenkant onder haar lellen. Niet hoger, want dan zie je haar poten niet dansen. */
const BOX = { wide: 0.112, high: 0.204, deep: 0.052, top: 0.35, back: -0.167 } as const;
const LENS = { radius: 0.0262, gap: 0.0635 } as const;
const COLORS: Record<Lamp, { glass: string; glow: string }> = {
  rood: { glass: '#7a1c17', glow: '#ff2c1c' },
  oranje: { glass: '#7a4a12', glow: '#ff9a14' },
  groen: { glass: '#1d5a2a', glow: '#2dff52' },
};

let pattern: THREE.DataTexture | null = null;
/** Het glas van een echt stoplicht heeft een raster van kleine lensjes, en is in het midden het felst. */
function raster(): THREE.DataTexture {
  if (pattern) return pattern;
  const size = 96;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [u, v] = [(x / (size - 1)) * 2 - 1, (y / (size - 1)) * 2 - 1];
    // Zeshoekig verspringende bolletjes.
    const row = Math.floor((v + 1) * 6.5);
    const [a, b] = [(((u + 1) * 6 + (row % 2) * 0.5) % 1) * 2 - 1, (((v + 1) * 6.5) % 1) * 2 - 1];
    const bead = Math.max(0, 1 - (a * a + b * b) * 0.62);
    const light = (0.5 + 0.5 * bead) * (1 - 0.35 * Math.min(1, u * u + v * v));
    data.set([light * 255, light * 255, light * 255, 255], (y * size + x) * 4);
  }
  pattern = new THREE.DataTexture(data, size, size);
  Object.assign(pattern, { magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, needsUpdate: true });
  return pattern;
}

export interface TrafficLight {
  /** Hangt om haar nek. `swing` schommelt om de bovenkant, `root` schuift hem om haar lijf heen naar haar zij. */
  root: THREE.Group;
  swing: THREE.Group;
  /** De banden, die op haar lijf blijven liggen. */
  straps: THREE.Group;
  /** Hoe fel elke lamp brandt, van 0 tot 1. */
  shine(lamp: Lamp, bright: number): void;
}

/** Het stoplichtkastje: een donkere kast met een wit gerand schild, drie bolle glazen en een kapje boven elk glas. */
export function trafficLight(): TrafficLight {
  const { wide, high, deep, top, back } = BOX;
  const front = back - deep;
  const middle = top - high / 2;
  const [paint, white] = [plain('#2e2218', 0.42), plain('#e6e1d6', 0.6)];
  const shade = plain('#1d1510', 0.5, 0, { side: THREE.DoubleSide });
  const at = (i: number) => middle + (1 - i) * LENS.gap;
  const house = merged([
    slab(wide, high, deep, 'flat', 0.012).translate(0, middle, back - deep / 2),
    // Het achtergrondschild steekt er rondom iets buiten.
    slab(wide + 0.03, high + 0.024, 0.007).translate(0, middle, back - 0.012),
    // Naden tussen de drie delen van de kast, en een ring om elk glas.
    ...LAMPS.map((_, i) => new THREE.TorusGeometry(LENS.radius + 0.002, 0.0034, 8, 32).translate(0, at(i), front - 0.001)),
  ]);
  const border = merged([-1, 1].flatMap((side) => [
    slab(0.0055, high + 0.028, 0.008).translate(side * (wide / 2 + 0.0145), middle, back - 0.012),
    slab(wide + 0.034, 0.0055, 0.008).translate(0, middle + side * (high / 2 + 0.0115), back - 0.012),
  ]));
  const seams = merged([0.5, 1.5].map((i) => slab(wide + 0.001, 0.0022, deep - 0.01).translate(0, at(i), back - deep / 2 - 0.0055)));
  // Een kapje: een halve buis boven het glas, van voren schuin afgesneden.
  const visors = merged(LAMPS.map((_, i) => wrap(22, 5, (u, v) => {
    const a = (u - 0.5) * Math.PI * 1.32;
    const long = 0.01 + 0.026 * Math.cos(a * 0.62);
    const r = LENS.radius + 0.0045;
    return [Math.sin(a) * r, at(i) + Math.cos(a) * r - v * 0.003, front - v * long];
  }, false)));
  const box = bundle([house, paint], [border, white], [seams, shade], [visors, shade]);

  const power = { value: new THREE.Vector3() };
  const domes = LAMPS.map((lamp, i) => {
    const dome = new THREE.SphereGeometry(1, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    // Recht van voren geplakt, dan blijft het raster rond.
    const { position, uv } = dome.attributes as Record<string, THREE.BufferAttribute>;
    for (let k = 0; k < position!.count; k++) uv!.setXY(k, position!.getX(k) * 0.5 + 0.5, position!.getZ(k) * 0.5 + 0.5);
    const fill = (name: string, color: THREE.Color | THREE.Vector3) => dome.setAttribute(name, new THREE.Float32BufferAttribute(Array.from({ length: position!.count }, () => color.toArray()).flat(), 3));
    fill('color', new THREE.Color(COLORS[lamp].glass));
    fill('glow', new THREE.Color(COLORS[lamp].glow));
    // Een 1 bij de lamp waar dit glas van is.
    fill('lamp', new THREE.Vector3().setComponent(i, 1));
    return dome.scale(LENS.radius, 0.0095, LENS.radius).rotateX(-Math.PI / 2).translate(0, at(i), front - 0.0005);
  });
  // Drie glazen in één keer getekend, en toch elk met hun eigen licht.
  const glass = finish(new THREE.MeshStandardMaterial({ map: raster(), vertexColors: true, roughness: 0.22 }), {
    patches: 0, key: 'stoplicht',
    extend: (shader) => {
      shader.uniforms.power = power;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 glow;\nattribute vec3 lamp;\nuniform vec3 power;\nvarying vec3 vGlow;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow * dot( lamp, power );');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGlow;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vGlow * texture2D( map, vMapUv ).rgb;');
    },
  });
  box.add(new THREE.Mesh(merge(...domes), glass));

  const [root, swing] = [new THREE.Group(), new THREE.Group()];
  swing.position.set(0, top, back);
  box.position.set(0, -top, -back);
  swing.add(box);
  root.add(swing);
  return { root, swing, straps: straps(), shine: (lamp, bright) => power.value.setComponent(LAMPS.indexOf(lamp), bright * (lamp === 'groen' ? 2.1 : lamp === 'oranje' ? 2.2 : 2.8)) };
}

/** Twee petrolkleurige banden over haar schouders en een om haar buik. Ze volgen de vorm van haar veren. */
function straps(): THREE.Group {
  const cloth = plain('#2f7f7a', 0.85, 0, { side: THREE.DoubleSide });
  const ribbon = (points: readonly V3[], out: (t: number) => V3, broad: (t: number) => V3) => {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    return wrap(8, 26, (u, v) => {
      const { x, y, z } = curve.getPoint(v);
      const [side, up] = [Math.cos(u * Math.PI * 2) * 0.008, Math.sin(u * Math.PI * 2) * 0.0022];
      const [o, b] = [out(v), broad(v)];
      return [x + b[0] * side + o[0] * up, y + b[1] * side + o[1] * up, z + b[2] * side + o[2] * up];
    });
  };
  const over = [-1, 1].map((side) => ribbon(
    [[side * 0.05, 0.335, -0.156], [side * 0.057, 0.363, -0.128], [side * 0.056, 0.356, -0.075], [side * 0.05, 0.342, -0.02], [side * 0.03, 0.337, 0.03]],
    (t) => [side * 0.35, 1, -0.6 + t * 0.8], () => [1, side * -0.3, 0],
  ));
  const cross = ribbon([[-0.05, 0.337, 0.012], [0, 0.3445, 0.02], [0.05, 0.337, 0.012]], () => [0, 1, 0], () => [0, 0, 1]);
  return bundle([merged([...over, cross]), cloth]);
}

/** Een petrolkleurig petje met een klep, over haar kam heen. */
export function cap(): THREE.Group {
  const felt = plain('#2f7f7a', 0.88, 0, { side: THREE.DoubleSide });
  const dark = plain('#205c58', 0.8, 0, { side: THREE.DoubleSide });
  const crown = wrap(32, 9, (u, v) => {
    const a = u * Math.PI * 2;
    const t = v * 0.5 * Math.PI;
    // Van boven naar beneden een halve bol, met zes panden die net iets bollen.
    const r = Math.sin(t) ** 0.82 * (1 + 0.018 * Math.abs(Math.sin(a * 3)));
    return [Math.sin(a) * 0.0365 * r, 0.449 + Math.cos(t) * 0.0315, -0.14 + Math.cos(a) * 0.041 * r];
  });
  const brim = wrap(20, 6, (u, v) => {
    const a = (u - 0.5) * Math.PI * 0.94;
    const far = v * 0.036 * Math.cos(a) ** 0.6;
    return [Math.sin(a) * (0.0355 + v * 0.003), 0.4515 - v * v * 0.007 - Math.sin(a) ** 2 * 0.007 * v, -0.142 - Math.cos(a) * 0.04 - far];
  }, false);
  const hem = wrap(32, 1, (u, v) => [Math.sin(u * Math.PI * 2) * 0.0372, 0.4555 - v * 0.0065, -0.14 + Math.cos(u * Math.PI * 2) * 0.0417]);
  const button = new THREE.SphereGeometry(0.0042, 10, 6).scale(1, 0.6, 1).translate(0, 0.481, -0.14);
  return bundle([merged([crown, brim]), felt], [merged([hem, button]), dark]);
}
