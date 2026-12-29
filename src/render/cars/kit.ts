import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Bones } from '../bones';
import { ABOVE_SHADOW } from '../groundShadow';
import { slab } from '../metric';
import { quality } from '../quality';
import { finish } from '../surface';
import { cabinEdge, shell, type Shell, type ShellPlan } from './shell';

/**
 * Gereedschap om een autootje in elkaar te zetten. Alles wordt één vorm met een skelet, dus een hele auto met draaiende
 * wielen, veren en antenne is één tekenopdracht. Kleur, glans en vuil staan per hoekpunt.
 */

/** De gewrichten. `ground` beweegt niet mee met de carrosserie, `chassis` wel. */
export const BONE = { ground: 0, chassis: 1, wheels: [2, 3, 4, 5], helm: 6, antenna: [7, 8, 9] } as const;
const BONES = 10;

export interface Look {
  color: THREE.ColorRepresentation;
  rough: number;
  metal: number;
  /** Hoeveel modder en krasjes erop komen, van 0 tot 1. */
  wear: number;
}
export const look = (color: THREE.ColorRepresentation, rough = 0.3, metal = 0, wear = 0.6): Look => ({ color, rough, metal, wear });
export const RUBBER = look('#1d1c1b', 0.86, 0, 0.75);
export const BLACK = look('#232323', 0.42, 0, 0.5);
export const CHROME = look('#d9d8d2', 0.16, 0.95, 0.15);
export const STEEL = look('#8d8f90', 0.36, 0.85, 0.35);
const SPRING = look('#e2a92b', 0.32, 0, 0.2);
const LAMP = look('#fff6da', 0.08, 0, 0);

export interface WheelPlan {
  /** Afstand van het midden, zowel links als rechts. */
  x: number;
  z: number;
  r: number;
  wide: number;
  tyre: 'noppen' | 'glad' | 'straat' | 'trekker';
  rim: Look;
  hub?: 'spaken' | 'schijf' | 'ster';
}

/** Zoveel plekken aan de auto beweegt of draait iets. */
export interface CarPlan {
  front: WheelPlan;
  rear: WheelPlan;
  /** Voet van de antenne. */
  antenna: THREE.Vector3;
  rim: number;
}

/** Trekt een hoekpunt aan één of twee gewrichten: het tweede met dit deel. */
type Pull = (x: number, y: number, z: number) => readonly [bone: number, other: number, share: number];

const place = new THREE.Object3D();

export class Kit {
  private readonly pieces: THREE.BufferGeometry[] = [];
  /** Waar elk gewricht zit als de auto stilstaat. */
  readonly rest: THREE.Vector3[];
  /** Waar de aan-uitknop zit, voor de letters eronder. */
  readonly toggleAt = new THREE.Vector3();
  readonly rich = quality().detail > 0.5;

  constructor(readonly plan: CarPlan, readonly paint: THREE.Color) {
    const { front, rear, antenna, rim } = plan;
    this.rest = Array.from({ length: BONES }, () => new THREE.Vector3());
    // Overhellen gaat om een punt vlak boven de assen.
    this.rest[BONE.chassis]!.set(0, 0.1, 0);
    [front, front, rear, rear].forEach(({ x, z, r }, i) => this.rest[BONE.wheels[i]!]!.set(i % 2 ? x : -x, r, z));
    this.rest[BONE.helm]!.set(0, rim + 0.035, -0.158);
    BONE.antenna.forEach((bone, i) => this.rest[bone]!.copy(antenna).setY(antenna.y + i * 0.11));
  }

  /** Lak in de kleur van de speler. `shade` onder 1 is donkerder. */
  painted(shade = 1, rough = 0.17): Look {
    return look(this.paint.clone().multiplyScalar(shade), rough, 0, 1);
  }

  /** Voegt een stuk toe dat al op zijn plek in de auto staat. */
  add(source: THREE.BufferGeometry, { color, rough, metal, wear }: Look, pull: number | Pull = BONE.chassis): this {
    const { count } = source.attributes.position!;
    const at = source.attributes.position!;
    const tint = new THREE.Color(color);
    const [colors, gloss, dirt, index, weight] = [new Float32Array(count * 3), new Float32Array(count * 4), new Float32Array(count), new Uint16Array(count * 4), new Float32Array(count * 4)];
    const isWheel = typeof pull === 'number' && (BONE.wheels as readonly number[]).includes(pull);
    for (let i = 0; i < count; i++) {
      const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
      tint.toArray(colors, i * 3);
      // Getal voor getal: voor elk punt een lijstje maken is hier merkbaar trager.
      gloss[i * 4] = rough;
      gloss[i * 4 + 1] = metal;
      gloss[i * 4 + 2] = 0.03;
      // Wat laag zit wordt het vuilst. Een wiel draait, dus dat is rondom even vuil.
      dirt[i] = wear * (isWheel ? 0.62 : 0.12 + 0.88 * (1 - THREE.MathUtils.smoothstep(y, 0.08, 0.27)));
      const [bone, other, share] = typeof pull === 'number' ? [pull, pull, 0] : pull(x, y, z);
      index[i * 4] = bone;
      index[i * 4 + 1] = other;
      weight[i * 4] = 1 - share;
      weight[i * 4 + 1] = share;
    }
    const piece = new THREE.BufferGeometry();
    piece.setAttribute('position', at);
    piece.setAttribute('normal', source.attributes.normal!);
    piece.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    piece.setAttribute('gloss', new THREE.BufferAttribute(gloss, 4));
    piece.setAttribute('dirt', new THREE.BufferAttribute(dirt, 1));
    piece.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
    piece.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
    piece.setIndex(source.index ?? [...Array(count).keys()]);
    this.pieces.push(piece);
    return this;
  }

  /** Zet een vorm neer, gedraaid om x, y en z. */
  put(shape: THREE.BufferGeometry, material: Look, [x, y, z]: readonly [number, number, number], [rx, ry, rz]: readonly [number, number, number] = [0, 0, 0], pull?: number | Pull): this {
    place.position.set(x, y, z);
    place.rotation.set(rx, ry, rz);
    place.updateMatrix();
    return this.add(shape.applyMatrix4(place.matrix), material, pull);
  }

  /** Hetzelfde stuk links en rechts. */
  pair(make: () => THREE.BufferGeometry, material: Look, [x, y, z]: readonly [number, number, number], [rx, ry, rz]: readonly [number, number, number] = [0, 0, 0]): this {
    return this.put(make(), material, [-x, y, z], [rx, -ry, -rz]).put(make(), material, [x, y, z], [rx, ry, rz]);
  }

  box(w: number, h: number, d: number, bevel = 0.006): THREE.BufferGeometry {
    return slab(w, h, d, 'flat', bevel);
  }

  /** Een rol met een dop, langs de y-as. */
  rod(top: number, bottom: number, long: number, sides = 18): THREE.BufferGeometry {
    return new THREE.CylinderGeometry(top, bottom, long, this.rich ? sides : Math.max(6, sides >> 1));
  }

  ball(r: number, sides = 16): THREE.BufferGeometry {
    return new THREE.SphereGeometry(r, this.rich ? sides : 8, this.rich ? sides >> 1 : 5);
  }

  /** Een gebogen buis door deze punten. */
  tube(points: readonly (readonly [number, number, number])[], r: number, closed = false): THREE.BufferGeometry {
    const curve = new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point)), closed, 'centripetal');
    return new THREE.TubeGeometry(curve, (points.length - 1) * (this.rich ? 8 : 3), r, this.rich ? 8 : 5, closed);
  }

  /** Bolle kruiskopschroef die naar boven (y) wijst. */
  screw(at: readonly [number, number, number], turn: readonly [number, number, number] = [0, 0, 0], r = 0.0085): this {
    if (!this.rich) return this;
    this.put(new THREE.SphereGeometry(r, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.45, 1), STEEL, at, turn);
    for (const wide of [1, 0.25]) this.put(new THREE.BoxGeometry(r * 1.25 * wide + 0.001, 0.0014, r * 1.25 * (1.25 - wide) + 0.001).translate(0, r * 0.45, 0), look('#2b2b2b', 0.8), at, turn);
    return this;
  }

  /** De kap, met een rubberen rand om de kuip. */
  shell(plan: Omit<ShellPlan, 'rim' | 'arches'>, material: Look, arches = true): Shell {
    const { front, rear, rim } = this.plan;
    const cap = shell({
      ...plan, rim,
      arches: arches ? [
        { z: front.z, y: front.r, r: front.r + 0.028, inner: 0.152 },
        { z: rear.z, y: rear.r, r: rear.r + 0.028, inner: rear.x - rear.wide / 2 - 0.012 },
      ] : [],
    });
    this.add(cap.geometry, material);
    this.add(new THREE.TubeGeometry(cabinEdge(rim), this.rich ? 72 : 30, 0.0095, this.rich ? 8 : 5, true), look('#2a2826', 0.6, 0, 0.1));
    return cap;
  }

  /** Een spatbord: een gebogen plaat over een wiel, van hoek `from` naar `to`. Nul is recht naar voren, een kwart slag recht omhoog. */
  fender({ x, z, r }: WheelPlan, wide: number, material: Look, from: number, to: number, gap = 0.03, sweep = 0): this {
    const steps = this.rich ? 18 : 9;
    const across = this.rich ? 6 : 3;
    for (const side of [-1, 1]) {
      const [position, index]: [number[], number[]] = [[], []];
      for (const thick of [0, 0.007]) for (let i = 0; i <= steps; i++) for (let j = 0; j <= across; j++) {
        const t = i / steps;
        const angle = THREE.MathUtils.lerp(from, to, t);
        const v = (j / across) * 2 - 1;
        const far = r + gap - thick - 0.014 * v * v + sweep * t * t;
        position.push(side * x + v * wide / 2, r + Math.sin(angle) * far, z - Math.cos(angle) * far);
      }
      const row = across + 1;
      const layer = (steps + 1) * row;
      const quad = (a: number, b: number, c: number, d: number) => index.push(a, b, c, c, b, d);
      for (let i = 0; i < steps; i++) for (let j = 0; j < across; j++) {
        const a = i * row + j;
        quad(a, a + row, a + 1, a + row + 1);
        quad(layer + a + 1, layer + a + row + 1, layer + a, layer + a + row);
      }
      // De randen dicht.
      for (let i = 0; i < steps; i++) for (const j of [0, across]) {
        const a = i * row + j;
        if (j) quad(a, a + row, layer + a, layer + a + row);
        else quad(layer + a, layer + a + row, a, a + row);
      }
      for (let j = 0; j < across; j++) for (const i of [0, steps]) {
        const a = i * row + j;
        if (i) quad(a + 1, a, layer + a + 1, layer + a);
        else quad(a, a + 1, layer + a, layer + a + 1);
      }
      let shape = new THREE.BufferGeometry();
      shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      shape.setIndex(index);
      shape = shape.toNonIndexed();
      shape.computeVertexNormals();
      this.add(smoothed(shape), material);
    }
    return this;
  }

  /** Alle vier de wielen, met assen. */
  wheels(): this {
    const { front, rear } = this.plan;
    [front, front, rear, rear].forEach((plan, i) => this.wheel(plan, i % 2 ? 1 : -1, BONE.wheels[i]!));
    for (const { x, z, r } of [front, rear]) this.put(this.rod(0.011, 0.011, x * 2 - 0.02, 10), STEEL, [0, r, z], [0, 0, Math.PI / 2], BONE.ground);
    return this;
  }

  private wheel({ x, z, r, wide, tyre, rim, hub = 'ster' }: WheelPlan, side: number, bone: number): void {
    // Eerst rechtop gemaakt met de buitenkant naar +y, daarna op zijn plek gelegd.
    const stand = (shape: THREE.BufferGeometry, material: Look) => this.put(shape, material, [side * x, r, z], [0, 0, side * -Math.PI / 2], bone);
    const sides = this.rich ? 40 : 18;
    const h = wide / 2;
    const knobs = tyre === 'noppen' || tyre === 'trekker';
    const base = knobs ? r - 0.011 : r;
    const hole = r * (tyre === 'trekker' ? 0.56 : tyre === 'straat' && hub === 'spaken' ? 0.74 : 0.62);
    const bulge = h * (hub === 'spaken' ? 0.9 : 0.97);
    const ring: [number, number][] = [[hole, -h * 0.8], [(hole + base) / 2, -h], [base * 0.93, -bulge], [base, -h * 0.68], [base, h * 0.68], [base * 0.93, bulge], [(hole + base) / 2, h], [hole, h * 0.8], [hole * 0.97, h * 0.4]];
    stand(new THREE.LatheGeometry(ring.map(([a, b]) => new THREE.Vector2(a, b)), sides), RUBBER);
    // De binnenkant van de band, die je tussen de spaken door ziet.
    if (hub === 'spaken') stand(new THREE.CylinderGeometry(hole * 0.97, hole * 0.97, wide * 0.7, sides, 1, true).scale(-1, 1, 1), RUBBER);
    if (knobs) {
      const rows = tyre === 'trekker' ? 13 : this.rich ? 17 : 11;
      for (let i = 0; i < rows; i++) for (const half of [-1, 1]) {
        const angle = ((i + (half > 0 ? 0.5 : 0)) / rows) * Math.PI * 2;
        const shape = tyre === 'trekker'
          ? new THREE.BoxGeometry(0.02, h * 1.25, 0.017).rotateX(half * 0.75).translate(base + 0.001, half * h * 0.47, 0)
          : new THREE.BoxGeometry(0.019, h * 0.72, 0.021).translate(base + 0.0015, half * h * 0.52, 0);
        stand(shape.rotateY(angle), RUBBER);
      }
    } else if (tyre === 'straat') {
      // Twee groeven rondom.
      if (this.rich) for (const y of [-0.3, 0.3]) stand(new THREE.TorusGeometry(base - 0.0005, 0.0022, 4, sides).rotateX(Math.PI / 2).translate(0, h * y, 0), look('#0c0c0c', 1, 0, 0));
    }
    if (hub === 'spaken') {
      const wires = this.rich ? 14 : 8;
      for (let i = 0; i < wires; i++) stand(new THREE.CylinderGeometry(0.0028, 0.0028, hole, 5).rotateZ(Math.PI / 2 + (i % 2 ? 0.16 : -0.16)).translate(hole / 2, h * 0.3, 0).rotateY((i / wires) * Math.PI * 2), rim);
      stand(new THREE.TorusGeometry(hole, 0.007, 6, sides).rotateX(Math.PI / 2).translate(0, h * 0.72, 0), rim);
      stand(new THREE.LatheGeometry([[0.001, h * 0.95], [0.012, h * 0.93], [0.022, h * 0.65], [0.026, h * 0.2], [0.026, -h * 0.4]].reverse().map(([a, b]) => new THREE.Vector2(a!, b!)), this.rich ? 18 : 10), CHROME);
      return;
    }
    const dish: [number, number][] = [[hole + 0.004, -h * 0.5], [hole + 0.004, h * 0.86], [hole - 0.008, h * 0.86], [hole - 0.014, h * 0.5], [hole * 0.42, h * 0.5 * 0.8], [hole * 0.36, h * 0.82], [0.001, h * 0.9]];
    stand(new THREE.LatheGeometry(dish.map(([a, b]) => new THREE.Vector2(a, b)), sides), rim);
    // De achterkant dicht, want van onder de auto kijk je er zo tegenaan.
    stand(new THREE.CircleGeometry(hole + 0.004, sides).rotateX(Math.PI / 2).translate(0, -h * 0.45, 0), look('#2b2926', 0.8, 0, 1));
    if (hub === 'ster') {
      for (let i = 0; i < 5; i++) stand(this.box(hole * 0.62, h * 0.34, hole * 0.26, 0.004).translate(hole * 0.62, h * 0.62, 0).rotateY((i / 5) * Math.PI * 2), rim);
      // Donker tussen de spaken, zodat de velg diep lijkt.
      stand(new THREE.RingGeometry(hole * 0.42, hole - 0.012, sides).rotateX(-Math.PI / 2).translate(0, h * 0.5 + 0.0016, 0), look('#26231f', 0.75, 0, 0.4));
    }
    stand(new THREE.CylinderGeometry(0.0085, 0.0085, 0.012, 6).translate(0, h * 0.95, 0), STEEL);
    if (this.rich) for (let i = 0; i < 5; i++) stand(new THREE.CylinderGeometry(0.0042, 0.0042, 0.006, 6).translate(hole * 0.8, h * (hub === 'ster' ? 0.82 : 0.55), 0).rotateY(((i + (hub === 'ster' ? 0 : 0.5)) / 5) * Math.PI * 2), STEEL);
  }

  /** Een schroefveer die echt meeveert: boven zit hij aan de auto vast en onder aan de as. */
  spring([x0, y0, z0]: readonly [number, number, number], [x1, y1, z1]: readonly [number, number, number], r = 0.02): this {
    const turns = 6;
    const [top, foot] = [new THREE.Vector3(x1, y1, z1), new THREE.Vector3(x0, y0, z0)];
    const way = top.clone().sub(foot);
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize());
    const long = way.length();
    const steps = turns * (this.rich ? 10 : 6);
    const wire = Array.from({ length: steps + 1 }, (_, i) => new THREE.Vector3(Math.cos((i / steps) * turns * Math.PI * 2) * r, (i / steps) * long, Math.sin((i / steps) * turns * Math.PI * 2) * r));
    const pull: Pull = (_x, y) => [BONE.ground, BONE.chassis, THREE.MathUtils.clamp((y - y0) / (y1 - y0), 0, 1)];
    const lay = (shape: THREE.BufferGeometry, material: Look) => this.add(shape.applyQuaternion(turn).translate(x0, y0, z0), material, pull);
    lay(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wire), steps, 0.0042, this.rich ? 6 : 4), SPRING);
    lay(new THREE.CylinderGeometry(r * 0.4, r * 0.55, long, 8).translate(0, long / 2, 0), STEEL);
    return this;
  }

  /** Een koplamp die naar voren kijkt. */
  headlight(at: readonly [number, number, number], r: number, cup: Look = CHROME, tilt = 0): this {
    const sides = this.rich ? 20 : 10;
    this.put(new THREE.LatheGeometry([[0.001, 0.034], [r * 0.7, 0.026], [r * 1.02, 0.006], [r * 1.1, -0.004], [r * 0.92, -0.005]].reverse().map(([a, b]) => new THREE.Vector2(a!, b!)), sides), cup, at, [Math.PI / 2 + tilt, 0, 0]);
    return this.put(new THREE.SphereGeometry(r * 0.96, sides, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.3, 1), LAMP, at, [-Math.PI / 2 + tilt, 0, 0]);
  }

  /** Het stuur, waar de pootjes op liggen. Kijkt schuin naar het dier. */
  helm(material: Look = BLACK, r = 0.05): this {
    const { x, y, z } = this.rest[BONE.helm]!;
    const lay = (shape: THREE.BufferGeometry, what: Look, pull: number) => this.put(shape, what, [x, y, z], [-0.55, 0, 0], pull);
    lay(new THREE.TorusGeometry(r, 0.0062, this.rich ? 8 : 5, this.rich ? 28 : 14), material, BONE.helm);
    for (const angle of [0, 2.1, -2.1]) lay(new THREE.BoxGeometry(0.009, r, 0.004).translate(0, -r / 2, 0).rotateZ(angle), STEEL, BONE.helm);
    lay(new THREE.CylinderGeometry(0.012, 0.014, 0.012, 10).rotateX(Math.PI / 2), this.painted(), BONE.helm);
    return this.put(this.rod(0.008, 0.01, 0.08, 8).translate(0, -0.04, 0), BLACK, [x, y, z], [Math.PI / 2 - 0.55, 0, 0]);
  }

  /** Een sprietantenne met een vlaggetje, in drie stukken die vloeiend buigen. */
  antenna(): this {
    const [{ x, y, z }, long] = [this.plan.antenna, 0.33];
    const pull: Pull = (_x, h) => {
      const at = THREE.MathUtils.clamp((h - y) / 0.11, 0, 2.5);
      const low = Math.min(2, Math.floor(at));
      return [BONE.antenna[Math.max(0, low - 1)]!, BONE.antenna[low]!, low === 0 ? 1 : Math.min(1, (at - low) * 2)];
    };
    this.put(this.rod(0.007, 0.012, 0.025, 10), BLACK, [x, y + 0.01, z]);
    this.add(new THREE.CylinderGeometry(0.0022, 0.0036, long, 5, 9).translate(x, y + long / 2, z), look('#3a3a3a', 0.45), pull);
    this.add(this.ball(0.0085, 10).translate(x, y + long, z), look('#f4efe2', 0.3, 0, 0), pull);
    const flag = new THREE.BufferGeometry();
    const corners = [[0, 0, 0], [0, -0.055, 0], [0, -0.0275, 0.085]] as const;
    flag.setAttribute('position', new THREE.Float32BufferAttribute([...corners, ...[...corners].reverse()].flat(), 3));
    flag.setAttribute('normal', new THREE.Float32BufferAttribute([1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0], 3));
    return this.add(flag.translate(x, y + long - 0.01, z + 0.002), this.painted(1, 0.6), pull);
  }

  /** De aan-uitknop: een plaatje met een rood schuifje. De letters staan op de sticker. */
  toggle(at: readonly [number, number, number]): this {
    this.toggleAt.set(...at);
    this.put(this.box(0.056, 0.042, 0.006, 0.002).translate(0, -0.008, 0), BLACK, at);
    this.put(this.box(0.026, 0.009, 0.006, 0.001).translate(0, 0, 0.0025), look('#0e0e0e', 0.9, 0, 0), at);
    return this.put(this.box(0.011, 0.0085, 0.014, 0.002).translate(0.0065, 0, 0.007), look('#d8261c', 0.3, 0, 0), at);
  }

  /** Alles samen in één huid met botten. */
  build(): { mesh: THREE.SkinnedMesh; bones: THREE.Object3D[] } {
    const geometry = mergeGeometries(this.pieces);
    for (const piece of this.pieces) piece.dispose();
    const bones = this.rest.map(() => new THREE.Object3D());
    const parents = [-1, 0, 0, 0, 0, 0, BONE.chassis, BONE.chassis, BONE.antenna[0], BONE.antenna[1]];
    bones.forEach((bone, i) => {
      const parent = parents[i]!;
      bone.rotation.order = 'YXZ';
      bone.position.copy(this.rest[i]!);
      if (parent < 0) return;
      bone.position.sub(this.rest[parent]!);
      bones[parent]!.add(bone);
    });
    const mesh = new THREE.SkinnedMesh(geometry, plastic());
    mesh.bind(new Bones(bones as unknown as THREE.Bone[], this.rest.map(({ x, y, z }) => new THREE.Matrix4().makeTranslation(-x, -y, -z))), new THREE.Matrix4());
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.renderOrder = ABOVE_SHADOW;
    // Ruim genoeg voor een zwiepende antenne.
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.3, 0), 0.75);
    mesh.boundingBox = new THREE.Box3(new THREE.Vector3(-0.45, -0.05, -0.55), new THREE.Vector3(0.45, 0.85, 0.65));
    return { mesh, bones };
  }
}

/** Zachte normalen waar vlakken bijna dezelfde kant op kijken, en een scherpe rand waar niet. */
function smoothed(shape: THREE.BufferGeometry): THREE.BufferGeometry {
  const { position, normal } = shape.attributes as Record<string, THREE.BufferAttribute>;
  const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];
  const near = new Map<string, number[]>();
  const key = (i: number) => [position!.getX(i), position!.getY(i), position!.getZ(i)].map((v) => Math.round(v * 1e5)).join();
  for (let i = 0; i < position!.count; i++) near.set(key(i), [...(near.get(key(i)) ?? []), i]);
  const next = new Float32Array(position!.count * 3);
  for (let i = 0; i < position!.count; i++) {
    a.fromBufferAttribute(normal!, i);
    const sum = new THREE.Vector3();
    for (const j of near.get(key(i))!) if (b.fromBufferAttribute(normal!, j).dot(a) > 0.6) sum.add(b);
    sum.normalize().toArray(next, i * 3);
  }
  return shape.setAttribute('normal', new THREE.BufferAttribute(next, 3));
}

let shared: THREE.MeshStandardMaterial | null = null;

/** Het ene materiaal van alle auto's: glanzend plastic, chroom en rubber, met opgedroogde modder en fijne krasjes. */
function plastic(): THREE.MeshStandardMaterial {
  return (shared ??= finish(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0, vertexColors: true }), {
    pooled: true,
    key: 'rc-auto',
    extend: (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float dirt;\nvarying float vDirt;\nvarying vec3 vRest;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDirt = dirt;\nvRest = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vDirt;\nvarying vec3 vRest;')
        .replace('float roughnessFactor = vGloss.x;', `float roughnessFactor = vGloss.x;
          // Spatten en vegen modder. De plek op de auto telt, dus ze rijden mee.
          float splash = placeNoise( vRest * 34.0 ) * 0.55 + placeNoise( vRest * 95.0 + 7.0 ) * 0.3 + placeNoise( vRest * 260.0 ) * 0.15;
          float mud = smoothstep( 0.0, 0.1, splash - 0.97 + vDirt * 0.42 );
          // Krasjes: dunne lichte streepjes, die je alleen van dichtbij ziet.
          float close = 1.0 - smoothstep( 1.2, 2.6, distance( cameraPosition, vPlace ) );
          float scratch = close * step( 0.05, vDirt ) * smoothstep( 0.9, 0.96, placeNoise( vec3( vRest.x * 9.0, vRest.y * 420.0 + vRest.z * 60.0, vRest.z * 13.0 ) ) ) * smoothstep( 0.55, 0.75, placeNoise( vRest * 21.0 + 3.0 ) );
          diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 0.6 + 0.22, scratch * 0.55 );
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.16, 0.105, 0.062 ) * ( 0.75 + 0.5 * splash ), mud * 0.9 );
          roughnessFactor = mix( roughnessFactor, 0.92, max( mud, scratch * 0.5 ) );`)
        .replace('float metalnessFactor = vGloss.y;', 'float metalnessFactor = vGloss.y * ( 1.0 - mud );');
    },
  }));
}
