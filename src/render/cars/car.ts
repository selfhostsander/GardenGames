import * as THREE from 'three';
import type { AnimalKind } from '../../sim/animals';
import type { CarKind } from '../../sim/cars';
import type { AnimalModel, AnimalPose } from '../animals/animal';
import { ABOVE_SHADOW, groundShadow, groundShadowMaterial } from '../groundShadow';
import { markLoose } from '../loose';
import { slab } from '../metric';
import { FONT } from '../palette';
import { merge } from '../shapes';
import { finish, plain } from '../surface';
import { DESIGNS, type Fittings } from './designs';
import { BONE, Kit } from './kit';
import { SEATS } from './seats';
import { CABIN } from './shell';

/** Hoe de auto erbij staat. Alles wat je weglaat is nul. */
export interface CarPose {
  /** Stand van de voorwielen in radialen, van -0.42 tot 0.42. Positief is naar links, net als bij de dieren. */
  steer?: number;
  /** Zoveel meter heeft de auto gereden. Daar draaien de wielen op, bij achteruit rijden loopt het terug. */
  roll?: number;
  /** Overhellen in radialen, van -0.1 tot 0.1. Positief is naar rechts, zoals in een bocht naar links. */
  tilt?: number;
  /** Zoveel meter veert de auto omhoog (positief) of omlaag, tot 0.025. */
  bounce?: number;
  /** Hoe hard de turbo brandt, van 0 tot 1. */
  boost?: number;
  /** Remt: de achterlichten gaan aan en de neus duikt iets. */
  brake?: boolean;
  /** Klok in seconden, voor het trillen van de antenne en de vlam. */
  time?: number;
}

export interface CarOptions { kind: CarKind; color: THREE.ColorRepresentation; number: number }

const limit = THREE.MathUtils.clamp;

/** Eén rijtje van de sticker op het canvas: [links, boven, breed, hoog] in delen van het plaatje. */
const ROUNDEL = [0, 0, 0.5, 1] as const;
const PLATE = [0.5, 0, 0.5, 0.6] as const;
const LETTERS = [0.5, 0.6, 0.5, 0.4] as const;

let common: ReturnType<typeof makeCommon> | null = null;
/** Wat alle auto's delen. Blijft bestaan zolang het spel loopt. */
function makeCommon() {
  const flame = (color: THREE.Color, r: number, long: number) => ({
    // De punt wijst naar +y, het begin zit op nul.
    shape: new THREE.LatheGeometry([[r * 0.7, 0], [r, long * 0.16], [r * 0.72, long * 0.5], [0.0005, long]].map(([a, b]) => new THREE.Vector2(a!, b!)), 12),
    material: new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.82, depthWrite: false }),
  });
  return {
    lampOff: plain('#6d120d', 0.18),
    lampOn: finish(new THREE.MeshStandardMaterial({ color: '#ff3a24', emissive: '#ff2414', emissiveIntensity: 3.2, roughness: 0.2 }), { patches: 0 }),
    cushion: plain('#8c3b33', 0.85),
    outer: flame(new THREE.Color(1.9, 0.42, 0.04), 0.021, 0.19),
    inner: flame(new THREE.Color(3, 1.9, 0.6), 0.013, 0.09),
    spark: { shape: new THREE.BoxGeometry(0.0035, 0.022, 0.0035), material: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.5, 1.4, 0.25) }) },
    shadow: { plane: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material: groundShadowMaterial(0.55) },
  };
}

/** Tekent het startnummer, het bordje achterop en de letters bij de knop. */
function drawStickers(number: number, color: THREE.Color): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  const size = 256;
  canvas.width = size * 2;
  canvas.height = size;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const draw = () => {
    const ctx = canvas.getContext('2d')!;
    const text = String(number);
    const write = (what: string, x: number, y: number, tall: number, room: number, ink: string) => {
      ctx.font = `700 ${tall}px ${FONT}`;
      ctx.fillStyle = ink;
      ctx.fillText(what, x, y, room);
    };
    ctx.clearRect(0, 0, size * 2, size);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [r, tone] of [[126, '#fbf6e9'], [114, '#26211c'], [106, '#fbf6e9']] as const) {
      ctx.fillStyle = tone;
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, r, 0, Math.PI * 2);
      ctx.fill();
    }
    write(text, size / 2, size / 2 + 10, text.length > 1 ? 150 : 185, 170, '#26211c');
    // Het bordje achterop: een balk in de kleur van de speler en een groot nummer.
    ctx.fillStyle = '#fbf6e9';
    ctx.fillRect(size, 0, size, size * 0.6);
    ctx.fillStyle = `#${color.getHexString()}`;
    ctx.fillRect(size, 0, size, 20);
    ctx.fillRect(size, size * 0.6 - 20, size, 20);
    write(text, size * 1.5, size * 0.3 + 6, 128, 220, '#26211c');
    write('UIT  AAN', size * 1.5, size * 0.8, 62, 240, '#f4efe2');
    texture.needsUpdate = true;
  };
  draw();
  // Een canvas wacht niet op een lettertype, dus daarna nog een keer.
  if (document.fonts) void document.fonts.load(`700 20px ${FONT}`).then(draw, () => {});
  return texture;
}

/** Een sticker als rooster van punten, zodat hij een ronde zijkant of motorkap volgt. */
function decal([u, v, w, h]: readonly [number, number, number, number], at: (across: number, up: number) => readonly [number, number, number], steps = 8): THREE.BufferGeometry {
  const shape = new THREE.PlaneGeometry(1, 1, steps, steps);
  const { position, uv } = shape.attributes as Record<string, THREE.BufferAttribute>;
  for (let i = 0; i < position!.count; i++) {
    position!.setXYZ(i, ...at(position!.getX(i), position!.getY(i)));
    uv!.setXY(i, u + uv!.getX(i) * w, 1 - v - (1 - uv!.getY(i)) * h);
  }
  shape.computeVertexNormals();
  return shape;
}

const OFF = 0.0022;

function stickers({ shell, doors, hood, plate }: Fittings, toggle: THREE.Vector3): THREE.BufferGeometry[] {
  return [
    ...doors.flatMap(({ z, y, size }) => [-1, 1].map((s) => decal(ROUNDEL, (a, b) => {
      const [zz, yy] = [z - s * a * size, y + b * size];
      return [s * (shell.side(zz, yy) + OFF), yy, zz];
    }))),
    // Op de kap leest wie erachter zit het nummer goed.
    decal(ROUNDEL, (a, b) => [a * hood.size, shell.top(a * hood.size, hood.z - b * hood.size) + OFF, hood.z - b * hood.size]),
    decal(PLATE, (a, b) => [a * 0.128, plate.y + b * 0.074 * Math.cos(plate.tilt), plate.z + 0.0046 - b * 0.074 * Math.sin(plate.tilt)], 1),
    decal(LETTERS, (a, b) => [toggle.x + a * 0.048, toggle.y - 0.017 + b * 0.014, toggle.z + 0.0035], 1),
  ];
}

/**
 * Een RC-auto waar elk dier in past. `root` staat op de grond in het midden van de auto, met de neus naar min z bij
 * `rotation.y` nul: precies zoals bij een dier. Zet hem neer, roep `pose` aan voor de stand en daarna `update`.
 */
export class RaceCar {
  readonly root = new THREE.Group();
  private readonly bones: THREE.Object3D[];
  private readonly skin: THREE.SkinnedMesh;
  private readonly decals: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly lamps: THREE.Mesh;
  private readonly exhaust = new THREE.Group();
  private readonly flames: THREE.Object3D[] = [];
  private readonly sparks: THREE.InstancedMesh;
  private readonly seat = new THREE.Group();
  private readonly cushion: THREE.Mesh;
  private readonly wheelSize: number[];
  private readonly spot = new THREE.Object3D();
  private rider: AnimalModel | null = null;
  private readonly riding: AnimalPose = { x: 0, y: 0, z: 0, yaw: 0, head: 0, speed: 0, pecks: 0 };

  constructor({ kind, color, number }: CarOptions) {
    const parts = (common ??= makeCommon());
    const design = DESIGNS[kind];
    const paint = new THREE.Color(color);
    const kit = new Kit(design, paint);
    const fittings = design.build(kit);
    const floor = design.rim - CABIN.deep;
    // Een zwart zitje op de vloer van de kuip.
    kit.put(kit.box(0.22, 0.02, 0.26, 0.008), { color: '#2b2927', rough: 0.65, metal: 0, wear: 0 }, [0, floor + 0.008, CABIN.z + 0.01]);
    kit.wheels().helm().antenna();
    const { mesh, bones } = kit.build();
    this.bones = bones;
    this.skin = mesh;
    this.wheelSize = [design.front.r, design.front.r, design.rear.r, design.rear.r];
    this.root.name = `auto-${kind}`;
    this.root.add(bones[0]!, mesh);

    const chassis = new THREE.Group();
    chassis.position.copy(kit.rest[BONE.chassis]!).negate();
    bones[BONE.chassis]!.add(chassis);

    const shapes = stickers(fittings, kit.toggleAt);
    this.decals = new THREE.Mesh(merge(...shapes), finish(new THREE.MeshStandardMaterial({ map: drawStickers(number, paint), roughness: 0.32, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -1 }), { patches: 0.04 }));
    this.decals.receiveShadow = true;

    const { at: [lx, ly, lz], w, h } = fittings.lights;
    this.lamps = new THREE.Mesh(merge(...[-1, 1].map((s) => slab(w * 2, h * 2, 0.012, 'flat', 0.004).translate(s * lx, ly, lz))), parts.lampOff);

    this.sparks = new THREE.InstancedMesh(parts.spark.shape, parts.spark.material, fittings.pipes.length * 5);
    this.sparks.frustumCulled = false;
    for (const { at, up } of fittings.pipes) {
      const pipe = new THREE.Group();
      pipe.position.set(...at);
      pipe.rotation.x = up ? 0.7 : Math.PI / 2;
      for (const [i, { shape, material }] of [parts.outer, parts.inner].entries()) {
        const flame = markLoose(new THREE.Mesh(shape, material), 'flame');
        // De lichte kern komt over de oranje vlam heen.
        flame.renderOrder = 956 + i;
        pipe.add(flame);
      }
      this.flames.push(pipe);
      this.exhaust.add(pipe);
    }
    this.exhaust.add(markLoose(this.sparks, 'flame'));
    this.exhaust.visible = false;

    this.seat.position.set(0, floor + 0.018, CABIN.z);
    this.seat.rotation.order = 'YXZ';
    this.cushion = new THREE.Mesh(slab(0.2, 1, 0.24, 'flat', 0.012), parts.cushion);
    this.cushion.castShadow = this.cushion.receiveShadow = true;
    this.cushion.visible = false;
    for (const part of [this.decals, this.lamps, this.cushion]) part.renderOrder = ABOVE_SHADOW;
    chassis.add(this.decals, this.lamps, this.exhaust, this.seat);

    const shade = groundShadow(parts.shadow.plane, parts.shadow.material);
    shade.scale.set(0.72, 1, 1.08);
    shade.position.y = 0.006;
    this.root.add(shade);
    this.pose({});
  }

  /** Zet een dier in de auto. Beweegt daarna met de auto mee; `update` van het dier zelf hoeft niet meer. */
  enter(model: AnimalModel, kind: AnimalKind): void {
    this.leave();
    const { up, back, lean } = SEATS[kind];
    this.rider = model;
    model.settle();
    model.ride(true);
    Object.assign(this.riding, { y: up, z: back });
    model.root.rotation.set(0, 0, 0);
    const chair = new THREE.Group();
    chair.rotation.x = lean;
    chair.add(model.root);
    // Het kussen vult de ruimte onder een klein dier.
    const high = Math.max(0, up - 0.03);
    this.cushion.visible = high > 0.005;
    this.cushion.scale.y = Math.max(0.001, high);
    this.cushion.position.y = high / 2;
    this.seat.add(chair, this.cushion);
    this.update(0);
  }

  /** Haalt het dier eruit en geeft het terug. Het is daarna weer een gewoon dier zonder ouder. */
  leave(): AnimalModel | null {
    const { rider } = this;
    if (!rider) return null;
    rider.ride(false);
    rider.root.removeFromParent();
    this.seat.clear();
    this.cushion.visible = false;
    this.rider = null;
    return rider;
  }

  /** Zet alleen de stand: dezelfde waarden geven altijd hetzelfde beeld. */
  pose({ steer = 0, roll = 0, tilt = 0, bounce = 0, boost = 0, brake = false, time = 0 }: CarPose): void {
    const { bones, exhaust, seat } = this;
    const [turn, side, lift, fire] = [limit(steer, -0.42, 0.42), limit(tilt, -0.1, 0.1), limit(bounce, -0.025, 0.025), limit(boost, 0, 1)];
    BONE.wheels.forEach((bone, i) => bones[bone]!.rotation.set(-(roll / this.wheelSize[i]!) % (Math.PI * 2), i < 2 ? turn : 0, 0));
    // De neus komt omhoog bij gas en duikt bij remmen.
    const nose = fire * 0.035 - Number(brake) * 0.03;
    const chassis = bones[BONE.chassis]!;
    chassis.rotation.set(nose, 0, -side);
    chassis.position.y = 0.1 + lift;
    // Het stuur staat schuin, dus eerst terugdraaien langs zijn eigen as.
    bones[BONE.helm]!.quaternion.setFromAxisAngle(HELM_AXIS, turn * 2.4);
    // De antenne blijft achter bij wat de auto doet, en trilt altijd een beetje na.
    const shiver = Math.sin(time * 23) * 0.012 + Math.sin(time * 9.1) * 0.016;
    for (const bone of BONE.antenna) bones[bone]!.rotation.set(fire * 0.17 - Number(brake) * 0.14 - lift * 5 + shiver * (0.4 + fire), 0, -side * 2.1 + Math.sin(time * 7.3) * 0.014);
    // Het dier leunt de bocht in en kijkt waar het heen gaat.
    seat.rotation.set(-nose * 0.6, turn * 0.12, side * 1.9);
    this.riding.head = turn * 0.95;
    this.lamps.material = brake ? common!.lampOn : common!.lampOff;

    exhaust.visible = fire > 0.02;
    if (!exhaust.visible) return;
    this.flames.forEach((flame, i) => {
      const flicker = 1 + Math.sin(time * 61 + i * 2.4) * 0.14 + Math.sin(time * 37 + i) * 0.12;
      flame.scale.set(0.75 + fire * 0.35, fire * flicker, 0.75 + fire * 0.35);
      for (let k = 0; k < 5; k++) {
        // Elke vonk vliegt steeds opnieuw van de uitlaat weg.
        const n = i * 5 + k;
        const age = (time * 2.6 + k * 0.23 + i * 0.41) % 1;
        const { spot } = this;
        spot.position.set(Math.sin(n * 4.7) * 0.06 * age, (0.08 + age * 0.3) * fire, Math.cos(n * 7.1) * 0.06 * age + (flame.rotation.x > 1 ? age * age * 0.07 : 0));
        spot.position.applyEuler(flame.rotation).add(flame.position);
        spot.rotation.copy(flame.rotation);
        spot.scale.setScalar(fire * (1 - age));
        spot.updateMatrix();
        this.sparks.setMatrixAt(n, spot.matrix);
      }
    });
    this.sparks.instanceMatrix.needsUpdate = true;
  }

  /** Laat het dier ademen, knipperen en omkijken. `extra` is bijvoorbeeld een emote of een aanval. */
  update(dt: number, extra: Partial<Pick<AnimalPose, 'pecks' | 'attacks' | 'emotes' | 'emote' | 'angry'>> = {}): void {
    this.rider?.update(Object.assign(this.riding, extra), this.riding.y, dt);
  }

  /** Geeft alles terug aan de videokaart. Het dier stapt eerst uit: dat is van wie het erin zette. */
  dispose(): void {
    this.leave();
    this.root.removeFromParent();
    this.skin.skeleton.dispose();
    this.sparks.dispose();
    for (const { geometry } of [this.skin, this.decals, this.lamps, this.cushion]) geometry.dispose();
    this.decals.material.map!.dispose();
    this.decals.material.dispose();
  }
}

/** De as van het stuur, naar het dier toe. */
const HELM_AXIS = new THREE.Vector3(0, Math.sin(0.55), Math.cos(0.55));
