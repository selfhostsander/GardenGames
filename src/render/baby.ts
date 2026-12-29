import * as THREE from 'three';
import { shoutAt } from '../audio/petrykCall';
import { wrapAngle } from '../sim/pigeon';
import type { Point } from './animals/clay';
import { clamp, lerp, smooth } from './animals/flesh';
import { skeletonOf } from './animals/pelt';
import { childParts, hang, headAndArms, joint, type ChildTop } from './child';
import { ELBOW, LEG, SHOULDER, WRIST, bodyClothes, type Garment } from './childClothes';
import { BLINK, SHUT } from './childHead';
import { groundShadow, groundShadowMaterial } from './groundShadow';
import { createLeaf } from './leaf';
import { Spring } from './hens/fitting';
import type { Spot } from '../sim/walker';

/** Zijn gewrichten. In meters, rechtop met de laarsjes op nul en de neus naar min z. */
const HIP: Point = [LEG, 0.425, 0.004];
const KNEE: Point = [LEG, 0.288, -0.003];
const ANKLE: Point = [LEG + 0.001, 0.058, 0.012];
const WAIST = 0.53;
const [THIGH, SHIN] = [Math.hypot(...minus(KNEE, HIP)), Math.hypot(...minus(ANKLE, KNEE))];
const [UPPER, FORE] = [Math.hypot(...ELBOW), Math.hypot(...minus(WRIST, ELBOW))];
/** Het blad in zijn vuist, gezien vanuit de pols. */
const LEAF_SIZE = 0.95;

function minus(a: Point, b: Point): Point {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

/** Hoe hij erbij staat. Alles is nul als hij rechtop staat met zijn armen omlaag; de vering doet de rest. */
export interface BabyPose {
  /** Zijn billen: hoger, naar achteren en naar rechts. Zijn laarsjes blijven staan. */
  high: number;
  back: number;
  aside: number;
  /** Zijn hele romp voorover, naar rechts en naar links gedraaid, en daarbovenop alleen zijn bovenlijf voorover. */
  tip: number;
  lean: number;
  twist: number;
  bend: number;
  /** Zijn hoofd: naar links, omlaag en scheef naar rechts. */
  look: number;
  nod: number;
  cock: number;
  /** De tenen omhoog, voor als hij zit. */
  toes: number;
  /** Zijn ogen dicht, en zijn mond open. */
  shut: number;
  mouth: number;
}
const STILL: Readonly<BabyPose> = { high: 0, back: 0, aside: 0, tip: 0, lean: 0, twist: 0, bend: 0, look: 0, nod: 0, cock: 0, toes: 0, shut: 0, mouth: 0 };
const KEYS = Object.keys(STILL) as (keyof BabyPose)[];
const QUICK: Partial<Record<keyof BabyPose, number>> = { shut: 32, mouth: 40, high: 15, look: 9, toes: 14 };

/** Waar een hand heen wil: vanuit zijn borst gezien, of vanaf de grond met `ground` op 1. Rechts is plus x, ook voor de linkerhand gespiegeld. */
export interface Hand { x: number; y: number; z: number; ground: number }
/** Zo hangt een arm gewoon omlaag. */
const HANGS: Readonly<Hand> = { x: SHOULDER.x + 0.045, y: SHOULDER.y - 0.21, z: -0.03, ground: 0 };

/** Een laarsje op het gras. Het blijft precies staan waar het neerkwam, tot het weer opgetild wordt. */
interface Boot { x: number; z: number; yaw: number; from: { x: number; z: number; yaw: number } | null; swing: number }
/** Een peuter loopt met zijn voeten ver uit elkaar en zet veel kleine, hoge stapjes. */
const ASIDE = 0.072;
const STEP_TIME = [0.3, 0.17] as const;
const STEP_UP = [0.045, 0.075] as const;
const LOOSE = 0.035;

/** Hieronder zitten zijn broekspijpen los van elkaar. */
const APART = 0.37;

/** Hoeveel elk gewricht aan een plek van de broek, de trui of een laarsje trekt. */
function pullsAt(x: number, y: number): readonly (readonly [bone: number, share: number])[] {
  // Alleen in het kruis rekt de stof tussen zijn benen mee.
  const soft = lerp(0.0003, 0.012, smooth(APART, APART + 0.05, y));
  const right = smooth(-soft, soft, x);
  const leg = smooth(0.465, 0.375, y);
  const shin = smooth(KNEE[1] + 0.045, KNEE[1] - 0.045, y);
  const foot = smooth(0.085, 0.045, y);
  const chest = smooth(WAIST - 0.06, WAIST + 0.07, y);
  // Elke kant heeft een eigen been.
  const each = [1 - right, right].flatMap((side, i) => [[2 + i, side * leg * (1 - shin)], [4 + i, side * leg * shin * (1 - foot)], [6 + i, side * leg * shin * foot]] as const);
  return [[0, (1 - leg) * (1 - chest)], [1, chest], ...each];
}

const limp = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
/** Dezelfde vorm, maar dan met botten erin. De punten zelf worden gedeeld. */
function withBones(shape: THREE.BufferGeometry): THREE.BufferGeometry {
  const known = limp.get(shape);
  if (known) return known;
  const { position } = shape.attributes as Record<string, THREE.BufferAttribute>;
  const count = position!.count;
  const [bones, weights] = [new Uint8Array(count * 4), new Float32Array(count * 4)];
  for (let i = 0; i < count; i++) {
    const most = [...pullsAt(position!.getX(i), position!.getY(i))].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = most.reduce((all, [, share]) => all + share, 0);
    most.forEach(([bone, share], k) => { bones[i * 4 + k] = bone; weights[i * 4 + k] = share / sum; });
  }
  const made = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(shape.attributes)) made.setAttribute(name, attribute);
  made.setIndex(shape.index);
  made.setAttribute('skinIndex', new THREE.BufferAttribute(bones, 4));
  made.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  limp.set(shape, made);
  return made;
}

interface Leg { hip: THREE.Group; knee: THREE.Group; ankle: THREE.Group }
/** Alles wat er te zien is. Wordt pas gemaakt als het rekenwerk klaar is. */
interface Shown { pelvis: THREE.Group; chest: THREE.Group; legs: [Leg, Leg]; top: ChildTop; leaf: THREE.Group; blade: THREE.Object3D }

const [A, B, C, D, E, FROM, POLE] = Array.from({ length: 7 }, () => new THREE.Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
const TURN = new THREE.Euler();
/** Zijn ellebogen wijzen naar buiten, omlaag en iets naar achteren. */
const ELBOWS = new THREE.Vector3(0.75, -0.8, 0.35);
const SHOULDERS = new THREE.Vector3(SHOULDER.x, SHOULDER.y, 0.004);
const [P, Q, R] = Array.from({ length: 3 }, () => new THREE.Quaternion()) as [THREE.Quaternion, THREE.Quaternion, THREE.Quaternion];
const DOWN = { thigh: unit(minus(KNEE, HIP)), shin: unit(minus(ANKLE, KNEE)), upper: unit(ELBOW), fore: unit(minus(WRIST, ELBOW)) };
function unit(at: Point): THREE.Vector3 {
  return new THREE.Vector3(...at).normalize();
}

/**
 * Buigt een arm of been naar een plek. `from` en `to` zijn gezien vanuit wat eromheen zit, en `parent` is hoe dat zelf gedraaid
 * is. De knie of elleboog wijst naar `pole`. Draait nooit om de lengteas, dus de stof verwringt niet.
 */
function bend(upper: THREE.Object3D, lower: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, pole: THREE.Vector3, long: readonly [number, number], rest: readonly [THREE.Vector3, THREE.Vector3], parent: THREE.Quaternion | null): void {
  const [a, b] = long;
  const way = D.copy(to).sub(from);
  const far = clamp(way.length(), Math.abs(a - b) + 0.004, a + b - 0.0015);
  way.normalize();
  const along = (a * a - b * b + far * far) / (2 * far);
  const off = Math.sqrt(Math.max(0, a * a - along * along));
  const out = E.copy(pole).addScaledVector(way, -pole.dot(way)).normalize();
  const first = A.copy(way).multiplyScalar(along).addScaledVector(out, off);
  const second = B.copy(way).multiplyScalar(far).sub(first).normalize();
  first.normalize();
  const back = R.identity();
  if (parent) back.copy(parent).invert();
  first.applyQuaternion(back);
  second.applyQuaternion(back);
  upper.quaternion.setFromUnitVectors(rest[0], first);
  second.applyQuaternion(P.copy(upper.quaternion).invert());
  lower.quaternion.setFromUnitVectors(rest[1], second);
}

/**
 * Het kindje van Petryk, met benen die echt lopen. Zet `x`, `z`, `yaw`, `pose` en de handen, en roep `show` aan. Wat hij doet,
 * staat ergens anders: in de lobby in `hens/petrykChase.ts`, en in een ronde in `petrykChild.ts`.
 */
export class Baby {
  readonly root = new THREE.Group();
  readonly pose: BabyPose = { ...STILL };
  readonly now: BabyPose = { ...STILL };
  private readonly rush: BabyPose = { ...STILL };
  /** De linkerhand en de rechterhand. In de rechter zit het blad. */
  readonly hands: [Hand, Hand] = [{ ...HANGS }, { ...HANGS }];
  private readonly held = [0, 1].map(() => [new Spring(17, 0.72), new Spring(17, 0.72), new Spring(17, 0.72), new Spring(14, 1)] as const);
  /** Hoe het blad uit zijn vuist steekt: 0 recht vooruit in het verlengde van zijn arm, 1 rechtop. En op zijn kant, om tussen tralies door te passen. */
  rise = 0.35;
  edge = 0;
  /** Hoe ver hij zijn rechterhand naar voren draait om te zwaaien. */
  palm = 0;
  private readonly leafRise = new Spring(12, 0.45);
  private readonly leafEdge = new Spring(12, 0.8);
  private readonly flop = new Spring(11, 0.22);
  private readonly swing = new Spring(9, 0.25);
  x = 0;
  z = 0;
  yaw = 0;
  floor = 0;
  /** Zo hoog is hij in de lucht, als hij springt. */
  air = 0;
  speed = 0;
  /** Een laarsje dat in dit beeld neerkwam. */
  landed = false;
  readonly boots: [Boot, Boot] = [{ x: 0, z: 0, yaw: 0, from: null, swing: 0 }, { x: 0, z: 0, yaw: 0, from: null, swing: 0 }];
  /** Staat uit als hij zit: dan verzet hij zijn voeten niet. */
  walks = true;
  private vx = 0;
  private vz = 0;
  private last: { x: number; z: number; yaw: number } | null = null;
  private sway = 0;
  private bob = 0;
  private time = 0;
  private readonly shadow: THREE.Mesh;
  private readonly body = new THREE.Group();
  private shown: Shown | null = null;

  /** In een ronde heeft hij geen blad: daar roept hij erom. */
  constructor(private readonly hasLeaf = true) {
    this.root.name = 'kindje van Petryk';
    this.shadow = groundShadow(new THREE.PlaneGeometry(0.75, 0.75).rotateX(-Math.PI / 2), groundShadowMaterial(0.5));
    this.shadow.position.y = 0.012;
    this.root.add(this.shadow);
  }

  /** Rekent hooguit zoveel milliseconden door aan zijn vormen. True als hij klaar is. */
  grow(most: number): boolean {
    if (this.shown) return true;
    const start = performance.now();
    while (performance.now() - start < most) {
      const next = childParts.find(({ isMade }) => !isMade);
      if (!next) {
        this.dress();
        return true;
      }
      next.advance();
    }
    return false;
  }

  /** Trekt hem alles aan. Wat `grow` nog niet uitgerekend had, komt nu in één keer. */
  dress(): void {
    const { body } = this;
    const pelvis = joint(body, 0, HIP[1], 0);
    const chest = joint(pelvis, 0, WAIST - HIP[1], 0);
    const legs = [-1, 1].map((side): Leg => {
      const hip = joint(pelvis, HIP[0] * side, 0, HIP[2]);
      const knee = joint(hip, 0, KNEE[1] - HIP[1], KNEE[2] - HIP[2]);
      return { hip, knee, ankle: joint(knee, (ANKLE[0] - KNEE[0]) * side, ANKLE[1] - KNEE[1], ANKLE[2] - KNEE[2]) };
    }) as [Leg, Leg];
    const joints = [pelvis, chest, ...legs.map(({ hip }) => hip), ...legs.map(({ knee }) => knee), ...legs.map(({ ankle }) => ankle)];
    const skeleton = skeletonOf(body, joints, []);
    const meshes = hang(body, (isFine) => bodyClothes(isFine).map(({ shape, material }): Garment => ({ shape: withBones(shape), material })), skeleton);
    // Anders meet Three.js hem één keer op, en verdwijnt hij aan de rand van het beeld zodra hij gaat zitten.
    for (const mesh of meshes as THREE.SkinnedMesh[]) mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0.1), 0.95);
    // Zijn hoofd en armen zijn getekend vanaf de grond, maar bewegen met zijn borst mee.
    const top = headAndArms(joint(chest, 0, -WAIST, 0));
    top.head.rotation.order = 'YXZ';
    const leaf = joint(top.arms[1].wrist, -0.004, -0.052, -0.02);
    const blade = new THREE.Group();
    const lettuce = createLeaf();
    lettuce.scale.setScalar(LEAF_SIZE);
    lettuce.position.y = -0.028;
    blade.add(lettuce);
    if (this.hasLeaf) leaf.add(blade);
    // Pas nu, want zijn botten zijn opgemeten terwijl hij nog op nul stond.
    this.root.add(body);
    this.shown = { pelvis, chest, legs, top, leaf, blade };
  }

  /** Terug naar gewoon staan. Daarna vul je in wat er nu anders is. */
  rest(): BabyPose {
    this.hands.forEach((hand) => Object.assign(hand, HANGS));
    [this.rise, this.edge, this.palm, this.walks] = [0.35, 0, 0, true];
    return Object.assign(this.pose, STILL);
  }

  /** Brengt een hand ergens heen. `share` is hoeveel ervan. */
  hand(side: 0 | 1, x: number, y: number, z: number, share = 1): void {
    const hand = this.hands[side];
    Object.assign(hand, { x: lerp(hand.x, x, share), y: lerp(hand.y, y, share), z: lerp(hand.z, z, share) });
  }

  /** Roept met zijn hele lijf. Geeft terug hoe hard, `since` seconden na het begin van de opname. */
  shout(since: number): number {
    const { pose } = this;
    const loud = shoutAt(since);
    pose.mouth = loud > 0.12 ? 0.35 + loud * 0.75 : 0.05;
    pose.nod -= 0.2 * loud;
    pose.bend -= 0.09 * loud;
    pose.shut = 0.45 * smooth(0.5, 1, loud);
    return loud;
  }

  kick(key: keyof BabyPose, speed: number): void {
    this.rush[key] += speed;
  }

  /** Zwiept met het blad. */
  shake(speed: number): void {
    this.flop.speed += speed;
  }

  /** Meteen in deze houding, met beide laarsjes naast elkaar. */
  snap(): void {
    Object.assign(this.now, this.pose);
    Object.assign(this.rush, STILL);
    this.hands.forEach(({ x, y, z, ground }, i) => [x, y, z, ground].forEach((value, k) => this.held[i]![k]!.put(value)));
    this.leafRise.put(this.rise);
    this.leafEdge.put(this.edge);
    this.plant();
  }

  private plant(): void {
    this.last = { x: this.x, z: this.z, yaw: this.yaw };
    [this.vx, this.vz, this.speed, this.sway, this.bob] = [0, 0, 0, 0, 0];
    this.boots.forEach((boot, i) => Object.assign(boot, this.home(i), { yaw: this.yaw, from: null, swing: 0 }));
  }

  private home(i: number): Spot {
    const side = i ? ASIDE : -ASIDE;
    return { x: this.x + Math.cos(this.yaw) * side, z: this.z - Math.sin(this.yaw) * side };
  }

  /** Tilt om de beurt een laarsje op en zet het neer waar hij het straks nodig heeft. Wat staat, staat. */
  private walk(dt: number): void {
    const last = this.last;
    if (!last || Math.hypot(this.x - last.x, this.z - last.z) > 0.3) return this.plant();
    this.landed = false;
    if (dt <= 0) return;
    const follow = 1 - Math.exp(-dt * 22);
    this.vx += ((this.x - last.x) / dt - this.vx) * follow;
    this.vz += ((this.z - last.z) / dt - this.vz) * follow;
    Object.assign(last, { x: this.x, z: this.z, yaw: this.yaw });
    this.speed = Math.hypot(this.vx, this.vz);
    const fast = clamp((this.speed - 0.1) / 0.75);
    const time = lerp(STEP_TIME[0], STEP_TIME[1], fast);
    const { boots } = this;
    if (this.air > 0.005) {
      boots.forEach((boot, i) => Object.assign(boot, this.home(i), { yaw: this.yaw, from: null, swing: 0 }));
      return;
    }
    if (this.walks && !boots.some(({ from }) => from)) {
      // Wie het verst van zijn plek staat, is aan de beurt.
      const gaps = boots.map((boot, i) => {
        const home = this.home(i);
        return Math.hypot(home.x + this.vx * time - boot.x, home.z + this.vz * time - boot.z) + Math.abs(wrapAngle(boot.yaw - this.yaw)) * 0.09;
      });
      const next = gaps[0]! > gaps[1]! ? 0 : 1;
      if (gaps[next]! > LOOSE) {
        const { x, z, yaw } = boots[next]!;
        Object.assign(boots[next]!, { from: { x, z, yaw }, swing: 0 });
      }
    }
    for (const [i, boot] of boots.entries()) {
      if (!boot.from) continue;
      boot.swing = Math.min(1, boot.swing + dt / time);
      const home = this.home(i);
      // Zover voor hem uit komt het neer, dat het halverwege de volgende stap recht onder hem staat.
      const ahead = (1 - boot.swing) * time + time * 0.55;
      const t = smooth(0, 1, boot.swing);
      boot.x = lerp(boot.from.x, home.x + this.vx * ahead, t);
      boot.z = lerp(boot.from.z, home.z + this.vz * ahead, t);
      boot.yaw = boot.from.yaw + wrapAngle(this.yaw - boot.from.yaw) * t;
      if (boot.swing >= 1) {
        boot.from = null;
        this.landed = true;
      }
    }
    // Hij gooit zijn hele lijf boven het been waar hij op staat.
    const [left, right] = boots;
    const stands = left.from ? 1 : right.from ? -1 : 0;
    const smoothly = 1 - Math.exp(-dt * 13);
    this.sway += (stands * (0.4 + 0.6 * fast) - this.sway) * smoothly;
    const swinging = left.from ? left.swing : right.from ? right.swing : 0;
    this.bob += (Math.sin(swinging * Math.PI) * (0.3 + 0.7 * fast) - this.bob) * smoothly;
  }

  /** Waar een punt van het blad nu in de wereld is: 0 is de steel, 1 de top. */
  leafAt(along: number, into: THREE.Vector3): THREE.Vector3 | null {
    if (!this.shown) return null;
    this.root.updateWorldMatrix(true, true);
    return this.shown.blade.localToWorld(into.set(0, along * 0.24 * LEAF_SIZE - 0.028, 0));
  }

  /** Zet alles op zijn plek voor dit beeld. */
  show(dt: number): void {
    const { pose, now, rush, root } = this;
    this.time += dt;
    const steps = Math.max(1, Math.ceil(dt / 0.008));
    for (const key of KEYS) {
      const quick = QUICK[key] ?? 12;
      for (let i = 0; i < steps; i++) {
        rush[key] += ((pose[key] - now[key]) * quick * quick - 2 * 0.74 * quick * rush[key]) * (dt / steps);
        now[key] += rush[key] * (dt / steps);
      }
    }
    this.walk(dt);
    root.position.set(this.x, this.floor, this.z);
    root.rotation.y = this.yaw;
    const { shown } = this;
    if (!shown) return;
    const { pelvis, chest, legs, top: { head, jaw, lids, arms }, leaf, blade } = shown;
    const { sway, bob, body } = this;
    body.position.y = this.air;

    const going = clamp(this.speed / 0.3);
    pelvis.position.set(now.aside + sway * 0.026, HIP[1] + now.high - 0.012 * going + bob * 0.012, now.back);
    pelvis.rotation.set(-now.tip - this.speed * 0.1, now.twist + sway * 0.1, -now.lean - sway * 0.11);
    chest.rotation.set(-now.bend, -sway * 0.13, sway * 0.05 + now.lean * 0.3);
    head.rotation.set(-now.nod + (now.tip + now.bend) * 0.25, now.look, -now.cock + sway * 0.07);

    // De benen: van zijn heup naar het laarsje dat op het gras staat.
    const [sin, cos] = [Math.sin(this.yaw), Math.cos(this.yaw)];
    legs.forEach(({ hip, knee, ankle }, i) => {
      const boot = this.boots[i]!;
      const [dx, dz] = [boot.x - this.x, boot.z - this.z];
      const up = boot.from ? Math.sin(boot.swing * Math.PI) : 0;
      const fast = clamp(this.speed / 0.8);
      const from = FROM.copy(hip.position).applyQuaternion(pelvis.quaternion).add(pelvis.position);
      const lift = up * lerp(STEP_UP[0], STEP_UP[1], fast);
      const turn = wrapAngle(boot.yaw - this.yaw);
      // Zit hij, dan rust zijn hiel op het gras en wijzen zijn tenen omhoog.
      const to = C.set(cos * dx - sin * dz, ANKLE[1] + lift, sin * dx + cos * dz + ANKLE[2]);
      const side = i ? 1 : -1;
      const pole = POLE.set(side * (0.12 + now.toes * 0.5), 0.45, -1);
      bend(hip, knee, from, to, pole, [THIGH, SHIN], [DOWN.thigh, DOWN.shin], pelvis.quaternion);
      // De voet zelf staat plat, wat het been ook doet.
      Q.copy(pelvis.quaternion).multiply(hip.quaternion).multiply(knee.quaternion).invert();
      ankle.quaternion.copy(Q).multiply(P.setFromEuler(TURN.set(now.toes * 1.15 - up * 0.22 * (boot.swing < 0.5 ? 1 : -0.6), turn - side * (0.12 + now.toes * 0.25), 0, 'YXZ')));
    });

    // De armen: vanuit zijn borst gezien, of met de hand op het gras.
    arms.forEach(({ shoulder, elbow, wrist }, i) => {
      const side = i ? 1 : -1;
      const spring = this.held[i]!;
      const hand = this.hands[i]!;
      const [x, y, z, ground] = [spring[0].update(hand.x, dt), spring[1].update(hand.y, dt), spring[2].update(hand.z, dt), spring[3].update(hand.ground, dt)];
      const to = C.set(x, y, z);
      if (ground > 0.001) {
        // Van het gras naar zijn borst: terug door de heupen en het middel.
        const low = B.set(x * side, y - this.air, z).sub(pelvis.position).applyQuaternion(P.copy(pelvis.quaternion).invert());
        low.y -= WAIST - HIP[1];
        low.applyQuaternion(P.copy(chest.quaternion).invert());
        low.y += WAIST;
        low.x *= side;
        to.lerp(low, clamp(ground));
      }
      bend(shoulder, elbow, SHOULDERS, to, ELBOWS, [UPPER, FORE], [DOWN.upper, DOWN.fore], null);
      wrist.rotation.set(0, i ? lerp(this.hasLeaf ? 0.05 : 0.35, Math.PI / 2, this.palm) : 0.35, 0);
    });

    // Het blad is slap: het blijft achter bij wat zijn hand doet.
    this.leafRise.update(this.rise, dt);
    this.leafEdge.update(this.edge, dt);
    this.flop.update(-this.held[1]![1].speed * 0.35 - bob * 0.12, dt);
    this.swing.update(-this.held[1]![0].speed * 0.4 + sway * 0.12, dt);
    leaf.rotation.set(-Math.PI + this.leafRise.now * 1.35, 0, 0);
    blade.rotation.set(this.flop.now, this.leafEdge.now * (Math.PI / 2), this.swing.now);

    jaw.rotation.x = SHUT * (1 - lerp(0.26, 1, clamp(now.mouth)));
    const since = (this.time * 0.29 + Math.sin(this.time * 0.11) * 0.3 + 0.3) % 1;
    const shut = Math.max(clamp(now.shut), 1 - Math.abs(since - 0.03) / 0.025, 0);
    lids.rotation.x = -BLINK * shut;
    lids.scale.set(1, 1 + 0.1 * shut, 1 + 0.1 * shut);
    this.shadow.position.set(now.aside, 0.012, now.back * 0.6);
  }
}
