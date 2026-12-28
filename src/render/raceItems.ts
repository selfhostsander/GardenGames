import * as THREE from 'three';
import type { RaceMap } from '../maps/types';
import { TRAIL } from '../sim/race';
import type { ThingKind } from '../sim/raceItems';
import { ABOVE_SHADOW } from './groundShadow';
import { markLoose } from './loose';
import { drum, slab } from './metric';
import { PALETTE } from './palette';
import { merge } from './shapes';
import { plain, surface } from './surface';

/** Alles wat er bij een race op de baan staat of op een auto zit. Je rijdt er doorheen of overheen, dus het is allemaal los. */

type Place = readonly [x: number, y: number, z: number];

function add(parent: THREE.Object3D, shape: THREE.BufferGeometry, material: THREE.Material, [x, y, z]: Place = [0, 0, 0]): THREE.Mesh {
  const mesh = markLoose(new THREE.Mesh(shape, material), 'race');
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.renderOrder = ABOVE_SHADOW;
  parent.add(mesh);
  return mesh;
}

const ball = (r: number, wide = 1, high = 1, deep = 1) => new THREE.SphereGeometry(r, 18, 12).scale(wide, high, deep);

let shared: ReturnType<typeof makeShared> | null = null;
/** Vormen en materialen die elk ding van dezelfde soort deelt. */
function makeShared() {
  const roof = [-1, 1].map((side) => slab(0.25, 0.022, 0.36, 'long', 0.006).rotateZ(-side * 0.62).translate(side * 0.095, 0.5, 0.01));
  return {
    wood: surface('hout', { tint: '#b99a72', grime: 0.35 }),
    dark: plain('#1d1712', 0.9),
    mustard: plain(PALETTE.mustard, 0.62),
    boxBody: merge(slab(0.3, 0.34, 0.26, 'up', 0.01).translate(0, 0.28, 0), slab(0.05, 0.14, 0.05, 'up', 0.006).translate(0, 0.07, 0)),
    boxRoof: merge(...roof),
    boxDoor: slab(0.26, 0.29, 0.016, 'up', 0.005).translate(0.13, 0, 0),
    hole: new THREE.CircleGeometry(0.052, 20),
    shell: plain('#2f6f3d', 0.35, 0.3),
    brass: plain('#d9a441', 0.3, 0.7),
    accuBody: drum(0.085, 0.085, 0.2, 20),
    accuBand: drum(0.088, 0.088, 0.06, 20),
    accuTop: drum(0.034, 0.034, 0.035, 14),
    slime: new THREE.MeshStandardMaterial({ color: '#dff3c8', roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.55, depthWrite: false }),
    snail: plain('#8a6a45', 0.4),
    snailShell: plain('#b5793f', 0.45),
    skin: plain('#d9a07a', 0.6),
    red: plain('#b8372b', 0.6),
    blue: plain('#355f8d', 0.65),
    white: plain('#efe9dc', 0.8),
    boot: plain('#3a2c21', 0.6),
    earth: plain('#5b4331', 1),
    fur: plain('#3b3431', 0.9),
    pink: plain('#d99a94', 0.55),
    clay: plain('#b5603e', 0.85),
    sheet: plain('#eef0ee', 0.9, 0, { side: THREE.DoubleSide }),
    stripe: plain(PALETTE.steel, 0.9, 0, { side: THREE.DoubleSide }),
  };
}
const parts = () => (shared ??= makeShared());

/** Een nestkastje met een item erin. Het deurtje kijkt naar wie eraan komt rijden. */
export class NestBox {
  readonly root = new THREE.Group();
  private readonly door: THREE.Mesh;
  /** 0 is dicht en 1 is helemaal weg. */
  private gone = 0;

  constructor() {
    const p = parts();
    add(this.root, p.boxBody, p.wood);
    add(this.root, p.boxRoof, p.mustard);
    this.door = add(this.root, p.boxDoor, p.wood, [-0.13, 0.27, 0.139]);
    add(this.door, p.hole, p.dark, [0.13, 0.035, 0.0095]);
    add(this.root, slab(0.25, 0.28, 0.004, 'flat', 0.001), p.dark, [0, 0.27, 0.131]);
  }

  update(isTaken: boolean, dt: number): void {
    this.gone = Math.min(1, Math.max(0, this.gone + (isTaken ? dt / 0.45 : -dt / 0.25)));
    this.door.rotation.y = -Math.min(1, this.gone * 2.5) * 2;
    const size = 1 - Math.max(0, (this.gone - 0.4) / 0.6);
    this.root.visible = size > 0.01;
    this.root.scale.setScalar(Math.max(0.01, size));
  }
}

/** Een losse accu die net boven de baan zweeft en rustig ronddraait. */
export class LooseAccu {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();

  constructor() {
    const p = parts();
    add(this.body, p.accuBody, p.shell);
    add(this.body, p.accuBand, p.brass, [0, 0.05, 0]);
    add(this.body, p.accuTop, p.brass, [0, 0.115, 0]);
    this.body.rotation.z = 0.35;
    this.root.add(this.body);
  }

  update(isTaken: boolean, time: number): void {
    this.root.visible = !isTaken;
    this.body.position.y = 0.24 + Math.sin(time * 2.4) * 0.025;
    this.body.rotation.y = time * 1.7;
  }
}

/** Zo lang zie je iets nog nadat iemand erop reed. */
const FAREWELL = 1.2;

/** Een slakkenspoor, een kabouter of een mol. */
export class ThingView {
  readonly root = new THREE.Group();
  private readonly inner = new THREE.Group();
  private left: number | null = null;
  private time = 0;
  private slime: THREE.BufferGeometry | null = null;

  constructor(readonly kind: ThingKind, private readonly map: RaceMap, x: number, z: number, yaw: number) {
    this.root.add(this.inner);
    if (kind === 'slak') this.snail(x, z, yaw);
    else if (kind === 'kabouter') this.gnome();
    else this.mole();
    this.place(x, z, yaw);
  }

  place(x: number, z: number, yaw: number): void {
    this.root.position.set(x, this.map.terrain(x, z), z);
    this.root.rotation.y = yaw;
  }

  /** Het is geraakt of voorbij. Een kabouter valt om en een mol zwaait nog even. */
  leave(): void {
    this.left ??= this.kind === 'slak' ? 0 : FAREWELL;
  }

  get isLeaving(): boolean {
    return this.left !== null;
  }

  /** Geeft terug of het er nog staat. */
  update(dt: number): boolean {
    this.time += dt;
    const { inner, time } = this;
    if (this.left !== null) this.left -= dt;
    const since = this.left === null ? 0 : FAREWELL - this.left;
    if (this.kind === 'kabouter') {
      // Boos wiebelen, tot hij omvalt.
      inner.rotation.z = Math.sin(time * 9) * 0.04;
      inner.rotation.x = -Math.min(1, since / 0.25) * 1.45;
    } else if (this.kind === 'mol') {
      const out = Math.min(1, since / 0.15);
      const mole = inner.children.at(-1)!;
      mole.position.y = -0.1 + out * 0.2;
      mole.rotation.z = out * Math.sin(time * 14) * 0.25;
      inner.scale.y = 1 + Math.sin(time * 30) * 0.06 * (1 - out);
    }
    if (this.left !== null) this.root.scale.setScalar(Math.min(1, Math.max(0.01, this.left / 0.3)));
    return this.left === null || this.left > 0;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.slime?.dispose();
  }

  private snail(x: number, z: number, yaw: number): void {
    const p = parts();
    // Het spoor ligt op de grond, dus het volgt elk bultje.
    const shape = (this.slime = new THREE.PlaneGeometry(TRAIL.halfW * 2, TRAIL.halfL * 2, 6, 16).rotateX(-Math.PI / 2));
    const { position } = shape.attributes as { position: THREE.BufferAttribute };
    const floor = this.map.terrain(x, z);
    for (let i = 0; i < position.count; i++) {
      const long = position.getZ(i);
      // Een slingerend spoor met ronde einden.
      const across = position.getX(i) * Math.sqrt(Math.max(0.04, 1 - (long / TRAIL.halfL) ** 6)) + Math.sin(long * 4) * 0.05;
      const [atX, atZ] = [x + Math.cos(yaw) * across + Math.sin(yaw) * long, z - Math.sin(yaw) * across + Math.cos(yaw) * long];
      position.setXYZ(i, across, this.map.terrain(atX, atZ) - floor + 0.014, long);
    }
    shape.computeVertexNormals();
    const trail = add(this.inner, shape, p.slime);
    trail.castShadow = false;
    add(this.inner, ball(0.06, 0.8, 0.55, 2.1), p.snail, [0.05, 0.035, -TRAIL.halfL + 0.15]);
    add(this.inner, ball(0.075, 0.75, 1, 1), p.snailShell, [0.05, 0.1, -TRAIL.halfL + 0.18]);
    for (const side of [-1, 1]) add(this.inner, new THREE.CylinderGeometry(0.006, 0.008, 0.07, 6), p.snail, [0.05 + side * 0.022, 0.085, -TRAIL.halfL + 0.04]);
  }

  private gnome(): void {
    const p = parts();
    const { inner } = this;
    for (const side of [-1, 1]) add(inner, ball(0.045, 0.9, 0.7, 1.4), p.boot, [side * 0.045, 0.03, 0.015]);
    add(inner, drum(0.065, 0.1, 0.17, 18), p.blue, [0, 0.135, 0]);
    add(inner, drum(0.098, 0.1, 0.025, 18), p.boot, [0, 0.11, 0]);
    // De armen over elkaar.
    for (const side of [-1, 1]) add(inner, new THREE.CapsuleGeometry(0.024, 0.1, 4, 10).rotateZ(Math.PI / 2 + side * 0.3), p.blue, [side * 0.02, 0.165 + side * 0.008, 0.085]);
    add(inner, ball(0.066), p.skin, [0, 0.265, 0]);
    add(inner, ball(0.06, 1, 1.15, 0.6), p.white, [0, 0.225, 0.045]);
    add(inner, ball(0.017), p.skin, [0, 0.268, 0.07]);
    // Boze wenkbrauwen.
    for (const side of [-1, 1]) {
      add(inner, ball(0.0085), p.dark, [side * 0.026, 0.283, 0.06]);
      add(inner, slab(0.036, 0.011, 0.012, 'flat', 0.003).rotateZ(side * 0.45), p.white, [side * 0.028, 0.299, 0.062]);
    }
    add(inner, new THREE.ConeGeometry(0.075, 0.2, 18), p.red, [0, 0.4, -0.004]);
  }

  private mole(): void {
    const p = parts();
    const { inner } = this;
    add(inner, ball(0.27, 1, 0.5, 1.15), p.earth, [0, 0, 0]);
    for (let i = 0; i < 9; i++) add(inner, ball(0.035 + (i % 3) * 0.012, 1, 0.8, 1), p.earth, [Math.sin(i * 2.4) * 0.24, 0.045 + (i % 2) * 0.03, 0.05 + Math.cos(i * 1.9) * 0.24]);
    const mole = new THREE.Group();
    add(mole, ball(0.1, 0.9, 1.25, 0.9), p.fur, [0, 0.05, 0]);
    // De neus wijst de rijrichting in, en steekt altijd een stukje uit de bult.
    add(mole, new THREE.ConeGeometry(0.035, 0.09, 12).rotateX(-Math.PI / 2), p.pink, [0, 0.11, -0.11]);
    for (const side of [-1, 1]) add(mole, ball(0.045, 1, 0.45, 1.2), p.pink, [side * 0.1, 0.1, -0.05]);
    inner.add(mole);
  }
}

/** Een omgekeerde bloempot over het dier, met ogen die door een spleet kijken. */
export function potOver(): THREE.Group {
  const p = parts();
  const root = new THREE.Group();
  add(root, drum(0.15, 0.2, 0.34, 26), p.clay, [0, 0.47, 0.06]);
  add(root, drum(0.222, 0.222, 0.07, 26), p.clay, [0, 0.33, 0.06]);
  add(root, slab(0.2, 0.055, 0.02, 'flat', 0.008), p.dark, [0, 0.49, -0.118]);
  for (const side of [-1, 1]) {
    add(root, ball(0.021, 1, 1, 0.5), p.white, [side * 0.042, 0.49, -0.129]);
    add(root, ball(0.01, 1, 1, 0.6), p.dark, [side * 0.042, 0.488, -0.139]);
  }
  root.visible = false;
  return root;
}

/** Een laken van de waslijn, bol in de wind tussen twee bezemstelen. */
export function sheetSail(): { root: THREE.Group; wave(time: number): void } {
  const p = parts();
  const root = new THREE.Group();
  const [wide, high] = [0.68, 0.42];
  for (const side of [-1, 1]) add(root, drum(0.011, 0.013, high + 0.32, 8), p.wood, [side * wide * 0.5, 0.42, -0.3]);
  const cloths = [-2, -1, 0, 1, 2].map((i) => {
    const shape = new THREE.PlaneGeometry(wide / 5, high, 3, 6).translate((i * wide) / 5, 0, 0);
    return { shape, start: (shape.attributes.position as THREE.BufferAttribute).clone(), mesh: add(root, shape, i % 2 ? p.stripe : p.sheet, [0, 0.55, -0.3]) };
  });
  root.visible = false;
  return {
    root,
    wave: (time) => {
      for (const { shape, start } of cloths) {
        const { position } = shape.attributes as { position: THREE.BufferAttribute };
        for (let i = 0; i < position.count; i++) {
          const [x, y] = [start.getX(i), start.getY(i)];
          const full = (1 - (x / (wide / 2)) ** 2) * (1 - (y / (high / 2)) ** 2 * 0.7);
          position.setZ(i, -full * 0.17 - Math.sin(time * 17 + x * 9 + y * 5) * 0.014 * (0.4 + full));
        }
        position.needsUpdate = true;
        shape.computeVertexNormals();
      }
    },
  };
}
