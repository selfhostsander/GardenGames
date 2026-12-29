import * as THREE from 'three';
import { PLAN, henShape, type HenPlumage } from '../animals/chicken';
import { Bird, JOINT } from '../animals/bird';
import { clamp, lerp, type V3 } from '../animals/flesh';
import { groundShadow, groundShadowMaterial } from '../groundShadow';
import { Gait, type Two } from './gait';

/**
 * De houding van een kip. Alles is nul als ze gewoon staat. Een kip vult hier in wat ze wil; `HenRig` beweegt er met een
 * lichte vering naartoe, dus houdingen lopen vanzelf in elkaar over. Hoeken zijn in radialen, afstanden in meters.
 */
export interface HenPose {
  /** Het lijf boven de poten: omhoog, naar voren en naar rechts. De voeten blijven staan. */
  lift: number;
  ahead: number;
  aside: number;
  /** Voorover (positief), naar links kijken en naar rechts overhellen. */
  bow: number;
  twist: number;
  lean: number;
  /** Opgezette veren (1 is een bol) en ingedrukt bij het neerkomen (1 is plat). */
  puff: number;
  squash: number;
  /** De kop: naar links kijken, omlaag, schuin naar rechts, en naar voren. */
  look: number;
  nod: number;
  cock: number;
  push: number;
  /** De staart omhoog en naar links. */
  tail: number;
  wag: number;
  /** De vleugels: hoe ver open (samen, van 0 tot 1), en per vleugel hoe hoog en hoe ver naar voren. Links is `L`. */
  open: number;
  flapL: number;
  flapR: number;
  reachL: number;
  reachR: number;
  /** De poten: een voet optillen, naar voren of opzij zetten, en allebei intrekken (0 tot 1). Komt bovenop het lopen. */
  liftL: number;
  liftR: number;
  kickL: number;
  kickR: number;
  tuck: number;
}

export type PoseKey = keyof HenPose;

export const STANDING: Readonly<HenPose> = {
  lift: 0, ahead: 0, aside: 0, bow: 0, twist: 0, lean: 0, puff: 0, squash: 0, look: 0, nod: 0, cock: 0, push: 0, tail: 0, wag: 0,
  open: 0, flapL: 0, flapR: 0, reachL: 0, reachR: 0, liftL: 0, liftR: 0, kickL: 0, kickR: 0, tuck: 0,
};
const KEYS = Object.keys(STANDING) as PoseKey[];

/** Hoe snel elk deel volgt. Vleugels en poten zijn vlugger dan het lijf. */
const QUICK: Partial<Record<PoseKey, number>> = {
  lift: 24, squash: 26, look: 15, nod: 24, push: 34, open: 26, flapL: 42, flapR: 42, reachL: 30, reachR: 30, liftL: 32, liftR: 32, kickL: 32, kickR: 32, tuck: 26, wag: 26,
};
const USUAL = 17;
/** Iets onder 1, dus een beweging schiet een klein beetje door. */
const DAMPING = 0.78;

/** Waar je iets aan vast kunt maken. `wingL` en `wingR` gaan mee met de vleugel; gebruik `hold` voor iets in de hand. */
export type Anchor = 'body' | 'neck' | 'nape' | 'head' | 'tail' | 'wingL' | 'wingR' | 'legL' | 'legR' | 'footL' | 'footR';

/** De pols van een dichte en van een open vleugel, voor de rechterkant. */
const WRIST = { shut: [0.112, 0.236, -0.088], open: [0.238, 0.3, -0.05] } as const;
/** Het punt waar ze omheen draait bij een salto of als ze omvalt: midden in haar lijf. */
export const MIDDLE = 0.23;

let shade: { plane: THREE.PlaneGeometry; material: THREE.MeshBasicMaterial } | null = null;

/** Het skelet van een kip uit de kooien. Heeft geen eigen wil: zet `x`, `y`, `z`, `yaw` en `pose`, en roep `show` aan. */
export class HenRig extends Bird {
  /** Dit komt in de tuin te staan. */
  readonly stand = new THREE.Group();
  private readonly pivot = new THREE.Group();
  readonly gait = new Gait();
  /** Wat ze wil. Blijft staan tot je iets anders invult; `rest` zet alles terug. */
  readonly pose: HenPose = { ...STANDING };
  /** Hoe ze er nu bij staat, en hoe snel dat verandert. */
  readonly now: HenPose = { ...STANDING };
  private readonly rush: HenPose = { ...STANDING };
  x = 0;
  z = 0;
  /** Hoogte van de vloer onder haar, en hoe ver ze daar nu boven zit. */
  floor = 0;
  air = 0;
  yaw = 0;
  /** Draait de hele kip om haar midden: voorover, naar rechts omrollen, en om haar as. Zonder vering, dus voor salto's en vallen. */
  tip = 0;
  roll = 0;
  whirl = 0;
  /** Staan de voeten op de grond? Uit voor wie op haar kop staat, zit of rijdt. */
  walks = true;
  private readonly held: { group: THREE.Group; i: number }[] = [];
  private readonly shadowOnGrass: THREE.Mesh;
  private time = Math.random() * 10;

  constructor(plumage: HenPlumage, readonly size = 1) {
    super(0.4, 0.55, PLAN, henShape(plumage));
    // De schaduw van een gewoon dier kantelt mee. Deze kip maakt salto's, dus zij heeft een eigen.
    this.ride(true);
    shade ??= { plane: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material: groundShadowMaterial(0.45) };
    this.shadowOnGrass = groundShadow(shade.plane, shade.material);
    this.stand.rotation.order = this.pivot.rotation.order = 'YXZ';
    this.stand.scale.setScalar(size);
    this.pivot.position.y = MIDDLE;
    this.root.position.y = -MIDDLE;
    this.pivot.add(this.root);
    this.stand.add(this.shadowOnGrass, this.pivot);
  }

  /** De eigen schaduwvlek. Uit voor wie in een auto of doos zit: die heeft er zelf een. */
  set shadowed(on: boolean) {
    this.shadowOnGrass.visible = on;
  }

  /** Terug naar gewoon staan. Daarna vul je in wat er nu anders is. */
  rest(): HenPose {
    return Object.assign(this.pose, STANDING);
  }

  /** Geeft een deel een duw, bijvoorbeeld bij een klap of als ze neerkomt. Het veert vanzelf terug. */
  kick(key: PoseKey, speed: number): void {
    this.rush[key] += speed;
  }

  /** Zonder overgang in de gevraagde houding, voor wie er al staat als je binnenkomt. */
  snap(): void {
    Object.assign(this.now, this.pose);
    Object.assign(this.rush, STANDING);
    this.gait.plant(this.x, this.z, this.yaw);
  }

  /**
   * Trekt haar iets aan. Teken het om een kip die stilstaat: voeten op nul, snavel naar min z, op ware grootte. De plekken
   * van haar gewrichten staan in `PLAN` in chicken.ts.
   */
  wear<T extends THREE.Object3D>(anchor: Anchor, object: T): T {
    const [part, [x, y, z]] = this.anchor(anchor);
    const group = new THREE.Group();
    group.position.set(-x, -y, -z);
    group.add(object);
    part.add(group);
    return object;
  }

  /** Geeft haar iets in haar vleugel. De oorsprong van het voorwerp zit in de pols, en schuift mee als de vleugel opengaat. */
  hold<T extends THREE.Object3D>(side: 'L' | 'R', object: T): T {
    const i = side === 'R' ? 1 : 0;
    const group = new THREE.Group();
    group.add(object);
    this.wings[i]!.add(group);
    this.held.push({ group, i });
    return object;
  }

  private anchor(anchor: Anchor): [THREE.Object3D, V3] {
    const { plan } = this;
    const left = ([x, y, z]: V3): V3 => [-x, y, z];
    switch (anchor) {
      case 'body': return [this.body, plan.body];
      case 'neck': return [this.neck, plan.neck];
      case 'nape': return [this.nape, plan.nape];
      case 'head': return [this.head, plan.head];
      case 'tail': return [this.tail, plan.tail];
      case 'wingL': return [this.wings[0]!, left(plan.shoulder)];
      case 'wingR': return [this.wings[1]!, plan.shoulder];
      case 'legL': return [this.legs[0]!, left(plan.hip)];
      case 'legR': return [this.legs[1]!, plan.hip];
      case 'footL': return [this.feet[0]!, left(plan.ankle)];
      case 'footR': return [this.feet[1]!, plan.ankle];
    }
  }

  /** Waar een deel van haar nu in de wereld is, voor iets dat ze loslaat of om naar te kijken. */
  worldOf(anchor: Anchor, at: V3): THREE.Vector3 {
    const [part, rest] = this.anchor(anchor);
    this.stand.updateWorldMatrix(true, true);
    return part.localToWorld(new THREE.Vector3(at[0] - rest[0], at[1] - rest[1], at[2] - rest[2]));
  }

  protected animate(): void {}

  /** Zet alles op zijn plek voor dit beeld. */
  show(dt: number): void {
    const { pose, now, rush, body, neck, tail, gait, size } = this;
    this.time += dt;
    const steps = Math.max(1, Math.ceil(dt / 0.008));
    for (const key of KEYS) {
      const quick = QUICK[key] ?? USUAL;
      for (let i = 0; i < steps; i++) {
        rush[key] += ((pose[key] - now[key]) * quick * quick - 2 * DAMPING * quick * rush[key]) * (dt / steps);
        now[key] += rush[key] * (dt / steps);
      }
    }
    const { stand, pivot } = this;
    stand.position.set(this.x, this.floor + this.air, this.z);
    stand.rotation.y = this.yaw;
    pivot.rotation.set(-this.tip, this.whirl, -this.roll);

    // De maten van het lopen horen bij een kip van ware grootte.
    const feet = gait.update(this.x / size, this.z / size, this.yaw, dt, this.walks && this.air < 0.005);
    const breath = Math.sin(this.time * 2.6) * 0.0016;
    body.position.set(PLAN.body[0] + now.aside, PLAN.body[1] + now.lift + gait.bob + breath - now.squash * 0.05, PLAN.body[2] - now.ahead);
    body.rotation.set(-now.bow, now.twist, -now.lean - gait.roll);
    const swell = 1 + now.puff * 0.1 + breath * 1.5;
    body.scale.set(swell + now.squash * 0.1, swell - now.squash * 0.16, swell + now.squash * 0.06);
    // De kop blijft recht als het lijf wiebelt.
    neck.rotation.set(-now.nod, now.look, -now.cock + gait.roll * 0.7);
    this.curlNeck(lerp(0.34, 0.5, clamp(now.nod)));
    this.pushHead(now.push + gait.push);
    tail.rotation.set(-now.tail - gait.push * 0.8, now.wag, 0);

    const open = clamp(now.open);
    this.spread(open, 0);
    ([[now.flapL, now.reachL], [now.flapR, now.reachR]] as const).forEach(([flap, reach], i) => {
      const side = i ? 1 : -1;
      this.wings[i]!.rotation.set(0, side * reach, side * flap);
    });
    for (const { group, i } of this.held) {
      const side = i ? 1 : -1;
      const [shoulderX, shoulderY, shoulderZ] = PLAN.shoulder;
      const at = WRIST.shut.map((from, k) => lerp(from, WRIST.open[k]!, open)) as unknown as V3;
      group.position.set((at[0] - shoulderX) * side, at[1] - shoulderY, at[2] - shoulderZ);
    }

    const flying = clamp(this.air / 0.05);
    ([[now.liftL, now.kickL], [now.liftR, now.kickR]] as const).forEach(([up, kick], i) => {
      const foot = feet[i]!;
      const tuck = Math.max(now.tuck, flying * 0.55);
      this.step(i, foot.forward + kick + tuck * 0.03, foot.lift + up + tuck * 0.06, foot.droop + up * 6 + tuck * 0.7, foot.aside);
    });
    this.blink({ time: this.time } as Parameters<Bird['blink']>[0]);

    this.shadowOnGrass.position.y = 0.006 - this.air / size;
    const shadow = Math.max(0.05, 1 - this.air * 0.8);
    this.shadowOnGrass.scale.set(0.4 * shadow, 1, 0.55 * shadow);
  }
}

export { JOINT, PLAN };
export type { Two };
