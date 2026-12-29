import * as THREE from 'three';
import { CAGE, beforeCage, layout } from '../../maps/layout';
import { RaceCar } from '../cars/car';
import { BONE } from '../cars/kit';
import { slab } from '../metric';
import { PALETTE } from '../palette';
import { quality } from '../quality';
import { merge } from '../shapes';
import { finish, plain } from '../surface';
import { pooled } from './pool';
import { CAR, SCALE, type Drive, type Ride } from './raceDrive';

/** Een helm van een kip: midden en halve maten, om een kop die gewoon staat. */
const HELMET = { y: 0.4405, z: -0.1395, wide: 0.0455, high: 0.0505, long: 0.0505 } as const;

/** Een punt op de helm. `around` is nul bij de snavel en loopt linksom, `down` is nul bovenop. */
const onHelmet = (around: number, down: number, off = 0): THREE.Vector3 => new THREE.Vector3(
  -Math.sin(around) * Math.sin(down) * (HELMET.wide + off), HELMET.y + Math.cos(down) * (HELMET.high + off), HELMET.z - Math.cos(around) * Math.sin(down) * (HELMET.long + off),
);
/** Tot hier komt de helm: hoog boven de ogen, laag over de wangen en in de nek. */
const brim = (around: number): number => THREE.MathUtils.lerp(1.24, 2.05, THREE.MathUtils.smoothstep(1 - Math.cos(around), 0.32, 0.95));

/** Een vlak dat de helm volgt, uit een rooster van punten. */
function sheet(columns: number, rows: number, at: (u: number, v: number) => THREE.Vector3): THREE.BufferGeometry {
  const shape = new THREE.PlaneGeometry(1, 1, columns, rows);
  const position = shape.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i++) position.setXYZ(i, ...at(position.getX(i) + 0.5, 0.5 - position.getY(i)).toArray());
  shape.computeVertexNormals();
  return shape;
}

/** Een olijfgroene helm met een witte streep en leren rand, en een ouderwetse racebril eronder. */
export function helmet(): THREE.Group {
  const rich = quality().detail > 0.5;
  const group = new THREE.Group();
  const parts: [THREE.BufferGeometry, THREE.MeshStandardMaterial][] = [];
  const add = (geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial) => void parts.push([geometry, material]);
  const turn = Math.PI * 2;
  const shell = plain('#6f7029', 0.26);
  const leather = plain('#4a3020', 0.7);
  add(sheet(rich ? 40 : 20, rich ? 14 : 8, (u, v) => onHelmet(u * turn, v * brim(u * turn))), shell);
  // De streep loopt van het voorhoofd over de kruin tot in de nek.
  add(sheet(2, rich ? 26 : 14, (u, v) => {
    const down = THREE.MathUtils.lerp(-brim(0), brim(Math.PI), v);
    const at = onHelmet(down < 0 ? 0 : Math.PI, Math.abs(down), 0.0007);
    return at.setX((u - 0.5) * 0.021);
  }), plain('#f6f1e4', 0.3));
  const edge = new THREE.CatmullRomCurve3(Array.from({ length: 28 }, (_, i) => onHelmet((i / 28) * turn, brim((i / 28) * turn), 0.0006)), true);
  const sides = rich ? 7 : 4;
  const strap = new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, i) => {
    const around = THREE.MathUtils.lerp(0.95, turn - 0.95, i / 12);
    return onHelmet(around, 1.5, 0.0018);
  }));
  const lens = [-1, 1].map((side) => {
    const at = new THREE.Object3D();
    // Een kip heeft haar ogen opzij, dus de glazen staan schuin naar voren.
    at.position.set(side * 0.0255, 0.4365, -0.1605);
    at.rotation.set(0, side * -1.02 + Math.PI, 0);
    at.updateMatrix();
    return at.matrix;
  });
  const bridge = new THREE.CatmullRomCurve3([[-0.0155, 0.4395, -0.1735], [0, 0.4465, -0.1795], [0.0155, 0.4395, -0.1735]].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  add(merge(...[
    new THREE.TubeGeometry(edge, rich ? 64 : 28, 0.0026, sides, true),
    new THREE.TubeGeometry(strap, 24, 0.0032, sides).scale(1, 1, 1),
    new THREE.TubeGeometry(bridge, 8, 0.0022, sides),
  ].map((shape) => shape.toNonIndexed())), leather);
  add(merge(...lens.map((matrix) => new THREE.TorusGeometry(0.0145, 0.0032, sides + 1, rich ? 24 : 12).applyMatrix4(matrix))), plain('#c99a45', 0.25, 0.85));
  const glass = finish(new THREE.MeshStandardMaterial({ color: '#cfe6f2', roughness: 0.05, transparent: true, opacity: 0.32, depthWrite: false }), { patches: 0 });
  const panes = new THREE.Mesh(merge(...lens.map((matrix) => new THREE.SphereGeometry(0.0142, 14, 5, 0, turn, 0, Math.PI / 2).scale(1, 0.34, 1).rotateX(Math.PI / 2).applyMatrix4(matrix))), glass);
  panes.renderOrder = 3;
  // Alleen het glas van de bril apart: daar kijk je doorheen.
  group.add(pooled(parts, false), panes);
  return group;
}

/** Haar gele autootje, met een carrosserie die op eigen veren staat. */
export class Kart {
  readonly car = new RaceCar({ kind: 'oldtimer', color: PALETTE.mustard, number: 7 });
  private readonly chassis: THREE.Object3D;
  private readonly antenna: readonly THREE.Object3D[];
  private whip = 0;

  constructor(private readonly size: number) {
    this.car.root.scale.setScalar(SCALE / size);
    const bones = this.car['bones'];
    this.chassis = bones[BONE.chassis]!;
    this.antenna = BONE.antenna.map((bone) => bones[bone]!);
  }

  /** `shiver` is het trillen van de motor, in meters. */
  update(dt: number, time: number, drive: Drive, ride: Ride, brakes: boolean, shiver: number): void {
    const [nose, side, heave] = [ride.nose.value, ride.side.value, ride.heave.value + shiver];
    this.car.pose({ steer: drive.wheels, roll: drive.rolled / SCALE, tilt: side, brake: brakes, time });
    this.chassis.rotation.set(nose, 0, -side);
    this.chassis.position.y = 0.1 + THREE.MathUtils.clamp(heave, -0.02, 0.035) / SCALE;
    // De spriet blijft achter bij optrekken en zwiept door bij remmen.
    this.whip += (drive.thrust * 0.045 - this.whip) * (1 - Math.exp(-dt * 9));
    for (const part of this.antenna) part.rotation.x = this.whip + Math.sin(time * 23) * (0.006 + Math.abs(shiver) * 14) - ride.heave.speed * 0.25;
  }

  /** Zet iets dat in de auto zit op zijn plek, zodat het met de carrosserie meebeweegt. `seat` is in de maat van de kip. */
  carry(part: THREE.Object3D, seat: THREE.Vector3): void {
    const scale = SCALE / this.size;
    part.position.copy(seat).sub(PIVOT.set(0, 0.1 * scale, 0)).applyEuler(this.chassis.rotation).add(PIVOT.setY(this.chassis.position.y * scale));
  }
}
const PIVOT = new THREE.Vector3();

/** Het plankje waarover ze de kooi uit rijdt: zo lang, en zo hoog bij de kooi. */
export const PLANK = { long: 0.31, high: 0.07, wide: CAR.half * 2 + 0.05 } as const;

/** Een plankje dat uit de bodem van de kooi schuift zodra het deurtje opengaat, en daarna omlaag kantelt. */
export class Plank {
  readonly root = new THREE.Group();
  private readonly board: THREE.Mesh;
  /** Hoe ver het ligt: 1 is klaar om overheen te rijden. */
  out = 0;

  constructor(right: number) {
    const cage = layout.cages.race;
    const slats = Array.from({ length: 6 }, (_, i) => slab(PLANK.wide - 0.02, 0.004, 0.012, 'long', 0.001).translate(0, 0.005, 0.03 + i * 0.05));
    this.board = new THREE.Mesh(merge(slab(PLANK.wide, 0.009, PLANK.long, 'long', 0.002).translate(0, 0, PLANK.long / 2), ...slats), plain('#a98a57', 0.85));
    this.board.name = 'plankje';
    this.board.castShadow = this.board.receiveShadow = true;
    const { x, z } = beforeCage(cage, CAGE.depth / 2);
    this.root.position.set(x + Math.cos(cage.turn) * right, 0, z - Math.sin(cage.turn) * right);
    this.root.rotation.y = cage.turn;
    this.root.add(this.board);
  }

  /** `open` is hoe ver het deurtje open is. */
  update(open: number, ground: number): void {
    const slide = THREE.MathUtils.smoothstep(open, 0.12, 0.55);
    this.out = THREE.MathUtils.smoothstep(open, 0.5, 0.72);
    this.root.position.y = ground;
    this.board.position.set(0, THREE.MathUtils.lerp(0.047, PLANK.high - 0.007, this.out), -PLANK.long - 0.012 + slide * (PLANK.long + 0.008));
    this.board.rotation.x = this.out * Math.asin((PLANK.high - 0.008) / PLANK.long);
    this.board.visible = slide > 0;
  }

  /** Hoogte van het plankje, zo ver voor de kooi, of null als het daar niet ligt. */
  top(front: number): number | null {
    const far = (front - CAGE.depth / 2) / PLANK.long;
    return this.out > 0.5 && far >= 0 && far < 1 ? THREE.MathUtils.lerp(PLANK.high, 0.008, far) : null;
  }
}
