import * as THREE from 'three';
import { CAGE, layout } from '../../maps/layout';
import { GRAVITY } from '../../sim/pigeon';
import { clamp, lerp, type V3 } from '../animals/flesh';
import { lathe } from '../joinery';
import { slab } from '../metric';
import { PALETTE } from '../palette';
import { quality } from '../quality';
import { merge } from '../shapes';
import { finish, plain, together } from '../surface';
import { pooled } from './pool';
import type { HenRig } from './rig';
import type { HenWorld } from './world';
import type { Spot } from '../../sim/walker';

interface Flake {
  at: THREE.Vector3;
  way: THREE.Vector3;
  turn: THREE.Euler;
  spin: THREE.Vector3;
  /** Seconden tot hij weg is. Nul is een vrije plek. */
  left: number;
  lies: boolean;
  size: number;
  odd: number;
}

export interface FlakeLook {
  count: number;
  colors: readonly string[];
  /** Breed en lang, in meters. */
  size: readonly [number, number];
  /** Zo snel dwarrelt het omlaag, in meters per seconde, en hoe ver het heen en weer gaat. */
  falls: number;
  sways: number;
  /** Zo lang blijft het, vallen en liggen samen. */
  lasts: number;
}

/**
 * Losse snippers die opvliegen, omlaag dwarrelen, op het gras blijven liggen en dan verdwijnen: confetti, of gras achter een
 * wiel. Een vast aantal in één tekenopdracht. Is er niets te zien, dan kost het niets.
 */
export class Flakes {
  readonly mesh: THREE.InstancedMesh;
  private readonly all: Flake[];
  private readonly spot = new THREE.Object3D();
  private next = 0;

  constructor(private readonly look: FlakeLook, private readonly random: () => number) {
    const material = finish(new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide }), { patches: 0 });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(...look.size).rotateX(-Math.PI / 2), material, look.count);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.name = 'snippers';
    const color = new THREE.Color();
    this.all = Array.from({ length: look.count }, (_, i) => {
      this.mesh.setColorAt(i, color.set(look.colors[i % look.colors.length]!));
      return { at: new THREE.Vector3(), way: new THREE.Vector3(), turn: new THREE.Euler(), spin: new THREE.Vector3(), left: 0, lies: false, size: 1, odd: random() };
    });
  }

  /** Gooit er een aantal op vanaf `at`, die kant op, met zoveel spreiding. */
  toss(count: number, at: THREE.Vector3, [x, y, z]: readonly [number, number, number], spread: number): void {
    const { random, look } = this;
    for (let i = 0; i < count; i++) {
      const flake = this.all[(this.next = (this.next + 1) % this.all.length)]!;
      flake.at.copy(at);
      flake.way.set(x + (random() - 0.5) * 2 * spread, y + (random() - 0.4) * spread, z + (random() - 0.5) * 2 * spread);
      flake.turn.set(random() * 6, random() * 6, random() * 6);
      flake.spin.set((random() - 0.5) * 16, (random() - 0.5) * 7, (random() - 0.5) * 16);
      Object.assign(flake, { left: look.lasts * (0.75 + random() * 0.5), lies: false, size: 0.75 + random() * 0.5, odd: random() });
    }
    this.mesh.visible = count > 0 || this.mesh.visible;
  }

  clear(): void {
    for (const flake of this.all) flake.left = 0;
    this.mesh.visible = false;
  }

  update(w: HenWorld): void {
    const { mesh, spot } = this;
    if (!mesh.visible) return;
    const { dt } = w;
    let alive = false;
    this.all.forEach((flake, i) => {
      if (flake.left > 0) {
        flake.left -= dt;
        alive = true;
        if (!flake.lies) this.fly(flake, w);
      }
      spot.position.copy(flake.at);
      spot.rotation.copy(flake.turn);
      spot.scale.setScalar(flake.left > 0 ? flake.size * Math.min(1, flake.left * 2.5) : 0);
      spot.updateMatrix();
      mesh.setMatrixAt(i, spot.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.visible = alive;
  }

  private fly(flake: Flake, w: HenWorld): void {
    const { look } = this;
    const { dt } = w;
    const { at, way, turn, spin, odd } = flake;
    // Papier remt snel af in de lucht: wat overblijft is dwarrelen.
    const drag = 1 - Math.exp((-dt * GRAVITY) / look.falls / 1.6);
    way.y -= (way.y + look.falls * (0.75 + odd * 0.5)) * drag;
    way.x -= way.x * drag * 0.55;
    way.z -= way.z * drag * 0.55;
    const sway = look.sways * (way.y < 0 ? 1 : 0.2);
    at.x += (way.x + Math.sin(w.time * (3 + odd * 2.5) + odd * 40) * sway) * dt;
    at.y += way.y * dt;
    at.z += (way.z + Math.cos(w.time * (2.6 + odd * 2) + odd * 70) * sway) * dt;
    turn.x += spin.x * dt;
    turn.y += spin.y * dt;
    turn.z += spin.z * dt;
    const ground = w.map.terrain(at.x, at.z) + 0.018 + odd * 0.02;
    if (at.y > ground) return;
    // Hij blijft op de sprieten liggen, een beetje scheef.
    at.y = ground;
    flake.lies = true;
    turn.set((odd - 0.5) * 0.7, turn.y, (((odd * 7) % 1) - 0.5) * 0.7);
  }
}

const GOLD = '#ffd75e';
const CREAM = '#efe6d2';

const cast = <T extends THREE.Object3D>(object: T): T => {
  object.traverse((part) => { if (part instanceof THREE.Mesh) part.castShadow = true; });
  return object;
};

/** De ring om haar kruin waar de kroon op rust. De kam steekt er middenin omhoog. */
const RING = { y: 0.4475, z: -0.1375, wide: 0.0345, long: 0.0375, high: 0.021, point: 0.017 } as const;
const POINTS = 7;

/** Haar kroon. Hij ligt los: bij een schrik of een sprong wipt hij op, en dan blijft hij scheef staan tot ze hem rechtzet. */
export class Crown {
  private readonly loose = new THREE.Group();
  private up = 0;
  private speed = 0;
  private readonly lean = { side: 0, front: 0 };
  private readonly goal = { side: 0, front: 0 };

  constructor(rig: HenRig) {
    const around = POINTS * (quality().detail > 0.5 ? 8 : 4);
    const at = (u: number, up: number, off = 0): THREE.Vector3 => {
      const turn = u * Math.PI * 2;
      // Van boven wijder dan van onder.
      const out = off + up * 0.24;
      return new THREE.Vector3(-Math.sin(turn) * (RING.wide + out), up, -Math.cos(turn) * (RING.long + out));
    };
    /** Zo hoog is de rand hier: een punt recht vooraan, en daarna om en om. */
    const rim = (u: number) => RING.high + RING.point * (Math.abs((((u * POINTS) % 1) + 1) % 1 - 0.5) * 2) ** 1.25 - 0.006;
    const wall = (off: number, flip: boolean) => {
      const shape = new THREE.PlaneGeometry(1, 1, around, 3);
      const spots = shape.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < spots.count; i++) {
        const u = flip ? 0.5 - spots.getX(i) : spots.getX(i) + 0.5;
        spots.setXYZ(i, ...at(u, (spots.getY(i) + 0.5) * rim(u), off).toArray());
      }
      shape.computeVertexNormals();
      return shape.toNonIndexed();
    };
    const hoop = (up: number, thick: number) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 20 }, (_, i) => at(i / 20, up, 0.0008)), true), 40, thick, 6, true).toNonIndexed();
    const ball = (u: number, up: number, size: number, off = 0) => new THREE.SphereGeometry(size, 10, 8).translate(...at(u, up, off).toArray()).toNonIndexed();
    this.loose.add(pooled([
      [merge(...[wall(0.001, false), wall(-0.0006, true), hoop(0.0018, 0.0021), hoop(0.0118, 0.0011), ...Array.from({ length: POINTS }, (_, i) => ball(i / POINTS, rim(i / POINTS) + 0.0018, 0.0031))]), plain(GOLD, 0.24, 0.75, { side: THREE.DoubleSide })],
      [ball(0, 0.0125, 0.0056, 0.0022).scale(1, 1.05, 1), plain('#c3202b', 0.12)],
      [merge(...[1, 2, 3, 4, 5, 6].map((i) => ball(i / POINTS, 0.0068, 0.0023, 0.002))), plain('#f7f1e6', 0.2)],
    ], false));
    const base = new THREE.Group();
    base.position.set(0, RING.y, RING.z);
    base.rotation.x = -0.05;
    base.add(this.loose);
    rig.wear('head', cast(base));
  }

  get isCrooked(): boolean {
    return Math.abs(this.goal.side) + Math.abs(this.goal.front) > 0.1;
  }

  /** De kroon wipt op. `aside` is hoe scheef hij neerkomt. */
  knock(speed: number, aside: number, front = 0): void {
    this.speed = Math.max(this.speed, speed);
    Object.assign(this.goal, { side: aside, front });
  }

  /** Duwt hem weer recht. */
  straighten(): void {
    Object.assign(this.goal, { side: 0, front: 0 });
  }

  settle(): void {
    this.up = this.speed = 0;
    this.straighten();
    Object.assign(this.lean, this.goal);
  }

  update(dt: number): void {
    const { loose, lean, goal } = this;
    if (this.up > 0 || this.speed > 0) {
      this.speed -= GRAVITY * dt;
      this.up += this.speed * dt;
      if (this.up <= 0) [this.up, this.speed] = [0, this.speed < -0.35 ? -this.speed * 0.3 : 0];
    }
    const follow = 1 - Math.exp(-dt * 13);
    lean.side += (goal.side - lean.side) * follow;
    lean.front += (goal.front - lean.front) * follow;
    // Scheef rust hij op de lage kant, en zakt hij niet in haar kop.
    loose.position.set(lean.side * 0.012, this.up + (Math.abs(lean.side) + Math.abs(lean.front)) * 0.012, -lean.front * 0.012);
    loose.rotation.set(-lean.front, lean.side * 0.5, -lean.side);
  }
}

/** Een beker met twee oren. De oorsprong is de steel: daar heeft ze hem vast. Hij blijft rechtop, wat haar vleugel ook doet. */
export class Cup {
  readonly root = new THREE.Group();
  /** Hoe scheef ze hem houdt, voor het poetsen en het proosten: voorover en naar rechts. */
  readonly tilt = { front: 0, side: 0 };
  private readonly star: THREE.Mesh;
  private shine = 0;
  private readonly parent = new THREE.Quaternion();
  private readonly wanted = new THREE.Quaternion();
  private readonly angles = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(rig: HenRig, side: 'L' | 'R') {
    const sides = quality().detail > 0.5 ? 28 : 14;
    const cup = lathe([[0, -0.034], [0.0235, -0.034], [0.024, -0.029], [0.017, -0.026], [0.0062, -0.018], [0.0046, -0.008], [0.008, -0.003], [0.0062, 0.002], [0.016, 0.009], [0.0255, 0.021], [0.0285, 0.036], [0.0282, 0.052], [0.0305, 0.056], [0.029, 0.0575], [0.0262, 0.054], [0.026, 0.036], [0.021, 0.02], [0, 0.012]], sides);
    const ears = [-1, 1].map((way) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(
      ([[0.0275, 0.049], [0.039, 0.053], [0.0455, 0.043], [0.041, 0.03], [0.031, 0.0225], [0.0225, 0.02]] as const).map(([x, y]) => new THREE.Vector3(x * way, y, 0)),
    ), 16, 0.0026, 6));
    // Op het gras spiegelt goud groen. Een warme gloed houdt hem goud.
    const metal = finish(new THREE.MeshStandardMaterial({ color: '#fff0b8', roughness: 0.2, metalness: 0.8, side: THREE.DoubleSide, emissive: '#a06c10', emissiveIntensity: 0.3 }));
    this.root.add(new THREE.Mesh(merge(...[cup, ...ears].map((part) => part.toNonIndexed())), metal));
    this.root.add(new THREE.Mesh(new THREE.CylinderGeometry(0.0215, 0.0245, 0.011, sides).translate(0, -0.038, 0), plain('#4b2c22', 0.45)));
    cast(this.root);
    // Een schittering met vier punten, voor als hij net gepoetst is.
    const points = Array.from({ length: 8 }, (_, i) => new THREE.Vector2(Math.sin((i * Math.PI) / 4), Math.cos((i * Math.PI) / 4)).multiplyScalar(i % 2 ? 0.0045 : 0.03));
    this.star = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(points)), new THREE.MeshBasicMaterial({ color: '#fffbe6', side: THREE.DoubleSide, depthWrite: false, transparent: true }));
    this.star.visible = false;
    this.root.add(this.star);
    this.root.name = 'beker';
    rig.hold(side, this.root);
    this.root.rotation.order = 'YXZ';
  }

  /** Laat hem even schitteren. */
  gleam(): void {
    this.shine = 1;
  }

  settle(): void {
    this.shine = 0;
    this.star.visible = false;
  }

  /** `yaw` is waar ze zelf heen kijkt. Roep dit aan nadat de kip op haar plek staat. */
  update(w: HenWorld, yaw: number, [x, y, z]: V3): void {
    const { root, tilt, star, parent, wanted, angles } = this;
    root.position.set(x, y, z);
    root.parent!.getWorldQuaternion(parent).invert();
    root.quaternion.copy(parent.multiply(wanted.setFromEuler(angles.set(-tilt.front, yaw, -tilt.side))));
    if (this.shine <= 0) return;
    this.shine = Math.max(0, this.shine - w.dt / 0.7);
    star.visible = this.shine > 0;
    const big = Math.sin(clamp(this.shine) * Math.PI);
    star.scale.setScalar(Math.max(0.001, big));
    // Naar de camera toe gedraaid, op de rand van de beker.
    root.updateWorldMatrix(true, false);
    star.position.set(0, 0.05, 0);
    star.lookAt(w.camera.x, w.camera.y, w.camera.z);
    star.rotateZ(this.shine * 1.4);
    star.translateZ(0.036);
  }
}

/** Zo loopt de kraag om haar hals, voor een kip die stilstaat. Nul is midden op haar rug, een half is onder haar kin. */
const collar = (u: number, off = 0): V3 => {
  const turn = u * Math.PI * 2;
  const [out, back] = [Math.sin(turn), Math.cos(turn)];
  return [out * (0.067 + off), 0.326 + back * 0.03 + off * 0.3, -0.108 + back * (0.06 + off)];
};
/** Zo lang is de mantel, en zo breed aan de kraag en aan de zoom, vanaf het midden. */
const CAPE = { long: 0.43, top: 0.066, hem: 0.168 } as const;
/** Zo lang duurt één stapje van de stof, en zoveel vaart houdt hij daarbij over. */
const STEP = 1 / 60;
const AIR = 0.95;
/** Haar lijf met de dichte vleugels, als ei: het midden en de halve maten. */
const TORSO = { at: [0, 0.226, 0.012], half: [0.136, 0.139, 0.205] } as const;
/** Haar staart, van de aanzet tot de punt, en hoe dik hij onder de mantel is. */
const TAIL = { from: [0, 0.312, 0.125], to: [0, 0.408, 0.2], thick: [0.036, 0.05] } as const;

/**
 * Een echte lap stof: een net van punten met draden ertussen, dat valt, wappert, over haar rug ligt en over het gras sleept.
 * De bovenrand zit vast aan de kraag. Alles wordt in de tuin zelf uitgerekend, dus hij waait vanzelf achter haar aan.
 */
export class Cape {
  readonly mesh: THREE.Mesh;
  private readonly columns: number;
  private readonly rows: number;
  private readonly at: Float32Array;
  private readonly before: Float32Array;
  private readonly pins: V3[];
  /** De stof zelf, om te weten hoe het licht erop valt. Wat je ziet heeft er op de naad met de rand punten bij: `twins`. */
  private readonly cloth = new THREE.BufferGeometry();
  private readonly twins: Uint16Array;
  /** Per draad: de plek van zijn twee punten in `at`, en daarna zijn lengte en hoe strak hij is. */
  private readonly ends: Uint16Array;
  private readonly pull: Float32Array;
  private readonly body = new THREE.Object3D();
  private readonly tail = new THREE.Object3D();
  private readonly inverse = new THREE.Matrix4();
  private readonly point = new THREE.Vector3();
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  /** Hoe ver elk punt in het knippatroon uit het midden ligt. */
  private readonly across: Float32Array;
  private ready = false;
  private spare = 0;

  constructor(private readonly rig: HenRig) {
    const rich = quality().detail > 0.5;
    const [columns, rows] = [this.columns, this.rows] = rich ? [11, 14] : [7, 9];
    const count = columns * rows;
    this.before = new Float32Array(count * 3);
    this.pins = Array.from({ length: columns }, (_, i) => collar((i / (columns - 1) - 0.5) * 0.3, 0.003));
    // Het knippatroon: een waaier, smal bij de kraag.
    const flat = Array.from({ length: count }, (_, i) => {
      const down = Math.floor(i / columns) / (rows - 1);
      const across = ((i % columns) / (columns - 1)) * 2 - 1;
      // Een ronde zoom: in het midden langer dan opzij.
      return new THREE.Vector2(across * lerp(CAPE.top, CAPE.hem, down ** 1.1), down * CAPE.long * (1 - 0.16 * across ** 2 * down));
    });
    this.across = new Float32Array(flat.map(({ x }) => x));
    const [ends, pull]: [number[], number[]] = [[], []];
    const tie = (a: number, b: number, stiff: number) => {
      ends.push(a * 3, b * 3);
      pull.push(flat[a]!.distanceTo(flat[b]!), stiff);
    };
    for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
      const i = row * columns + column;
      if (column + 1 < columns) tie(i, i + 1, 1);
      if (row + 1 < rows) tie(i, i + columns, 1);
      if (column + 1 < columns && row + 1 < rows) [[i, i + columns + 1], [i + 1, i + columns]].forEach(([a, b]) => tie(a!, b!, 0.5));
      // Stof vouwt niet dubbel in één punt.
      if (column + 2 < columns) tie(i, i + 2, 0.22);
      if (row + 2 < rows) tie(i, i + columns * 2, 0.3);
    }
    [this.ends, this.pull] = [new Uint16Array(ends), new Float32Array(pull)];
    const [inside, border]: [number[], number[]] = [[], []];
    for (let row = 0; row + 1 < rows; row++) for (let column = 0; column + 1 < columns; column++) {
      const i = row * columns + column;
      const isEdge = column === 0 || column + 2 === columns || row + 2 === rows;
      (isEdge ? border : inside).push(i, i + columns, i + 1, i + 1, i + columns, i + columns + 1);
    }
    // De lichte rand is dezelfde lap in een andere kleur. Op de naad heeft elke kleur zijn eigen punt: `twins` weet van welk punt van
    // de stof. Zo is de grens scherp, en is het toch één tekenopdracht.
    const own = new Set(inside);
    const edge = [...new Set(border)].filter((i) => own.has(i));
    this.twins = new Uint16Array(edge);
    const whole = count + edge.length;
    const [spots, normals] = [new Float32Array(whole * 3), new Float32Array(whole * 3)];
    this.at = spots.subarray(0, count * 3);
    this.cloth.setAttribute('position', new THREE.BufferAttribute(this.at, 3)).setAttribute('normal', new THREE.BufferAttribute(normals.subarray(0, count * 3), 3)).setIndex([...inside, ...border]);
    const shape = new THREE.BufferGeometry();
    shape.setAttribute('position', new THREE.BufferAttribute(spots, 3).setUsage(THREE.DynamicDrawUsage));
    shape.setAttribute('normal', new THREE.BufferAttribute(normals, 3).setUsage(THREE.DynamicDrawUsage));
    shape.setIndex([...inside, ...border.map((i) => (own.has(i) ? count + edge.indexOf(i) : i))]);
    const cloth = (color: string, roughness: number) => plain(color, roughness, 0, { side: THREE.DoubleSide, patches: 0.06 });
    const light = new THREE.BufferGeometry().setAttribute('position', shape.attributes.position!);
    together(cloth(CREAM, 0.95), light);
    this.mesh = new THREE.Mesh(shape, together(cloth(PALETTE.burgundy, 0.82), shape));
    for (const name of ['color', 'gloss']) {
      const [all, some] = [shape.attributes[name] as THREE.BufferAttribute, light.attributes[name] as THREE.BufferAttribute];
      for (let i = 0; i < whole; i++) if (!own.has(i)) all.array.set(some.array.subarray(i * all.itemSize, (i + 1) * all.itemSize), i * all.itemSize);
    }
    this.mesh.name = 'mantel';
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    // Hij beweegt elk beeld, dus een vaste maat om te kijken of hij in beeld is klopt nooit.
    this.mesh.frustumCulled = false;
    rig.wear('body', this.body);
    rig.wear('tail', this.tail);
    rig.wear('body', fur());
  }

  /** Legt hem opnieuw over haar rug, voor als ze er ineens staat. */
  settle(): void {
    this.ready = false;
  }

  update(w: HenWorld, cage: { x: number; z: number; turn: number } | null): void {
    const { rig, body, at, pins, point } = this;
    // Buiten beeld hoeft er niets te wapperen. Zij is klein, dus drie punten zijn genoeg om dat te weten.
    const [back, side] = [Math.cos(rig.yaw) * 0.45, Math.sin(rig.yaw) * 0.45];
    if (this.ready && !w.sees(rig.x, rig.floor + 0.3, rig.z) && !w.sees(rig.x + side, rig.floor + 0.2, rig.z + back) && !w.sees(rig.x - side * 0.6, rig.floor + 0.3, rig.z - back * 0.6)) return;
    rig.stand.updateMatrixWorld(true);
    const middle = ((this.columns - 1) / 2) * 3;
    point.set(...pins[(this.columns - 1) / 2]!).applyMatrix4(body.matrixWorld);
    const jumped = Math.hypot(at[middle]! - point.x, at[middle + 1]! - point.y, at[middle + 2]! - point.z) > 0.4;
    if (!this.ready || jumped) {
      this.lay();
      for (let i = 0; i < 50; i++) this.step(w, cage);
      this.ready = true;
    } else {
      // Altijd in even grote stapjes, anders is de stof op een snel scherm slapper dan op een traag.
      this.spare = Math.min(0.05, this.spare + w.dt);
      for (; this.spare > STEP / 2; this.spare -= STEP) this.step(w, cage);
    }
    const { position, normal } = this.mesh.geometry.attributes;
    this.cloth.computeVertexNormals();
    this.twins.forEach((i, k) => {
      const to = at.length + k * 3;
      for (const { array } of [position!, normal!]) array.copyWithin(to, i * 3, i * 3 + 3);
    });
    position!.needsUpdate = normal!.needsUpdate = true;
  }

  /** Recht naar achteren vanaf de kraag, een stukje boven haar rug. */
  private lay(): void {
    const { columns, rows, at, before, body, point, pins } = this;
    for (let i = 0; i < columns * rows; i++) {
      const down = Math.floor(i / columns) / (rows - 1);
      const [x, y, z] = pins[i % columns]!;
      point.set(x * lerp(1, 2, down), y + 0.05 * Math.sin(down * Math.PI), z + down * CAPE.long * 0.95).applyMatrix4(body.matrixWorld);
      point.toArray(at, i * 3);
      point.toArray(before, i * 3);
    }
  }

  // Dit loopt tientallen keren per seconde over de hele lap. Daarom staan hier gewone lussen over rijen getallen.
  private step(w: HenWorld, cage: { x: number; z: number; turn: number } | null): void {
    const { columns, rows, at, before, body, point, pins, ends, pull } = this;
    const count = columns * rows;
    const top = columns * 3;
    const fall = GRAVITY * STEP * STEP;
    for (let k = top; k < count * 3; k += 3) {
      // Lucht remt een lap flink af. Daardoor bolt hij op als ze springt, en blijft hij achter als ze loopt.
      const wave = w.calm ? 0 : (Math.sin(w.time * 3.1 + k * 0.23) * 0.22 + Math.sin(w.time * 1.3 + (k % top) * 0.17) * 0.18) * STEP * STEP;
      const x = at[k]!;
      const y = at[k + 1]!;
      const z = at[k + 2]!;
      at[k] = x + (x - before[k]!) * AIR + wave;
      at[k + 1] = y + (y - before[k + 1]!) * AIR - fall;
      at[k + 2] = z + (z - before[k + 2]!) * AIR + wave;
      before[k] = x;
      before[k + 1] = y;
      before[k + 2] = z;
    }
    for (let i = 0; i < columns; i++) point.set(...pins[i]!).applyMatrix4(body.matrixWorld).toArray(at, i * 3);
    for (let round = 0; round < 4; round++) {
      for (let t = 0; t < ends.length; t += 2) {
        const i = ends[t]!;
        const j = ends[t + 1]!;
        const dx = at[j]! - at[i]!;
        const dy = at[j + 1]! - at[i + 1]!;
        const dz = at[j + 2]! - at[i + 2]!;
        const far = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const share = ((far - pull[t]!) / far) * pull[t + 1]!;
        // De bovenrand zit vast aan de kraag, dus daar geeft alleen de andere kant mee.
        const a = i < top ? 0 : j < top ? share : share / 2;
        const b = j < top ? 0 : i < top ? share : share / 2;
        at[i]! += dx * a;
        at[i + 1]! += dy * a;
        at[i + 2]! += dz * a;
        at[j]! -= dx * b;
        at[j + 1]! -= dy * b;
        at[j + 2]! -= dz * b;
      }
      // Elke ronde eindigt met botsen, zodat er niets door haar veren steekt.
      this.collide(cage);
    }
  }

  /** Houdt de stof op haar rug, buiten haar lijf en staart, boven de grond en binnen de tralies. */
  private collide(cage: { x: number; z: number; turn: number } | null): void {
    const { at, before, body, tail, inverse, point, from, to, columns, rows, across, rig } = this;
    const floor = rig.floor + 0.012;
    inverse.copy(body.matrixWorld).invert();
    from.set(...TAIL.from).applyMatrix4(tail.matrixWorld);
    to.set(...TAIL.to).applyMatrix4(tail.matrixWorld).sub(from);
    const long = to.lengthSq();
    const cos = cage ? Math.cos(cage.turn) : 1;
    const sin = cage ? Math.sin(cage.turn) : 0;
    const { at: [cx, cy, cz], half: [hx, hy, hz] } = TORSO;
    for (let i = columns; i < columns * rows; i++) {
      const k = i * 3;
      point.set(at[k]!, at[k + 1]!, at[k + 2]!).applyMatrix4(inverse);
      // Hij mag wapperen, maar hij blijft een mantel: hij glijdt niet van haar rug af en komt nooit voor haar borst.
      const down = Math.floor(i / columns) / (rows - 1);
      const middle = across[i]! * (0.4 + 0.6 * down);
      const play = 0.02 + down * 0.085;
      point.x = clamp(point.x, middle - play, middle + play);
      point.z = Math.max(point.z, -0.055 + down * 0.2);
      const out = Math.sqrt(((point.x - cx) / hx) ** 2 + ((point.y - cy) / hy) ** 2 + ((point.z - cz) / hz) ** 2);
      let touches = false;
      if (out < 1 && out > 0.01) {
        point.set(cx + (point.x - cx) / out, cy + (point.y - cy) / out, cz + (point.z - cz) / out);
        touches = true;
      }
      const aside = point.x;
      point.applyMatrix4(body.matrixWorld);
      // De staart is een staafje: het punt daarop dat het dichtst bij is duwt de stof weg.
      const along = clamp(((point.x - from.x) * to.x + (point.y - from.y) * to.y + (point.z - from.z) * to.z) / long);
      const dx = point.x - from.x - to.x * along;
      const dy = point.y - from.y - to.y * along;
      const dz = point.z - from.z - to.z * along;
      const gap = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const thick = lerp(TAIL.thick[0], TAIL.thick[1], along);
      if (along > 0 && along < 1 && Math.abs(aside) < thick && dy < Math.sqrt(thick ** 2 - aside ** 2)) {
        // Boven haar staart gaat het altijd omhoog, anders glipt de stof eronder. Met kleine beetjes, want anders klappert de zoom.
        point.y = Math.min(point.y + 0.004, from.y + to.y * along + Math.sqrt(thick ** 2 - aside ** 2));
        // Dat optillen geeft hem geen vaart, anders springt de zoom steeds op.
        before[k + 1] = point.y;
        touches = true;
      } else if (gap < thick && gap > 1e-5) {
        const push = thick / gap - 1;
        point.set(point.x + dx * push, point.y + dy * push, point.z + dz * push);
        touches = true;
      }
      if (point.y < floor) {
        point.y = floor;
        touches = true;
      }
      if (cage) {
        const wide = point.x - cage.x;
        const deep = point.z - cage.z;
        const right = clamp(wide * cos - deep * sin, -CAGE.width / 2 + 0.035, CAGE.width / 2 - 0.035);
        const front = clamp(wide * sin + deep * cos, -CAGE.depth / 2 + 0.035, CAGE.depth / 2 - 0.035);
        point.x = cage.x + cos * right + sin * front;
        point.z = cage.z - sin * right + cos * front;
      }
      at[k] = point.x;
      at[k + 1] = point.y;
      at[k + 2] = point.z;
      if (!touches) continue;
      // Waar hij ergens op ligt, glijdt hij stroef.
      before[k]! += (point.x - before[k]!) * 0.35;
      before[k + 1]! += (point.y - before[k + 1]!) * 0.35;
      before[k + 2]! += (point.z - before[k + 2]!) * 0.35;
    }
  }
}

/** De lichte bontkraag met zwarte staartjes, en een gouden gesp onder haar kin. */
function fur(): THREE.Mesh {
  const rich = quality().detail > 0.5;
  const line = new THREE.CatmullRomCurve3(Array.from({ length: 24 }, (_, i) => new THREE.Vector3(...collar(i / 24, 0.002))), true);
  const tube = new THREE.TubeGeometry(line, rich ? 72 : 32, 0.0155, rich ? 10 : 6, true);
  const spots = tube.attributes.position as THREE.BufferAttribute;
  const normals = tube.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < spots.count; i++) {
    // Bont is nooit glad.
    const puff = (Math.sin(i * 12.9898) * 43758.5453) % 1 * 0.0016;
    spots.setXYZ(i, spots.getX(i) + normals.getX(i) * puff, spots.getY(i) + normals.getY(i) * puff, spots.getZ(i) + normals.getZ(i) * puff);
  }
  const flecks = Array.from({ length: 11 }, (_, i) => {
    const at = line.getPointAt((i + 0.5) / 11);
    const out = new THREE.Vector3(at.x, 0.006, at.z + 0.108).normalize();
    return new THREE.SphereGeometry(0.0034, 6, 5).scale(0.8, 1.7, 0.8).translate(at.x + out.x * 0.0145, at.y + 0.003, at.z + out.z * 0.0145);
  });
  return pooled([
    [tube, plain(CREAM, 1, 0, { patches: 0 })],
    [merge(...flecks), plain('#2a2422', 0.95)],
    [new THREE.SphereGeometry(0.0095, 14, 10).scale(1, 1, 0.55).translate(...([0, 0.296, -0.1865] as const)), plain(GOLD, 0.24, 0.75)],
  ], false);
}

/** Het kistje waar ze op staat: breed, diep en hoog. */
export const CRATE = { width: 0.46, depth: 0.4, height: 0.17 } as const;

/** Een houten kistje naast Start, met een gouden ster op de voorkant. Alleen beeld: spelers lopen erdoorheen, net als door de kip. */
export class Crate {
  readonly mesh: THREE.Mesh;
  /** Van 0 (weg) tot 1. */
  private up = 0;

  constructor() {
    const { width: w, depth: d, height: h } = CRATE;
    const rail = (h - 0.024) / 3;
    const slats = [0, 1, 2].flatMap((i) => [-1, 1].map((side) => slab(w, rail - 0.008, 0.014, 'long', 0.002).translate(0, rail * (i + 0.5), side * (d / 2 - 0.007))));
    const ends = [0, 1, 2].flatMap((i) => [-1, 1].map((side) => slab(0.014, rail - 0.008, d - 0.03, 'long', 0.002).translate(side * (w / 2 - 0.007), rail * (i + 0.5), 0)));
    const lid = Array.from({ length: 4 }, (_, i) => slab(w + 0.024, 0.024, (d + 0.02) / 4 - 0.004, 'long', 0.003).translate(0, h - 0.012, (i - 1.5) * ((d + 0.02) / 4)));
    const points = Array.from({ length: 10 }, (_, i) => new THREE.Vector2(Math.sin((i * Math.PI) / 5), Math.cos((i * Math.PI) / 5)).multiplyScalar(i % 2 ? 0.027 : 0.062));
    const star = new THREE.ExtrudeGeometry(new THREE.Shape(points), { depth: 0.006, bevelEnabled: false }).translate(0, 0.072, d / 2);
    this.mesh = pooled([[merge(...slats, ...ends), plain(PALETTE.burgundy, 0.7)], [merge(...lid), plain('#b98f57', 0.8)], [star, plain(GOLD, 0.35, 0.5)]]);
    this.mesh.name = 'kistje';
    const { x, z, yaw } = layout.henSpot;
    this.mesh.position.set(x, 0, z);
    this.mesh.rotation.y = yaw + Math.PI;
    this.settle(false);
  }

  /** Hoogte van het kistje op deze plek: nul ernaast. */
  topAt({ x, z }: Spot): number {
    const { x: cx, z: cz, yaw } = layout.henSpot;
    const [right, front] = [(x - cx) * Math.cos(yaw) - (z - cz) * Math.sin(yaw), (x - cx) * Math.sin(yaw) + (z - cz) * Math.cos(yaw)];
    return Math.abs(right) < CRATE.width / 2 && Math.abs(front) < CRATE.depth / 2 ? CRATE.height * this.up : 0;
  }

  settle(stands: boolean): void {
    this.up = Number(stands);
    this.show();
  }

  update(w: HenWorld, wants: boolean): void {
    if (w.dt > 0) this.mesh.position.y = w.map.terrain(this.mesh.position.x, this.mesh.position.z);
    this.up = clamp(this.up + (wants ? w.dt : -w.dt) / 0.25);
    this.show();
  }

  private show(): void {
    this.mesh.visible = this.up > 0.01;
    // Hij schiet een klein beetje door.
    this.mesh.scale.y = Math.max(0.01, this.up + Math.sin(this.up * Math.PI) * 0.18);
  }
}
