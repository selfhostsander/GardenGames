import * as THREE from 'three';
import type { AnimalKind } from '../../sim/animals';
import { smooth, type V3 } from '../animals/flesh';
import type { Steps } from '../animals/steps';
import { holdAt } from './sewing';

/** Waar een gewricht bij hoort. Poten, oren en staarten blijven buiten de kleren. */
export type Role = 'body' | 'neck' | 'head' | 'wing' | 'thigh' | 'rest';

const BIRD: readonly Role[] = ['body', 'neck', 'neck', 'head', 'rest', 'wing', 'wing'];
const RABBIT: readonly Role[] = ['body', 'head', 'rest', 'rest', 'thigh', 'thigh'];
const ROLES: Record<AnimalKind, readonly Role[]> = {
  pigeon: BIRD, 'chicken-brown': BIRD, 'chicken-white': BIRD, 'chicken-black': BIRD, rooster: BIRD,
  'rabbit-brown': RABBIT, 'rabbit-white': RABBIT, 'rabbit-dutch': RABBIT, 'rabbit-lop': RABBIT,
  hedgehog: ['body', 'head'], frog: ['body', 'head', 'head'],
};

/** Meer punten maken de maat niet beter. */
const MOST = 3500;
/** Voor het vastzetten is minder genoeg, want de stof buigt mee met een heel gebied. Zo hapert het niet als je iets pakt. */
const MOST_PULLING = 500;
/** Zoveel plekken op de huid trekken samen aan één punt van de stof. */
const NEAR = 12;
/** Hiermee kan stof meebuigen. Een vleugel of een poot sleept de jas niet mee. */
const PULLS: readonly Role[] = ['body', 'neck', 'head'];

interface Point { x: number; y: number; z: number; role: Role; joints: readonly (readonly [joint: number, share: number])[] }

/** De maat van een dier in rust: waar zijn huid en veren zitten, en met welk gewricht elke plek meebeweegt. */
export class Figure {
  private readonly points: Point[] = [];
  /** Hierboven zit de stof stil. */
  private shoulder: number | null = null;

  constructor(private readonly kind: AnimalKind, root: THREE.Object3D) {
    const roles = ROLES[kind];
    const roleOf = (joint: number): Role => roles[joint] ?? 'rest';
    const skins: THREE.SkinnedMesh[] = [];
    // Losse haren zijn duizenden keer dezelfde vorm. De huid eronder zegt genoeg.
    root.traverse((part) => { if (part instanceof THREE.SkinnedMesh && !(part.geometry as THREE.InstancedBufferGeometry).isInstancedBufferGeometry) skins.push(part); });
    const all = skins.flatMap(({ geometry }) => [...new Set(geometry.index?.array ?? Array.from({ length: geometry.attributes.position!.count }, (_, i) => i))].map((i) => ({ geometry, i })));
    const step = Math.max(1, all.length / MOST);
    for (let n = 0; n < all.length; n += step) {
      const { geometry, i } = all[Math.floor(n)]!;
      const { position, skinIndex, skinWeight } = geometry.attributes as Record<string, THREE.BufferAttribute>;
      const pulls = [0, 1, 2, 3].map((k) => [skinIndex!.getComponent(i, k), skinWeight!.getComponent(i, k)] as const).filter(([, share]) => share > 0);
      const [most] = pulls.reduce((best, one) => (one[1] > best[1] ? one : best));
      const kept = pulls.filter(([joint]) => PULLS.includes(roleOf(joint)));
      const sum = kept.reduce((total, [, share]) => total + share, 0);
      this.points.push({
        x: position!.getX(i), y: position!.getY(i), z: position!.getZ(i), role: roleOf(most),
        joints: sum > 0 ? kept.map(([joint, share]) => [joint, share / sum]) : [],
      });
    }
  }

  /**
   * Hoe ver het dier in elke richting uit het midden steekt, voor stof die er strak omheen gespannen is: `sides` richtingen
   * vanaf `right` naar `up`. Alleen wat dichter dan `near` bij het vlak door `at` ligt, telt mee.
   */
  around(at: V3, right: V3, up: V3, near: number, sides: number, span: number, takes: (role: Role, point: Point) => boolean): Float32Array {
    const way: V3 = [right[1] * up[2] - right[2] * up[1], right[2] * up[0] - right[0] * up[2], right[0] * up[1] - right[1] * up[0]];
    const reach = new Float32Array(sides + 1).fill(-Infinity);
    const cos = reach.map((_, i) => Math.cos((i / sides) * span));
    const sin = reach.map((_, i) => Math.sin((i / sides) * span));
    for (const point of this.points) {
      const [x, y, z] = [point.x - at[0], point.y - at[1], point.z - at[2]];
      if (Math.abs(x * way[0] + y * way[1] + z * way[2]) > near || !takes(point.role, point)) continue;
      const [a, b] = [x * right[0] + y * right[1] + z * right[2], x * up[0] + y * up[1] + z * up[2]];
      for (let i = 0; i <= sides; i++) reach[i] = Math.max(reach[i]!, a * cos[i]! + b * sin[i]!);
    }
    return reach;
  }

  /** Hoe ver het dier in deze richting uitsteekt, gezien vanaf `at`. Iets ernaast telt ook nog mee. */
  toward(at: V3, way: V3, takes: (role: Role, point: Point) => boolean): number {
    let most = 0;
    for (const point of this.points) {
      const x = point.x - at[0];
      const y = point.y - at[1];
      const z = point.z - at[2];
      const along = x * way[0] + y * way[1] + z * way[2];
      if (along > most && along > 0.93 * Math.sqrt(x * x + y * y + z * z) && takes(point.role, point)) most = along;
    }
    return most;
  }

  /** Hoeveel de stof hier meegaat met de vleugel eronder. Boven op de rug en midden achter niet. */
  private wingShare(x: number, y: number, z: number): number {
    this.shoulder ??= Math.max(...this.points.map((point) => (point.role === 'wing' ? point.y : 0))) - 0.025;
    return this.shoulder > 0 ? smooth(0, 0.035, this.shoulder - y) * smooth(0.02, 0.055, Math.abs(x)) * smooth(-0.15, -0.08, z) : 0;
  }

  /** Hoe hoog de rug hier is, voor stof die eroverheen ligt. */
  top(x: number, z: number, around: number): number {
    let most = 0;
    for (const point of this.points) if (point.role !== 'rest' && Math.abs(point.x - x) < around && Math.abs(point.z - z) < around) most = Math.max(most, point.y);
    return most;
  }

  /**
   * Zet een genaaid stuk vast: hard aan de kop of het lijf, of soepel aan de huid die er het dichtst bij ligt. Met `flaps` waait
   * de zijkant op met de vleugels eronder, hoe lager hoe meer.
   */
  *pin(shape: THREE.BufferGeometry, flaps = false): Steps<void> {
    const head = ROLES[this.kind].indexOf('head');
    const at = shape.attributes.position!;
    const [joints, shares] = [new Uint8Array(at.count * 4), new Float32Array(at.count * 4)];
    const soft = this.points.filter(({ joints: own }) => own.length > 0);
    const step = Math.max(1, soft.length / MOST_PULLING);
    const skin = Array.from({ length: Math.floor(soft.length / step) }, (_, i) => soft[Math.floor(i * step)]!);
    const spots = Float64Array.from(skin.flatMap(({ x, y, z }) => [x, y, z]));
    const [far, who] = [new Float64Array(NEAR), new Uint16Array(NEAR)];
    for (let i = 0; i < at.count; i++) {
      if (i % 200 === 199) yield;
      const hold = holdAt(shape, i);
      if (hold !== 'near') {
        joints[i * 4] = hold === 'head' ? head : 0;
        shares[i * 4] = 1;
        continue;
      }
      const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
      const pull = new Map<number, number>();
      // Elke plek weegt mee, en wat dichtbij is veel zwaarder. Zo buigt de stof nergens met een knik.
      far.fill(Infinity);
      for (let p = 0; p < skin.length; p++) {
        const dx = spots[p * 3]! - x;
        const dy = spots[p * 3 + 1]! - y;
        const dz = spots[p * 3 + 2]! - z;
        const away = dx * dx + dy * dy + dz * dz;
        if (away >= far[NEAR - 1]!) continue;
        let to = NEAR - 1;
        for (; to > 0 && far[to - 1]! > away; to--) {
          far[to] = far[to - 1]!;
          who[to] = who[to - 1]!;
        }
        far[to] = away;
        who[to] = p;
      }
      let sum = 0;
      for (let n = 0; n < NEAR; n++) for (const [joint, share] of skin[who[n]!]!.joints) {
        const weight = share / (far[n]! + 1e-4);
        pull.set(joint, (pull.get(joint) ?? 0) + weight);
        sum += weight;
      }
      [...pull].sort((a, b) => b[1] - a[1]).slice(0, 4).forEach(([joint, weight], k) => {
        joints[i * 4 + k] = joint;
        shares[i * 4 + k] = weight / sum;
      });
      const lifted = flaps ? this.wingShare(x, y, z) : 0;
      if (lifted > 0) {
        for (let k = i * 4; k < i * 4 + 3; k++) shares[k]! *= 1 - lifted;
        [joints[i * 4 + 3], shares[i * 4 + 3]] = [ROLES[this.kind].indexOf('wing') + Number(x > 0), lifted];
      }
      const total = shares.subarray(i * 4, i * 4 + 4).reduce((a, b) => a + b, 0);
      for (let k = i * 4; k < i * 4 + 4; k++) shares[k]! /= total;
    }
    shape.setAttribute('skinIndex', new THREE.BufferAttribute(joints, 4)).setAttribute('skinWeight', new THREE.BufferAttribute(shares, 4));
  }
}
