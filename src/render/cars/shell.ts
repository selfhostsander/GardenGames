import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { quality } from '../quality';

/**
 * De kuip waar het dier in zit. In elke auto even groot, dus een dier dat in de ene auto past, past in ze allemaal.
 * Gezien vanuit het midden van de auto, met de neus naar min z. `deep` is hoe ver de stoel onder de rand ligt.
 */
export const CABIN = { z: 0.03, half: 0.172, long: 0.205, deep: 0.12 } as const;

/** Een wiel aan de linkerkant heeft x onder nul. */
export interface Arch { z: number; y: number; r: number; inner: number }

export interface ShellPlan {
  /** Hoogte van de rand van de kuip. */
  rim: number;
  front: number;
  back: number;
  /** Hoe hoekig de auto van boven gezien is: 2 is een ovaal, 8 bijna een blok. */
  square: number;
  bottom: (z: number) => number;
  /** Halve breedte. */
  width: (z: number) => number;
  /** Hoogte van motorkap en achterkant. Naast de kuip gaat hij vanzelf over in de rand. */
  top: (x: number, z: number) => number;
  /** Hoe rond de bovenrand is, in meters. */
  round: number;
  /** Zoveel smaller is de onderkant. */
  tuck: number;
  arches: readonly Arch[];
}

export interface Shell {
  geometry: THREE.BufferGeometry;
  /** Hoogte van de carrosserie op deze plek, buiten de kuip. */
  top: (x: number, z: number) => number;
  /** Halve breedte op deze plek en hoogte. */
  side: (z: number, y: number) => number;
}

const ease = (low: number, high: number, at: number) => THREE.MathUtils.smoothstep(at, low, high);

/** Punten op gelijke afstand langs een hoekig ovaal van -1 tot 1. Begint midden voor en gaat rechtsom. */
function loop(count: number, square: number): [x: number, z: number][] {
  const fine = Array.from({ length: 1441 }, (_, i): [number, number] => {
    const angle = (i / 1440) * Math.PI * 2;
    const [s, c] = [Math.sin(angle), Math.cos(angle)];
    return [Math.sign(s) * Math.abs(s) ** (2 / square), -Math.sign(c) * Math.abs(c) ** (2 / square)];
  });
  const far = [0];
  for (let i = 1; i < fine.length; i++) far.push(far[i - 1]! + Math.hypot(fine[i]![0] - fine[i - 1]![0], fine[i]![1] - fine[i - 1]![1]));
  let k = 0;
  return Array.from({ length: count }, (_, i) => {
    const wanted = (far.at(-1)! * i) / count;
    while (far[k + 1]! < wanted) k++;
    return fine[k]!;
  });
}

/** Hoe ver buiten de kuip een plek is: 1 is precies op de rand. */
export const outsideCabin = (x: number, z: number): number =>
  (Math.abs(x / CABIN.half) ** 3 + Math.abs((z - CABIN.z) / CABIN.long) ** 3) ** (1 / 3);

/**
 * Een plastic kap uit één stuk, met een gat voor de kuip en ruimte voor de wielen. De huid loopt van onder de auto langs
 * de zijkant omhoog, over de bovenrand naar de kuip, en daarbinnen weer omlaag tot op de vloer.
 */
export function shell({ rim, front, back, square, bottom, width, top, round, tuck, arches }: ShellPlan): Shell {
  const rich = quality().detail > 0.5;
  const around = rich ? 144 : 60;
  const [sides, tops] = rich ? [13, 10] : [6, 5];
  const [middle, half] = [(front + back) / 2, (back - front) / 2];

  const height = (x: number, z: number) => THREE.MathUtils.lerp(rim, top(x, z), ease(1.02, 1.4, outsideCabin(x, z)));
  const wide = (z: number, y: number) => {
    const low = 1 - ease(bottom(z), bottom(z) + 0.09, y);
    let x = width(z) - tuck * low;
    // Rond een wiel is de zijkant ingedeukt.
    for (const arch of arches) if (Math.hypot(z - arch.z, y - arch.y) < arch.r) x = Math.min(x, arch.inner);
    return x;
  };

  const outer = loop(around, square);
  const inner = loop(around, 3);
  const positions: number[] = [];
  const rows = 1 + sides + 1 + tops + 4;
  for (let i = 0; i < around; i++) {
    const [ox, oz] = outer[i]!;
    const [ix, iz] = inner[i]!;
    const z = middle + oz * half;
    const [low, cx, cz] = [bottom(z), ix * CABIN.half, CABIN.z + iz * CABIN.long];
    const put = (x: number, y: number, zz: number) => positions.push(x, y, zz);
    const high = height(ox * width(z), z) - round;
    put(0, low, z * 0.6);
    for (let j = 0; j <= sides; j++) {
      const y = THREE.MathUtils.lerp(low, high, j / sides);
      put(ox * wide(z, y), y, z);
    }
    const [ex, across] = [ox * width(z), Math.hypot(cx - ox * width(z), cz - z)];
    for (let j = 1; j <= tops; j++) {
      // Eerst een kwart cirkel over de bovenrand, en dan vlak naar de kuip toe.
      const curve = rich ? 4 : 2;
      const angle = Math.min(1, j / curve) * (Math.PI / 2);
      const bend = Math.min(round, across * 0.45) * (1 - Math.cos(angle));
      const u = j <= curve ? bend / across : THREE.MathUtils.lerp(Math.min(round, across * 0.45) / across, 1, (j - curve) / (tops - curve));
      const [x, zz] = [THREE.MathUtils.lerp(ex, cx, u), THREE.MathUtils.lerp(z, cz, u)];
      put(x, height(x, zz) - round * (1 - Math.sin(angle)), zz);
    }
    const floor = rim - CABIN.deep;
    put(cx * 0.985, rim - 0.02, CABIN.z + iz * CABIN.long * 0.985);
    put(cx * 0.97, floor + 0.012, CABIN.z + iz * CABIN.long * 0.97);
    put(cx * 0.9, floor, CABIN.z + iz * CABIN.long * 0.9);
    put(0, floor, CABIN.z);
  }
  const index: number[] = [];
  for (let i = 0; i < around; i++) for (let j = 0; j < rows - 1; j++) {
    const [a, b] = [i * rows + j, ((i + 1) % around) * rows + j];
    index.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const smooth = new THREE.BufferGeometry();
  smooth.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  smooth.setIndex(index);
  smooth.computeVertexNormals();
  // Rond de wielen een scherpe vouw, anders loopt daar een donkere veeg over de zijkant.
  const geometry = rich && arches.length ? toCreasedNormals(smooth, 0.75) : smooth;
  return { geometry, top: height, side: wide };
}

/** De rand van de kuip als lijn, voor een rubberen bies. */
export function cabinEdge(rim: number): THREE.CatmullRomCurve3 {
  return new THREE.CatmullRomCurve3(loop(40, 3).map(([x, z]) => new THREE.Vector3(x * CABIN.half, rim, CABIN.z + z * CABIN.long)), true);
}
