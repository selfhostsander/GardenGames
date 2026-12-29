import * as THREE from 'three';
import { clamp, type V3 } from '../animals/flesh';
import { ABOVE_SHADOW } from '../groundShadow';
import { quality } from '../quality';
import type { HenRig } from './rig';

/** Een plek op een kledingstuk: hoe ver om het lijf heen (nul is boven, positief is rechts), hoe ver langs de hartlijn, en hoe ver van de veren af. */
export interface Stitch { around: number; along: number; off?: number }

export interface Cloth {
  columns: number;
  rows: number;
  /** `a` loopt van 0 tot 1 over de kolommen, `b` over de rijen. */
  at(a: number, b: number): Stitch;
  /** Laat stof hangen, of buigt een kraag om. */
  shape?(at: THREE.Vector3, a: number, b: number): void;
  /** De eerste en de laatste kolom zitten aan elkaar. */
  closed?: boolean;
  /** De ene kant van de stof is de andere kant op gekeerd. */
  flip?: boolean;
}

const JOINTS = 15;
const TURN = Math.PI * 2;
/** Kippenkleren zijn van fijne stof: de draden zijn dunner dan bij een parasol. */
const FINE = 2.4;

/** Zo groot is een vakje bij het zoeken naar veren die uitsteken. */
const BIN = 0.012;
const AROUND = [-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z) => [x, y, z] as const)));
const keyOf = (x: number, y: number, z: number) => (Math.floor(x / BIN) + 512) * 1048576 + (Math.floor(y / BIN) + 512) * 1024 + Math.floor(z / BIN) + 512;

/**
 * Neemt de maat van een kip. Rond een kromme lijn door haar lijf meten we per plek hoe ver de veren uitsteken. Stof die daar
 * net buiten ligt, prikt nergens doorheen, en krijgt dezelfde gewrichten als de veren eronder: buigt haar nek, dan buigt haar sjaal
 * precies mee.
 */
export class Fitting {
  private readonly centers: THREE.Vector3[];
  private readonly ups: THREE.Vector3[] = [];
  private readonly ways: THREE.Vector3[] = [];
  private readonly reach: Float32Array;
  private readonly pull: Float32Array;
  /** Hoe ver de veren daar opschuiven als ze haar vleugels helemaal opent. */
  private readonly spread: Float32Array;
  private readonly bird: THREE.SkinnedMesh;
  private readonly openings = new Map<number, Map<number, THREE.Vector3[]>>();
  readonly length: number;

  /** `takes` zegt welke veren meetellen, aan de hand van hun gewrichten. Vleugels blijven meestal buiten de jas. */
  constructor(rig: HenRig, axis: readonly V3[], private readonly rings: number, private readonly sides: number, takes: (share: (joint: number) => number, at: V3) => boolean) {
    this.bird = rig.root.children.find((part): part is THREE.SkinnedMesh => part instanceof THREE.SkinnedMesh)!;
    const line = new THREE.CatmullRomCurve3(axis.map((at) => new THREE.Vector3(...at)));
    this.length = line.getLength();
    this.centers = line.getSpacedPoints(rings - 1);
    for (let i = 0; i < rings; i++) {
      const way = line.getTangentAt(i / (rings - 1));
      this.ways.push(way);
      this.ups.push(new THREE.Vector3(1, 0, 0).cross(way).negate().normalize());
    }
    this.reach = new Float32Array(rings * sides);
    this.pull = new Float32Array(rings * sides * JOINTS);
    this.spread = new Float32Array(rings * sides * 3);
    this.measure(takes);
  }

  private measure(takes: (share: (joint: number) => number, at: V3) => boolean): void {
    const { rings, sides, reach, pull, spread } = this;
    const { position, skinIndex, skinWeight } = this.bird.geometry.attributes as Record<string, THREE.BufferAttribute>;
    const opened = this.bird.geometry.morphAttributes.position![0]!;
    const [at, away] = [new THREE.Vector3(), new THREE.Vector3()];
    const step = this.length / (rings - 1);
    let i = 0;
    const share = (joint: number) => {
      let sum = 0;
      for (let k = 0; k < 4; k++) if (skinIndex!.getComponent(i, k) === joint) sum += skinWeight!.getComponent(i, k);
      return sum;
    };
    const found: { i: number; cell: number; radius: number }[] = [];
    for (; i < position!.count; i++) {
      at.fromBufferAttribute(position!, i);
      let ring = -1;
      let least = step * 0.75;
      for (let k = 0; k < rings; k++) {
        const [center, way] = [this.centers[k]!, this.ways[k]!];
        const off = Math.abs((at.x - center.x) * way.x + (at.y - center.y) * way.y + (at.z - center.z) * way.z);
        if (off < least) {
          ring = k;
          least = off;
        }
      }
      if (ring < 0) continue;
      away.copy(at).sub(this.centers[ring]!);
      const up = away.dot(this.ups[ring]!);
      const radius = Math.hypot(up, away.x);
      if (radius < 0.006 || radius > 0.2 || !takes(share, [at.x, at.y, at.z])) continue;
      const side = Math.round(((Math.atan2(away.x, up) / TURN + 1) % 1) * sides) % sides;
      const cell = ring * sides + side;
      if (radius > reach[cell]!) reach[cell] = radius;
      found.push({ i, cell, radius });
    }
    // Alleen de buitenste veren tellen mee voor hoe de stof beweegt: daar ligt hij op.
    const many = new Float32Array(rings * sides);
    for (const { i: at, cell, radius } of found) {
      if (radius < reach[cell]! * 0.94) continue;
      many[cell]!++;
      for (let k = 0; k < 4; k++) pull[cell * JOINTS + skinIndex!.getComponent(at, k)]! += skinWeight!.getComponent(at, k);
      for (let k = 0; k < 3; k++) spread[cell * 3 + k]! += opened.getComponent(at, k);
    }
    many.forEach((count, cell) => { for (let k = 0; k < 3 && count > 0; k++) spread[cell * 3 + k]! /= count; });
    for (let cell = 0; cell < many.length; cell++) for (let k = 0; k < JOINTS && many[cell]! > 0; k++) pull[cell * JOINTS + k]! /= many[cell]!;
    this.fill();
    // Een veertje dat net tussen twee meetpunten uitsteekt, telt ook voor de buren mee.
    this.sweep(reach, 1, (own, before, after, left, right) => Math.max(own, left * 0.985, right * 0.985, (before + after) / 2));
    for (let k = 0; k < 2; k++) this.sweep(reach, 1, (own, a, b, c, d) => own * 0.4 + (a + b + c + d) * 0.15);
    for (let k = 0; k < 3; k++) for (const [values, size] of [[pull, JOINTS], [spread, 3]] as const) this.sweep(values, size, (own, a, b, c, d) => own * 0.4 + (a + b + c + d) * 0.15);
  }

  /** Waar geen veer zat, nemen we het gemiddelde van de buren. */
  private fill(): void {
    for (let turn = 0; turn < 40 && this.reach.some((value) => value === 0); turn++) {
      this.sweep(this.reach, 1, (own, a, b, c, d) => {
        const many = Number(a > 0) + Number(b > 0) + Number(c > 0) + Number(d > 0);
        return own > 0 || many === 0 ? own : (a + b + c + d) / many;
      });
      this.sweep(this.pull, JOINTS, (own, a, b, c, d) => own || (a + b + c + d) * 1e-3);
    }
  }

  private sweep(values: Float32Array, size: number, blend: (own: number, before: number, after: number, left: number, right: number) => number): void {
    const { rings, sides } = this;
    const before = values.slice();
    for (let ring = 0; ring < rings; ring++) for (let side = 0; side < sides; side++) {
      const [own, low, high] = [ring * sides, Math.max(0, ring - 1) * sides, Math.min(rings - 1, ring + 1) * sides];
      const [left, right] = [(side + sides - 1) % sides, (side + 1) % sides];
      for (let k = 0; k < size; k++) values[(own + side) * size + k] = blend(before[(own + side) * size + k]!, before[(low + side) * size + k]!, before[(high + side) * size + k]!, before[(own + left) * size + k]!, before[(own + right) * size + k]!);
    }
  }

  /** De vier meetpunten om deze plek heen, met hoe zwaar ze tellen. */
  private around({ around, along }: Stitch): [cell: number, weight: number][] {
    const { rings, sides } = this;
    const [r, s] = [clamp(along / this.length) * (rings - 1), (((around / TURN) % 1) + 1) % 1 * sides];
    const [r0, s0] = [Math.min(rings - 2, Math.floor(r)), Math.floor(s) % sides];
    const [fr, fs] = [r - r0, s - Math.floor(s)];
    const s1 = (s0 + 1) % sides;
    return [[r0 * sides + s0, (1 - fr) * (1 - fs)], [r0 * sides + s1, (1 - fr) * fs], [(r0 + 1) * sides + s0, fr * (1 - fs)], [(r0 + 1) * sides + s1, fr * fs]];
  }

  /** Een plek net buiten de veren. */
  point(stitch: Stitch): THREE.Vector3 {
    const { around, along, off = 0 } = stitch;
    const at = clamp(along / this.length) * (this.rings - 1);
    const [i, t] = [Math.min(this.rings - 2, Math.floor(at)), at - Math.min(this.rings - 2, Math.floor(at))];
    const mixed = (list: readonly THREE.Vector3[]) => list[i]!.clone().lerp(list[i + 1]!, t);
    const radius = this.around(stitch).reduce((sum, [cell, weight]) => sum + this.reach[cell]! * weight, 0) + off;
    const over = along < 0 ? along : Math.max(0, along - this.length);
    return mixed(this.centers).addScaledVector(mixed(this.ups).normalize(), Math.cos(around) * radius).addScaledVector(mixed(this.ways), over).add(new THREE.Vector3(Math.sin(around) * radius, 0, 0));
  }

  /** Hoe ver de stof hier opschuift als haar vleugels opengaan. */
  private opens(stitch: Stitch): V3 {
    return [0, 1, 2].map((k) => this.around(stitch).reduce((sum, [cell, weight]) => sum + this.spread[cell * 3 + k]! * weight, 0)) as unknown as V3;
  }

  /** De gewrichten van de veren op deze plek: hoogstens vier, samen één. */
  private bonds(stitch: Stitch): [number, number][] {
    const sums = Array.from({ length: JOINTS }, (_, joint): [number, number] => [joint, this.around(stitch).reduce((sum, [cell, weight]) => {
      let all = 1e-12;
      for (let k = 0; k < JOINTS; k++) all += this.pull[cell * JOINTS + k]!;
      return sum + (this.pull[cell * JOINTS + joint]! / all) * weight;
    }, 0)]);
    const best = sums.sort((a, b) => b[1] - a[1]).slice(0, 4);
    const all = best.reduce((sum, [, weight]) => sum + weight, 0) || 1;
    return best.map(([joint, weight]) => [joint, weight / all]);
  }

  /** Naait een lap die de vorm van de kip volgt.  `keeps` maakt van gewrichten andere, zodat een jas bijvoorbeeld niet met een poot meegaat. */
  sew({ columns: most, rows: high, at, shape, closed = false, flip = false }: Cloth, keeps: (joint: number) => number = (joint) => joint): THREE.BufferGeometry {
    // Op een telefoon zie je grovere vlakken niet, en is ze sneller aangekleed.
    const [columns, rows] = quality().tier === 'laag' ? [Math.ceil(most * 0.6), Math.ceil(high * 0.6)] : [most, high];
    const [positions, uv, index, joints, weights, opened] = [[] as number[], [] as number[], [] as number[], [] as number[], [] as number[], [] as number[]];
    const last = new THREE.Vector3();
    /** Van het lijf af, op elke plek. */
    const ways: THREE.Vector3[] = [];
    for (let row = 0; row <= rows; row++) {
      let far = 0;
      for (let column = 0; column <= columns; column++) {
        const [a, b] = [column / columns, row / rows];
        const stitch = at(a, b);
        const point = this.point(stitch);
        ways.push(point.clone().sub(this.point({ ...stitch, off: (stitch.off ?? 0) - 0.02 })));
        shape?.(point, a, b);
        if (column > 0) far += point.distanceTo(last);
        last.copy(point);
        positions.push(point.x, point.y, point.z);
        opened.push(...this.opens(stitch));
        uv.push(far * FINE, stitch.along * FINE);
        for (const [joint, weight] of this.bonds(stitch)) {
          joints.push(keeps(joint));
          weights.push(weight);
        }
        if (row === rows || column === columns) continue;
        const i = row * (columns + 1) + column;
        const [p, q, r, s] = [i, i + 1, i + columns + 2, i + columns + 1];
        index.push(...(flip ? [p, r, q, p, s, r] : [p, q, r, p, r, s]));
      }
    }
    const cloth = new THREE.BufferGeometry();
    cloth.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    cloth.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    cloth.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
    cloth.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
    cloth.setIndex(index);
    cloth.computeVertexNormals();
    // Dezelfde lap met open vleugels: daar valt het licht anders op, en daar steken ook andere veren uit.
    const wide = new THREE.BufferGeometry();
    wide.setAttribute('position', new THREE.Float32BufferAttribute(positions.map((value, i) => value + opened[i]!), 3));
    wide.setIndex(index);
    wide.computeVertexNormals();
    const { normal } = cloth.attributes;
    const isOut = ways.reduce((sum, way, i) => sum + way.dot(last.fromBufferAttribute(normal!, i)), 0) > 0;
    for (const share of [1, 0.5, 1]) this.lift(wide, positions, opened, columns + 1, share, isOut ? 1 : -1);
    const turned = wide.attributes.normal!.array.map((value, i) => value - normal!.array[i]!);
    cloth.morphAttributes = { position: [new THREE.Float32BufferAttribute(opened, 3)], normal: [new THREE.Float32BufferAttribute(turned, 3)] };
    cloth.morphTargetsRelative = true;
    if (closed) {
      const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];
      for (let row = 0; row <= rows; row++) {
        const [from, to] = [row * (columns + 1), row * (columns + 1) + columns];
        a.fromBufferAttribute(normal!, from).add(b.fromBufferAttribute(normal!, to)).normalize();
        normal!.setXYZ(from, a.x, a.y, a.z);
        normal!.setXYZ(to, a.x, a.y, a.z);
      }
    }
    return cloth;
  }

  /** Tilt de stof op waar een halfopen of open vleugel er nog doorheen steekt, en laat dat vloeiend uitlopen. */
  private lift(wide: THREE.BufferGeometry, positions: readonly number[], opened: number[], across: number, share: number, side: number): void {
    const { position, normal } = wide.attributes as Record<string, THREE.BufferAttribute>;
    for (let i = 0; i < position!.count; i++) position!.setXYZ(i, ...([0, 1, 2].map((k) => positions[i * 3 + k]! + opened[i * 3 + k]! * share) as unknown as V3));
    wide.computeVertexNormals();
    const [at, out, near] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const feathers = this.opening(share);
    let up = Array.from({ length: position!.count }, (_, i) => {
      if (Math.hypot(opened[i * 3]!, opened[i * 3 + 1]!, opened[i * 3 + 2]!) < 0.004) return 0;
      at.fromBufferAttribute(position!, i);
      out.fromBufferAttribute(normal!, i).multiplyScalar(side);
      let most = 0;
      // Van ver naar dichtbij: het eerste vakje met een veer erin is meteen het hoogste.
      for (let far = 0.066; far >= 0 && most < far - BIN; far -= BIN) for (const [dx, dy, dz] of AROUND) {
        const bin = feathers.get(keyOf(at.x + out.x * far + dx * BIN, at.y + out.y * far + dy * BIN, at.z + out.z * far + dz * BIN));
        if (bin) for (const feather of bin) {
          const high = near.copy(feather).sub(at).dot(out);
          if (high > most && high < 0.07 && near.lengthSq() - high * high < 0.015 ** 2) most = high;
        }
      }
      return most > 0 ? most + 0.008 : 0;
    });
    const rows = up.length / across;
    for (let turn = 0; turn < 4; turn++) up = up.map((own, i) => {
      const [row, column] = [Math.floor(i / across), i % across];
      const of = (r: number, c: number) => up[clamp(r, 0, rows - 1) * across + clamp(c, 0, across - 1)]!;
      const around = [of(row - 1, column), of(row + 1, column), of(row, column - 1), of(row, column + 1)];
      return Math.max(turn < 2 ? Math.max(...around) * 0.85 : 0, own * 0.6 + around.reduce((sum, other) => sum + other, 0) * 0.1);
    });
    up.forEach((high, i) => { for (let k = 0; k < 3; k++) opened[i * 3 + k]! += (normal!.getComponent(i, k) * side * high) / share; });
    // Losse bobbels gladstrijken: stof is strakker dan veren.
    for (let turn = 0; turn < 3; turn++) opened.splice(0, opened.length, ...opened.map((own, at) => {
      const [i, k] = [Math.floor(at / 3), at % 3];
      const [row, column] = [Math.floor(i / across), i % across];
      if (row === 0 || column === 0 || column === across - 1) return own;
      const of = (r: number, c: number) => opened[(Math.min(r, rows - 1) * across + c) * 3 + k]!;
      return own * 0.4 + (of(row - 1, column) + of(row + 1, column) + of(row, column - 1) + of(row, column + 1)) * 0.15;
    }));
    for (let i = 0; i < position!.count; i++) position!.setXYZ(i, ...([0, 1, 2].map((k) => positions[i * 3 + k]! + opened[i * 3 + k]!) as unknown as V3));
    wide.computeVertexNormals();
  }

  /** De veren van de vleugels als die zo ver open staan, in vakjes zodat je snel vindt wat er ergens zit. */
  private opening(share: number): Map<number, THREE.Vector3[]> {
    const known = this.openings.get(share);
    if (known) return known;
    const { position } = this.bird.geometry.attributes;
    const opened = this.bird.geometry.morphAttributes.position![0]!;
    const bins = new Map<number, THREE.Vector3[]>();
    for (let i = 0; i < position!.count; i++) {
      const [dx, dy, dz] = [opened.getX(i), opened.getY(i), opened.getZ(i)];
      if (dx * dx + dy * dy + dz * dz < 1e-6) continue;
      const at = new THREE.Vector3(position!.getX(i) + dx * share, position!.getY(i) + dy * share, position!.getZ(i) + dz * share);
      const key = keyOf(at.x, at.y, at.z);
      const bin = bins.get(key);
      if (bin) bin.push(at);
      else bins.set(key, [at]);
    }
    this.openings.set(share, bins);
    return bins;
  }

  /** Maakt een los ding, zoals een knoop of een gesp, vast aan de stof op deze plek. Teken het om de kip heen, net als bij `wear`. */
  pin(geometry: THREE.BufferGeometry, stitch: Stitch, keeps: (joint: number) => number = (joint) => joint): THREE.BufferGeometry {
    const solid = geometry.index ? geometry : geometry.setIndex([...Array(geometry.attributes.position!.count).keys()]);
    const { count } = solid.attributes.position!;
    const bonds = this.bonds(stitch);
    const every = <T,>(list: T[]) => Array.from({ length: count }, () => list).flat();
    solid.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(every(bonds.map(([joint]) => keeps(joint))), 4));
    solid.setAttribute('skinWeight', new THREE.Float32BufferAttribute(every(bonds.map(([, weight]) => weight)), 4));
    solid.morphAttributes = { position: [new THREE.Float32BufferAttribute(every([...this.opens(stitch)]), 3)], normal: [new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3)] };
    solid.morphTargetsRelative = true;
    return solid;
  }

  /** Trekt het aan: de stof zit aan hetzelfde skelet als de veren. */
  dress(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.SkinnedMesh {
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.bind(this.bird.skeleton, new THREE.Matrix4());
    // Dezelfde lijst, dus de stof gaat vanzelf met de vleugels mee open.
    mesh.morphTargetInfluences = this.bird.morphTargetInfluences;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.renderOrder = ABOVE_SHADOW;
    mesh.boundingSphere = this.bird.boundingSphere!.clone();
    this.bird.parent!.add(mesh);
    return mesh;
  }
}

/** Een veertje: iets dat naslingert als datgene waar het aan vastzit beweegt. */
export class Spring {
  now = 0;
  speed = 0;

  constructor(private readonly quick: number, private readonly damping: number) {}

  update(goal: number, dt: number): number {
    const steps = Math.max(1, Math.ceil(dt / 0.008));
    for (let i = 0; i < steps; i++) {
      this.speed += ((goal - this.now) * this.quick ** 2 - 2 * this.damping * this.quick * this.speed) * (dt / steps);
      this.now += this.speed * (dt / steps);
    }
    return this.now;
  }

  put(value: number): void {
    [this.now, this.speed] = [value, 0];
  }
}

/** Een buis langs een lijn, met een dikte die onderweg verandert. Voor een snor, een steel of een omgenaaide zoom. */
export function tube(points: readonly V3[], thick: (t: number) => number | readonly [number, number], segments = 24, sides = 8): THREE.BufferGeometry {
  const line = new THREE.CatmullRomCurve3(points.map((at) => new THREE.Vector3(...at)));
  const { normals, binormals } = line.computeFrenetFrames(segments);
  const [positions, uv, index] = [[] as number[], [] as number[], [] as number[]];
  const length = line.getLength();
  for (let i = 0; i <= segments; i++) {
    const at = line.getPointAt(i / segments);
    const size = thick(i / segments);
    const [wide, deep] = typeof size === 'number' ? [size, size] : size;
    for (let k = 0; k <= sides; k++) {
      const angle = (k / sides) * TURN;
      const place = at.clone().addScaledVector(normals[i]!, Math.cos(angle) * wide).addScaledVector(binormals[i]!, Math.sin(angle) * deep);
      positions.push(place.x, place.y, place.z);
      uv.push((k / sides) * TURN * wide, (i / segments) * length);
      if (i === segments || k === sides) continue;
      const a = i * (sides + 1) + k;
      index.push(a, a + sides + 1, a + 1, a + 1, a + sides + 1, a + sides + 2);
    }
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  shape.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  shape.setIndex(index);
  shape.computeVertexNormals();
  return shape;
}

