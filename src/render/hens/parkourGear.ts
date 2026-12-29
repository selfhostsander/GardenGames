import * as THREE from 'three';
import { clamp, type V3 } from '../animals/flesh';
import { PALETTE } from '../palette';
import { quality } from '../quality';
import { plain } from '../surface';
import { pooled } from './pool';
import type { Anchor, HenRig } from './rig';

/** De band om haar kop: midden, halve breedte en halve lengte. De kam steekt er bovenuit. */
const BAND = { y: 0.4475, z: -0.1365, wide: 0.0318, long: 0.0345, tall: 0.0185 } as const;
/** Hier zit de knoop, en hier hangen de twee slippen aan. */
const KNOT: V3 = [0, 0.4445, -0.1035];

/** Een donkerblauwe sportband met een knoop achterop. De slippen hangen altijd omlaag, ook als zij zelf op haar kop staat. */
export class Headband {
  readonly root = new THREE.Group();
  /** De twee stukken van elke slip. Je ziet ze niet zelf: ze zeggen waar de punten van de stof heen moeten. */
  private readonly tails: { top: THREE.Object3D; low: THREE.Object3D; side: number }[] = [];
  private readonly mesh: THREE.Mesh;
  /** De slippen zoals ze geknipt zijn. In het geheel staan hun punten vooraan. */
  private readonly strips: { shape: THREE.BufferGeometry; part: THREE.Object3D }[] = [];
  private readonly drift = new THREE.Vector3();
  private readonly last = new THREE.Vector3();
  private readonly here = new THREE.Vector3();
  private readonly hang = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();

  constructor(rig: HenRig) {
    const cloth = plain(PALETTE.navy, 0.92, 0, { side: THREE.DoubleSide, patches: 0.08 });
    const around = quality().detail > 0.5 ? 36 : 18;
    // Een band van badstof: bol van buiten.
    const ring = (tall: number, out: number) => {
      const shape = new THREE.CylinderGeometry(1, 1, 1, around, 4, true);
      const at = shape.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < at.count; i++) {
        const [x, h, z] = [at.getX(i), at.getY(i), at.getZ(i)];
        // Naar boven toe wordt haar kop smaller.
        const bulge = out - h * h * 0.009 - (h + 0.5) * 0.004;
        // Van voren zit hij iets hoger, zodat haar ogen vrij blijven.
        at.setXYZ(i, x * (BAND.wide + bulge), BAND.y + h * tall - z * 0.0025, BAND.z + z * (BAND.long + bulge));
      }
      shape.computeVertexNormals();
      return shape;
    };
    for (const side of [-1, 1]) {
      const strip = (long: number, wide: number, tip: number) => {
        const shape = new THREE.PlaneGeometry(1, 1, 1, 3);
        const at = shape.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < at.count; i++) {
          const down = 0.5 - at.getY(i);
          at.setXYZ(i, at.getX(i) * THREE.MathUtils.lerp(wide, tip, down), -down * long, Math.sin(down * Math.PI) * 0.0016);
        }
        shape.computeVertexNormals();
        return shape;
      };
      const [top, low] = [new THREE.Object3D(), new THREE.Object3D()];
      top.position.set(KNOT[0] + side * 0.004, KNOT[1], KNOT[2] + 0.004);
      top.add(low);
      low.position.y = -0.0315;
      this.root.add(top);
      this.strips.push({ shape: strip(0.032, 0.0085, 0.011), part: top }, { shape: strip(0.034, 0.011, 0.0135), part: low });
      this.tails.push({ top, low, side });
    }
    const knot = new THREE.SphereGeometry(0.0082, 10, 8).scale(1.05, 0.85, 0.75).translate(...KNOT);
    this.mesh = pooled([...this.strips.map(({ shape }) => shape), ring(BAND.tall, 0.003), knot].map((shape) => [shape, cloth] as const), false);
    // De slippen zwaaien, dus een bol om de band alleen is te klein.
    this.mesh.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(...KNOT), 0.14);
    this.root.add(this.mesh);
    this.drape();
    rig.wear('head', this.root);
  }

  /** Laat de slippen naslingeren. Roep dit aan nadat de kip op haar plek staat. */
  update(dt: number, time: number): void {
    if (dt <= 0) return;
    const { drift, last, here, hang, turn, root } = this;
    root.getWorldPosition(here);
    if (last.lengthSq() > 0) {
      // De wind van haar eigen snelheid blaast ze naar achteren.
      hang.copy(here).sub(last).divideScalar(-dt).clampLength(0, 4);
      drift.lerp(hang, 1 - Math.exp(-dt * 9));
    }
    last.copy(here);
    root.getWorldQuaternion(turn).invert();
    for (const { top, low, side } of this.tails) {
      hang.set(Math.sin(time * 5.1 + side) * 0.06, -1, Math.cos(time * 4.3 + side * 2) * 0.05).addScaledVector(drift, 0.75).applyQuaternion(turn);
      // In haar nek liggen de veren, dus daar buigen ze naar buiten.
      hang.z += 0.62 * clamp(-hang.y);
      hang.x += side * 0.22;
      const upright = hang.normalize();
      this.aim(top, upright, dt, 14);
      // Het onderste stuk komt er iets later achteraan.
      hang.set(side * 0.1 + drift.x * 0.05, -1, -0.12);
      this.aim(low, hang.normalize(), dt, 8);
    }
    this.drape();
  }

  /** Zet de punten van de slippen waar hun stuk hangt. */
  private drape(): void {
    const { position, normal } = this.mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
    const { spot, place } = this;
    let to = 0;
    for (const { shape, part } of this.strips) {
      part.updateMatrix();
      if (part.parent === this.root) place.copy(part.matrix);
      else place.multiplyMatrices(part.parent!.matrix, part.matrix);
      const [from, sides] = [shape.attributes.position!, shape.attributes.normal!];
      for (let i = 0; i < from.count; i++, to++) {
        position!.setXYZ(to, ...spot.fromBufferAttribute(from as THREE.BufferAttribute, i).applyMatrix4(place).toArray());
        normal!.setXYZ(to, ...spot.fromBufferAttribute(sides as THREE.BufferAttribute, i).transformDirection(place).toArray());
      }
    }
    // Alleen dit begin hoeft opnieuw naar de videokaart.
    for (const all of [position!, normal!]) {
      all.clearUpdateRanges();
      all.addUpdateRange(0, to * 3);
      all.needsUpdate = true;
    }
  }
  private readonly spot = new THREE.Vector3();
  private readonly place = new THREE.Matrix4();

  private readonly goal = new THREE.Quaternion();
  private aim(part: THREE.Object3D, way: THREE.Vector3, dt: number, quick: number): void {
    this.goal.setFromUnitVectors(DOWN, way);
    part.quaternion.slerp(this.goal, 1 - Math.exp(-dt * quick));
  }
}
const DOWN = new THREE.Vector3(0, -1, 0);

/** Plekken op haar lijf waar ze op kan staan, rollen of steunen. */
const TOUCH: readonly { anchor: Anchor; at: V3; wing?: boolean }[] = [
  { anchor: 'head', at: [0, 0.468, -0.146] }, { anchor: 'head', at: [0, 0.448, -0.114] }, { anchor: 'nape', at: [0, 0.385, -0.095] },
  { anchor: 'body', at: [0, 0.345, -0.04] }, { anchor: 'body', at: [0, 0.342, 0.05] }, { anchor: 'body', at: [0, 0.3, 0.15] }, { anchor: 'body', at: [0, 0.22, 0.165] },
  { anchor: 'body', at: [0, 0.21, -0.15] }, { anchor: 'body', at: [0, 0.128, -0.03] }, { anchor: 'body', at: [0, 0.13, 0.06] },
  { anchor: 'footL', at: [-0.05, 0, 0.012] }, { anchor: 'footL', at: [-0.05, 0, -0.04] }, { anchor: 'footR', at: [0.05, 0, 0.012] }, { anchor: 'footR', at: [0.05, 0, -0.04] },
  { anchor: 'wingL', at: [-0.235, 0.3, -0.05], wing: true }, { anchor: 'wingR', at: [0.235, 0.3, -0.05], wing: true },
];

/**
 * Houdt haar op de grond terwijl ze omrolt. Het laagste punt van haar lijf raakt de grond en blijft op zijn plek tot een ander
 * punt het overneemt. Zo rolt ze zonder te glijden, en zakt ze nergens doorheen, hoe ze ook ligt.
 */
export class Touch {
  private point = -1;
  private readonly pin = new THREE.Vector3();
  private readonly shift = new THREE.Vector3();
  private readonly spots = TOUCH.map(() => new THREE.Vector3());
  /** Per lichaamsdeel een onzichtbaar punt dat meebeweegt. Daarmee is elke plek uit te rekenen zonder iets nieuws te maken. */
  private readonly probes = new Map<Anchor, THREE.Object3D>();

  constructor(private readonly rig: HenRig) {
    for (const { anchor } of TOUCH) if (!this.probes.has(anchor)) this.probes.set(anchor, rig.wear(anchor, new THREE.Object3D()));
  }

  release(): void {
    this.point = -1;
  }

  /** Schuift het punt waar ze op staat een stukje op. */
  slide(x: number, z: number): void {
    this.pin.x += x;
    this.pin.z += z;
  }

  /** Hoeveel ze moet verschuiven. `wings` is of ze ook op haar vleugels steunt. */
  hold(floor: number, wings: boolean): THREE.Vector3 {
    this.rig.stand.updateMatrixWorld(true);
    const { spots, shift } = this;
    let low = -1;
    TOUCH.forEach(({ anchor, at, wing }, i) => {
      if (wing && !wings) return;
      spots[i]!.set(...at).applyMatrix4(this.probes.get(anchor)!.matrixWorld);
      if (low < 0 || spots[i]!.y < spots[low]!.y - (i === this.point ? 0.0015 : 0)) low = i;
    });
    shift.set(0, floor - spots[low]!.y, 0);
    if (this.point >= 0) {
      const before = spots[this.point]!;
      shift.x = this.pin.x - before.x;
      shift.z = this.pin.z - before.z;
    }
    this.point = low;
    this.pin.copy(spots[low]!).add(shift);
    return shift;
  }
}
