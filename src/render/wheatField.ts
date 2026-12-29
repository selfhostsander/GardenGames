import * as THREE from 'three';
import { wheatLayout } from '../maps/wheatLayout';
import { markLoose } from './loose';
import { shaded } from './joinery';
import { slab } from './metric';
import { quality } from './quality';
import { WORLD, plain, surface } from './surface';
import { seededRandom } from './textures';
import { WEATHER } from './weatherShade';

/**
 * Het graan langs de muren en de droge pollen op de baan. Eén vorm is een bosje halmen; de videokaart tekent dat bosje op
 * duizenden plekken en laat het waaien. Verder weg is een halm nog maar een paar driehoeken.
 */
const { bounds, hall, corner } = wheatLayout;
const { lerp } = THREE.MathUtils;

const TONE = {
  foot: new THREE.Color('#5f4522'), stem: new THREE.Color('#c79c50'), ear: new THREE.Color('#dba94c'), husk: new THREE.Color('#a8762c'), beard: new THREE.Color('#efd08a'),
};

/** Naait platte reepjes aan elkaar. Alle normalen wijzen vooral omhoog, dan vangt een heel veld het licht als één geheel. */
class Straw {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  private readonly index: number[] = [];

  /** Een reep langs punten. `wide` is de halve breedte per punt; een punt met breedte 0 wordt een spits. */
  strip(line: readonly THREE.Vector3[], side: THREE.Vector3, wide: readonly number[], tones: readonly THREE.Color[]): void {
    let before: number[] | null = null;
    line.forEach((at, i) => {
      const now = (wide[i]! > 0 ? [-1, 1] : [0]).map((way) => {
        this.position.push(at.x + side.x * way * wide[i]!, at.y + side.y * way * wide[i]!, at.z + side.z * way * wide[i]!);
        const out = new THREE.Vector3(at.x * 2 + side.x * way * 0.35, 1, at.z * 2 + side.z * way * 0.35).normalize();
        this.normal.push(out.x, out.y, out.z);
        this.color.push(tones[i]!.r, tones[i]!.g, tones[i]!.b);
        return this.position.length / 3 - 1;
      });
      if (before) {
        const [a, b] = [before[0]!, before.at(-1)!];
        const [c, d] = [now[0]!, now.at(-1)!];
        if (a !== b) this.index.push(a, b, d);
        if (c !== d) this.index.push(a, d, c);
      }
      before = now;
    });
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    geometry.setIndex(this.index);
    return geometry;
  }
}

/** Een bosje rijpe tarwe van ongeveer een meter hoog. */
function wheatTuft(stalks: number, isNear: boolean, thick: number): THREE.BufferGeometry {
  const random = seededRandom(811);
  const straw = new Straw();
  for (let i = 0; i < stalks; i++) {
    const [angle, away] = [i * 2.4 + random(), 0.025 + 0.075 * Math.sqrt(random())];
    const root = new THREE.Vector3(Math.sin(angle) * away, 0, Math.cos(angle) * away);
    const high = 0.8 + random() * 0.18;
    const lean = angle + (random() - 0.5) * 2;
    const bow = new THREE.Vector3(Math.sin(lean), 0, Math.cos(lean)).multiplyScalar(0.05 + random() * 0.07);
    const at = (t: number) => root.clone().addScaledVector(bow, t * t).setY(high * t);
    const turn = random() * Math.PI;
    const side = new THREE.Vector3(Math.cos(turn), 0, Math.sin(turn));
    const middle = TONE.foot.clone().lerp(TONE.stem, 0.7);
    if (isNear) straw.strip([at(0), at(0.4), at(0.75), at(1)], side, [0.0032, 0.0032, 0.0026, 0.002].map((w) => w * thick), [TONE.foot, middle, TONE.stem, TONE.stem]);
    else straw.strip([at(0), at(0.55), at(1)], side, [0.0042 * thick, 0.0042 * thick, 0.003 * thick], [TONE.foot, middle, TONE.stem]);

    // De aar knikt een beetje voorover.
    const nod = bow.clone().setY(0).normalize().multiplyScalar(0.35 + random() * 0.5).setY(1).normalize();
    const long = 0.085 + random() * 0.025;
    const light = 0.85 + random() * 0.25;
    const top = at(1);
    const rows = isNear ? 7 : 2;
    const cross = new THREE.Vector3().crossVectors(nod, side).normalize();
    for (const flat of [side, cross]) {
      const line = Array.from({ length: rows + 1 }, (_, n) => top.clone().addScaledVector(nod, (n / rows) * long));
      // Korrels steken om en om uit.
      const wide = line.map((_, n) => (n === rows ? 0 : isNear ? (n === 0 ? 0.004 : (n % 2 ? 0.0115 : 0.0075) * (1.1 - (0.5 * n) / rows)) : n ? 0.0115 : 0.005) * thick);
      straw.strip(line, flat, wide, line.map((_, n) => (n % 2 || !isNear ? TONE.ear : TONE.husk).clone().multiplyScalar(light)));
    }
    if (!isNear) continue;
    for (let hair = 0; hair < 5; hair++) {
      const from = top.clone().addScaledVector(nod, long * (0.35 + hair * 0.14));
      const way = nod.clone().addScaledVector(hair % 2 ? side : cross, hair < 2 ? 0.45 : -0.45).normalize();
      straw.strip([from, from.clone().addScaledVector(way, 0.075)], hair % 2 ? cross : side, [0.0009, 0], [TONE.ear, TONE.beard]);
    }
    if (i % 2) continue;
    // Een dor blad dat naar beneden krult.
    const out = new THREE.Vector3(Math.sin(turn * 2), 0, Math.cos(turn * 2));
    const knot = at(0.35 + random() * 0.3);
    straw.strip(
      [knot, knot.clone().addScaledVector(out, 0.07).setY(knot.y + 0.08), knot.clone().addScaledVector(out, 0.17).setY(knot.y + 0.02)],
      new THREE.Vector3(out.z, 0, -out.x), [0.003, 0.0055, 0], [middle, TONE.stem, TONE.beard],
    );
  }
  return straw.build();
}

/** Een pol dor gras. */
function grassTuft(blades: number, thick: number): THREE.BufferGeometry {
  const random = seededRandom(97);
  const straw = new Straw();
  const [dark, pale, green] = [new THREE.Color('#6d5a30'), new THREE.Color('#cdb375'), new THREE.Color('#8d8b48')];
  for (let i = 0; i < blades; i++) {
    const angle = i * 2.4 + random() * 0.6;
    const out = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle));
    const root = out.clone().multiplyScalar(random() * 0.035);
    const [high, far] = [0.07 + random() * 0.11, 0.02 + random() * 0.09];
    straw.strip(
      [root, root.clone().addScaledVector(out, far * 0.35).setY(high * 0.65), root.clone().addScaledVector(out, far).setY(high)],
      new THREE.Vector3(out.z, 0, -out.x), [0.0035 * thick, 0.0028 * thick, 0], [dark, i % 3 ? pale.clone().lerp(dark, 0.35) : green, pale],
    );
  }
  return straw.build();
}

let straw: THREE.MeshStandardMaterial | null = null;
/** Wat hoger zit, waait verder. Vlagen trekken als golven door het hele veld. */
const strawMaterial = () => (straw ??= plain('#ffffff', 0.85, 0, {
  vertexColors: true, side: THREE.DoubleSide, thin: true, behind: true, outdoors: true, patches: 0.16, through: '#4a3010', key: 'graan',
  extend: (shader) => {
    Object.assign(shader.uniforms, { strawTime: WORLD.time, strawWind: WORLD.wind, strawDrift: WEATHER.worldDrift });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float strawTime;\nuniform vec2 strawWind;\nuniform vec2 strawDrift;')
      .replace('vPlace = ( modelMatrix * placeHere ).xyz;', /* glsl */`vPlace = ( modelMatrix * placeHere ).xyz;
        vec2 drift = vPlace.xz - strawDrift * 1.6;
        float gust = 0.5 + 0.5 * sin( drift.x * 0.9 + 1.4 * sin( drift.y * 0.7 ) );
        float sway = 0.04 + 0.13 * gust * gust + 0.018 * sin( strawTime * 5.0 + vPlace.x * 6.0 + vPlace.z * 9.0 );
        vPlace.xz += strawWind * sway * vPlace.y * vPlace.y;
        mvPosition = viewMatrix * vec4( vPlace, 1.0 );
        gl_Position = projectionMatrix * mvPosition;`);
    // De normaal hoort bij het hele veld, dus de achterkant van een halm is niet anders.
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;');
  },
}));

interface Patch { minX: number; maxX: number; minZ: number; maxZ: number }

/** Van zo ver zie je de korrels in een aar niet meer. */
const NEAR = 7;
/** Zo lang is een stuk graan. Wat niet in beeld is, hoeft niet getekend te worden. */
const PIECE = 6;
/** Zo diep staan de halmen aan de rand dicht op elkaar. Daarachter zie je alleen de toppen. */
const FRONT = 0.55;

const [random, tint] = [seededRandom(4021), new THREE.Color()];
const place = new THREE.Matrix4();
const [spot, turn, size, UP] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3(0, 1, 0)];

/** Zet kopieën van één vorm neer. `at` geeft x, z en grootte. */
function spread(shapes: readonly THREE.BufferGeometry[], places: readonly (readonly [number, number, number])[]): THREE.InstancedMesh[] {
  const meshes = shapes.map((shape) => {
    const mesh = markLoose(new THREE.InstancedMesh(shape, strawMaterial(), places.length), 'grass');
    mesh.name = 'graan';
    mesh.receiveShadow = true;
    return mesh;
  });
  places.forEach(([x, z, scale], i) => {
    place.compose(spot.set(x, 0, z), turn.setFromAxisAngle(UP, random() * 6.28), size.set(1, scale, 1));
    const light = 0.8 + random() * 0.32;
    tint.setRGB(light * (0.98 + random() * 0.08), light, light * (0.85 + random() * 0.25));
    for (const mesh of meshes) {
      mesh.setMatrixAt(i, place);
      mesh.setColorAt(i, tint);
    }
  });
  for (const mesh of meshes) mesh.computeBoundingSphere();
  return meshes;
}

/** Een rand graan. `edge` is hoe ver een plek van de voorkant af ligt. */
function field(root: THREE.Group, { minX, maxX, minZ, maxZ }: Patch, edge: (x: number, z: number) => number, shapes: { near: THREE.BufferGeometry; far: THREE.BufferGeometry }, share: number): void {
  const [across, deep] = [Math.max(1, Math.round((maxX - minX) / PIECE)), Math.max(1, Math.round((maxZ - minZ) / PIECE))];
  for (let i = 0; i < across; i++) for (let k = 0; k < deep; k++) {
    const piece = { x: lerp(minX, maxX, i / across), z: lerp(minZ, maxZ, k / deep), wide: (maxX - minX) / across, long: (maxZ - minZ) / deep };
    const places: [number, number, number][] = [];
    const most = piece.wide * piece.long * 52 * share;
    for (let n = 0; n < most; n++) {
      const [x, z] = [piece.x + random() * piece.wide, piece.z + random() * piece.long];
      if (edge(x, z) > FRONT && random() > 0.27) continue;
      places.push([x, z, 0.92 + random() * 0.18]);
    }
    const [near, far] = spread([shapes.near, shapes.far], places) as [THREE.InstancedMesh, THREE.InstancedMesh];
    if (quality().tier === 'laag') {
      root.add(far);
      continue;
    }
    // Een LOD meet vanaf zijn eigen midden.
    const lod = new THREE.LOD();
    const middle = new THREE.Vector3(piece.x + piece.wide / 2, 0, piece.z + piece.long / 2);
    lod.position.copy(middle);
    for (const mesh of [near, far]) mesh.position.copy(middle).negate();
    lod.addLevel(near).addLevel(far, NEAR, 0.05);
    root.add(lod);
  }
}

/** Alles wat van stro is: het graan rondom en de pollen op de grond. */
export function buildWheatField(root: THREE.Object3D): void {
  const { detail, tier } = quality();
  const low = tier === 'laag';
  const thick = lerp(1.7, 1, detail);
  const shapes = { near: wheatTuft(low ? 5 : 7, true, thick), far: wheatTuft(low ? 5 : 7, false, thick * 1.25) };
  const share = lerp(0.35, 1, detail);
  const grown = new THREE.Group();
  grown.name = 'graan';
  // Halmen horen niet samengevoegd te worden, want dan verdwijnt het verschil tussen dichtbij en ver weg.
  grown.userData.apart = true;
  root.add(grown);

  const EDGE = 0.14;
  const { minX, minZ, maxZ } = bounds;
  const sides: [Patch, (x: number, z: number) => number][] = [
    [{ minX: minX - EDGE, maxX: hall.maxX, minZ: hall.minZ, maxZ: minZ - EDGE }, (_, z) => minZ - EDGE - z],
    [{ minX: minX - EDGE, maxX: hall.maxX, minZ: maxZ + EDGE, maxZ: hall.maxZ }, (_, z) => z - maxZ - EDGE],
    [{ minX: hall.minX, maxX: minX - EDGE, minZ: hall.minZ, maxZ: hall.maxZ }, (x) => minX - EDGE - x],
    ...[-1, 1].map((side): [Patch, (x: number, z: number) => number] => {
      const [a, b] = [side * (corner.inside + EDGE), side * maxZ];
      return [{ minX: corner.minX + EDGE, maxX: hall.maxX, minZ: Math.min(a, b), maxZ: Math.max(a, b) }, (x, z) => Math.min(x - corner.minX - EDGE, Math.abs(z) - corner.inside - EDGE)];
    }),
  ];
  for (const [patch, edge] of sides) {
    field(grown, patch, edge, shapes, share);
    // Tussen de halmen is het donker van het stro erachter, dus je kijkt nergens tot op de grond.
    const back = 0.3;
    const core = { minX: Math.max(hall.minX, patch.minX + (edge(patch.minX, patch.maxZ - 1) < 0.1 ? back : 0)), maxX: patch.maxX, minZ: patch.minZ, maxZ: patch.maxZ };
    if (patch.maxX < 0) core.maxX -= back;
    else if (patch.minZ > 0) core.minZ += back;
    else core.maxZ -= back;
    // Onderin donker, en bovenaan net zo licht als de halmen ervoor.
    const [low, high] = [new THREE.Color('#5a4024'), new THREE.Color(1.5, 1.05, 0.5)];
    const mesh = new THREE.Mesh(shaded(slab(core.maxX - core.minX, 0.68, core.maxZ - core.minZ), (_, y) => (y > 0 ? high : low)), surface('stro', { vertexColors: true, patches: 0.3 }));
    mesh.position.set((core.minX + core.maxX) / 2, 0.34, (core.minZ + core.maxZ) / 2);
    mesh.name = 'graan';
    mesh.receiveShadow = true;
    root.add(mesh);
  }

  // Dor gras: veel langs de randen, bijna niets op de baan zelf.
  const pollen: [number, number, number][][] = Array.from({ length: 8 }, () => []);
  for (let i = 0; i < 9000 * share; i++) {
    const x = lerp(minX + 0.1, corner.minX, random());
    const z = (random() * 2 - 1) * (maxZ - 0.06);
    const toEdge = Math.min(maxZ - Math.abs(z), x - minX);
    // Bij de lijnen blijft het schoon.
    if (random() > 0.012 + 0.988 * Math.exp(-toEdge / 0.6) || Math.min(Math.abs(x - wheatLayout.startLine), Math.abs(x - wheatLayout.finishLine)) < 0.6) continue;
    pollen[Math.min(7, Math.floor(((x - minX) / (corner.minX - minX)) * 8))]!.push([x, z, 0.6 + random() * 0.7]);
  }
  const tuft = grassTuft(low ? 7 : 15, thick);
  for (const places of pollen) if (places.length) grown.add(...spread([tuft], places));
}
