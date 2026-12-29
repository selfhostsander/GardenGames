import * as THREE from 'three';
import type { V3 } from '../animals/flesh';

/** Hoe een plek op een kledingstuk eruitziet. `loose` is hoeveel hij wappert, van 0 tot 1. */
export interface Dye {
  color: THREE.Color;
  rough?: number;
  metal?: number;
  loose?: number;
}

/** Waar een stuk aan vastzit als een dier het draagt: aan zijn kop, aan zijn lijf, of overal aan wat er het dichtst bij is. */
export type Hold = 'head' | 'body' | 'near';

const HOLDS: readonly Hold[] = ['head', 'body', 'near'];
export const holdAt = (geometry: THREE.BufferGeometry, i: number): Hold => HOLDS[(geometry.userData.holds as Uint8Array)[i]!]!;

const clean = (point: THREE.Vector3): boolean => Number.isFinite(point.x + point.y + point.z);

/** Naait lappen en losse stukjes aan elkaar tot één vorm, met per punt een kleur en een glans. Alles is dan één tekenopdracht. */
export class Sewing {
  /** Waar het volgende stuk komt. */
  readonly place = new THREE.Matrix4();
  hold: Hold = 'near';
  private readonly data = { position: [] as number[], normal: [] as number[], color: [] as number[], uv: [] as number[], gloss: [] as number[], loose: [] as number[] };
  private readonly index: number[] = [];
  private readonly holds: number[] = [];

  /** Een lap van `columns` bij `rows` vakjes. Met `closed` zitten de eerste en de laatste kolom aan elkaar. */
  sheet(columns: number, rows: number, at: (u: number, v: number) => V3, dye: (u: number, v: number) => Dye, closed = false): this {
    const wide = columns + 1;
    const shape = new THREE.BufferGeometry();
    const positions = new Float32Array(wide * (rows + 1) * 3);
    const uv = new Float32Array(wide * (rows + 1) * 2);
    const point = new THREE.Vector3();
    const before = new THREE.Vector3();
    for (let row = 0; row <= rows; row++) for (let column = 0; column <= columns; column++) {
      const i = row * wide + column;
      point.set(...at(column / columns, row / rows));
      if (!clean(point)) throw new Error('Een lap stof heeft een plek die niet bestaat.');
      point.toArray(positions, i * 3);
      // De uv ligt in meters, zodat een steek overal even groot is.
      const across = column ? before.fromArray(positions, (i - 1) * 3).distanceTo(point) + uv[(i - 1) * 2]! : 0;
      const down = row ? before.fromArray(positions, (i - wide) * 3).distanceTo(point) + uv[(i - wide) * 2 + 1]! : 0;
      uv.set([across, down], i * 2);
    }
    const index: number[] = [];
    for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
      const a = row * wide + column;
      index.push(a, a + wide, a + 1, a + 1, a + wide, a + wide + 1);
    }
    shape.setAttribute('position', new THREE.BufferAttribute(positions, 3)).setAttribute('uv', new THREE.BufferAttribute(uv, 2)).setIndex(index);
    shape.computeVertexNormals();
    const normal = shape.attributes.normal!;
    if (closed) for (let row = 0; row <= rows; row++) {
      const [a, b] = [row * wide, row * wide + columns];
      point.fromBufferAttribute(normal, a).add(before.fromBufferAttribute(normal, b)).normalize();
      for (const i of [a, b]) normal.setXYZ(i, point.x, point.y, point.z);
    }
    return this.add(shape, (i) => dye((i % wide) / columns, Math.floor(i / wide) / rows));
  }

  /** Een buis langs deze punten. `thick` geeft de halve breedte en de halve diepte. De breedte begint naar rechts. */
  sweep(points: readonly V3[], thick: (t: number) => readonly [number, number], dye: (around: number, t: number) => Dye, rows: number, sides: number): this {
    const line = new THREE.CatmullRomCurve3(points.map((at) => new THREE.Vector3(...at)));
    const frames: { at: THREE.Vector3; side: THREE.Vector3; up: THREE.Vector3 }[] = [];
    const side = new THREE.Vector3(1, 0, 0);
    for (let i = 0; i <= rows; i++) {
      const way = line.getTangentAt(i / rows);
      side.addScaledVector(way, -side.dot(way)).normalize();
      frames.push({ at: line.getPointAt(i / rows), side: side.clone(), up: side.clone().cross(way) });
    }
    return this.sheet(sides, rows, (u, v) => {
      const { at, side: right, up } = frames[Math.round(v * rows)]!;
      const [wide, deep] = thick(v);
      const angle = u * Math.PI * 2;
      const [a, b] = [Math.cos(angle) * wide, Math.sin(angle) * deep];
      return [at.x + right.x * a + up.x * b, at.y + right.y * a + up.y * b, at.z + right.z * a + up.z * b];
    }, dye, true);
  }

  /** Een los stukje, zoals een knoop. */
  solid(shape: THREE.BufferGeometry, dye: Dye, at: V3 = [0, 0, 0]): this {
    return this.add(shape.clone().translate(...at), () => dye);
  }

  private add(shape: THREE.BufferGeometry, dye: (i: number) => Dye): this {
    const { data, index, holds } = this;
    const start = data.position.length / 3;
    shape.applyMatrix4(this.place);
    const { position, normal, uv } = shape.attributes;
    for (let i = 0; i < position!.count; i++) {
      const { color, rough = 0.8, metal = 0, loose = 0 } = dye(i);
      data.position.push(position!.getX(i), position!.getY(i), position!.getZ(i));
      data.normal.push(normal!.getX(i), normal!.getY(i), normal!.getZ(i));
      data.uv.push(uv?.getX(i) ?? 0, uv?.getY(i) ?? 0);
      data.color.push(color.r, color.g, color.b);
      data.gloss.push(rough, metal, 0.05, 0);
      data.loose.push(loose);
      holds.push(HOLDS.indexOf(this.hold));
    }
    for (let i = 0; i < (shape.index?.count ?? position!.count); i++) index.push(start + (shape.index?.getX(i) ?? i));
    return this;
  }

  build(): THREE.BufferGeometry {
    const shape = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['uv', 2], ['gloss', 4], ['loose', 1]] as const) shape.setAttribute(name, new THREE.Float32BufferAttribute(this.data[name], size));
    shape.setIndex(this.index);
    shape.computeBoundingSphere();
    shape.userData.holds = new Uint8Array(this.holds);
    return shape;
  }
}
