import * as THREE from 'three';
import { layout } from '../maps/layout';
import { garden } from '../maps/garden';
import type { AnimalModel, AnimalPose } from './animals/animal';
import { soakAnimal } from './animals/soaked';
import type { BowlGlow } from './bowlGlow';
import { limb } from './foliage';
import { HoseRope, HOSE_RADIUS, TAP_SIZE } from './hoseRope';
import { craft, lathe } from './joinery';
import { markLoose } from './loose';
import { drum } from './metric';
import { quality } from './quality';
import { rainShake, type RainCoat } from './rainCoat';
import { plain, surface } from './surface';
import { seededRandom } from './textures';
import { WaterDrops, WaterStream, type StreamPoint } from './waterDrops';
import { WetGround } from './wetGround';
import { GRAVITY, STEP } from '../sim/pigeon';
import { LONGEST_FLIGHT, drift, type Parcel, type Spray } from '../sim/hose';
import { WET_TIME, shakeOff, soaked } from '../sim/wet';

/** Per kwaliteit: hoeveel druppels er tegelijk kunnen zijn, en hoeveel er per seconde uit de slang en de nevel komen. */
const WATER = {
  laag: { most: 300, jet: 130, mist: 5, splash: 2 },
  middel: { most: 650, jet: 240, mist: 14, splash: 4 },
  hoog: { most: 1000, jet: 340, mist: 20, splash: 6 },
} as const;
/** Zo lang blijft de straal heel, in seconden. Daarna zijn het druppels. */
const WHOLE = 0.85;
/** Hoe snel een dier dat geraakt is er nat uit gaat zien. Hoger is sneller. */
const SOAK_SPEED = 9;
/** Zoveel keer per seconde schudt een dier heen en weer, en zo ver, in radialen. */
const [SHAKES, SHAKE_ANGLE] = [8.5, 0.15];

/** Hoe nat een dier er bij het vorige beeld uitzag. */
interface Coat { left: number; amount: number; owed: number; turn: number }

/** Een kraan van messing: een flens op de muur, een kromme buis en een tuit. Zonder hendel, want die draait. */
function brassTap(glow: BowlGlow): { root: THREE.Group; handle: THREE.Group } {
  const { x, z, height } = layout.tap;
  const { root, add } = craft('kraan');
  const sides = quality().tier === 'laag' ? 10 : 20;
  const brass = glow.paint('tap', 'zink', { tint: '#f0b63f', rough: 0.75 });
  const v = (up: number, out: number) => new THREE.Vector3(x, height + up, z + out);
  add(drum(0.034, 0.036, 0.012, sides).rotateX(Math.PI / 2), brass, x, height, z + 0.006);
  add(limb([v(0, 0.004), v(0, 0.05), v(0, 0.085), v(-0.008, 0.106), v(-0.03, 0.115), v(-0.07, 0.115)], (i) => [0.013, 0.013, 0.014, 0.014, 0.0125, 0.0125][i]!, sides, brass), brass);
  add(drum(0.019, 0.019, 0.03, 6), brass, x, height + 0.012, z + 0.062);
  add(drum(0.0165, 0.018, 0.028, sides), surface('zink'), x, height - 0.089, z + 0.115);
  // De buis komt langs de muur omhoog uit de grond.
  add(limb([v(-height + 0.01, 0.018), v(-0.05, 0.018), v(-0.012, 0.014), v(0, 0.006)], () => 0.0085, sides, surface('zink')), surface('zink'));

  const turning = craft('hendel van de kraan');
  const red = plain('#a8281e', 0.42);
  turning.add(drum(0.005, 0.005, 0.036, 8), brass, 0, 0.012);
  turning.add(new THREE.TorusGeometry(0.029, 0.0052, 7, sides + 6).rotateX(Math.PI / 2), red, 0, 0.032);
  for (const angle of [0, Math.PI / 2]) turning.add(drum(0.0038, 0.0038, 0.056, 6).rotateX(Math.PI / 2).rotateY(angle), red, 0, 0.032);
  turning.root.position.set(x, height + 0.026, z + 0.062);
  root.add(turning.root);
  // Groter vanaf de plek waar hij aan de muur zit.
  root.scale.setScalar(TAP_SIZE);
  root.position.set(x, height, z).multiplyScalar(1 - TAP_SIZE);
  return { root, handle: turning.root };
}

/** De kraan en de tuinslang in de lobbytuin, het water, het natte gras en de natte dieren. Alleen beeld. */
export class HoseView {
  /** Hoort bij de tuin: de kraan en de slang. */
  readonly root = new THREE.Group();
  /** Het water zelf. Ook van een dier dat zich elders droog schudt. */
  readonly water = new THREE.Group();
  private readonly rope: HoseRope;
  private readonly handle: THREE.Group;
  private readonly mouth: THREE.Group;
  private readonly stream: WaterStream;
  private readonly drops: WaterDrops;
  private readonly ground = new WetGround();
  private readonly amounts = WATER[quality().tier];
  private readonly random = seededRandom(4021);
  private readonly coats = new WeakMap<AnimalModel, Coat>();
  private readonly tip = new THREE.Vector3();
  private readonly toward = new THREE.Vector3(0, 0, 1);
  /** De straal die er bij het vorige beeld was, en tot welk moment zijn druppels er al zijn. */
  private last: Spray | null = null;
  private sent = 0;
  private landed = 0;
  private open = 0;
  private time = 0;

  constructor(glow: BowlGlow) {
    const { tier } = quality();
    const { root, handle } = brassTap(glow);
    this.handle = handle;
    this.rope = new HoseRope(garden, plain('#ffffff', 0.42, 0, { vertexColors: true, patches: 0.08 }), { laag: 1, middel: 2, hoog: 3 }[tier], tier === 'laag' ? 6 : 10);
    // Het koperen spuitstuk op het eind.
    const mouth = craft('spuitstuk');
    mouth.add(lathe([[0, -0.05], [0.0145, -0.05], [0.0155, -0.047], [0.0155, -0.018], [0.013, -0.014], [0.0115, 0.012], [0.0085, 0.034], [0.0095, 0.037], [0.0095, 0.043], [0.006, 0.044], [0.0055, 0.02]], tier === 'laag' ? 8 : 18).rotateX(Math.PI / 2), surface('zink', { tint: '#f0b63f', rough: 0.75 }));
    this.mouth = mouth.root;
    this.mouth.scale.setScalar(HOSE_RADIUS / 0.0115);
    this.root.add(root, markLoose(this.rope.mesh, 'hose'), this.mouth);
    this.mouth.traverse((part) => markLoose(part, 'hose'));
    this.drops = new WaterDrops(this.amounts.most);
    this.stream = new WaterStream(tier === 'laag' ? 16 : 34);
    this.water.add(this.drops.mesh, this.stream.mesh);
    this.water.name = 'water uit de tuinslang';
    this.placeMouth();
  }

  /** Bij elk beeld, ook als er niets spuit. `ahead` is hoeveel seconden dit beeld voorbij de laatste stap ligt. */
  update(spray: Spray | null, ahead: number, dt: number, calm: boolean): void {
    this.time += dt;
    const now = spray ? spray.time + ahead : 0;
    if (spray !== this.last) {
      this.last = spray;
      // Wie halverwege binnenkomt, begint bij wat er nu in de lucht hangt.
      this.sent = Math.max(0, now - LONGEST_FLIGHT);
      this.landed = this.sent;
    }
    const power = spray?.pressure(now) ?? 0;
    this.open += (Number(spray !== null && now < spray.until - 0.2) - this.open) * Math.min(1, dt * 9);
    this.handle.rotation.y = this.open * 4.4;
    if (spray && power > 0) {
      const { x, y, z } = spray.nozzle(now);
      const parcel = spray.parcel(Math.floor(now / STEP));
      if (parcel) this.toward.lerp(new THREE.Vector3(parcel.vx, parcel.vy, parcel.vz).normalize(), Math.min(1, dt * 30)).normalize();
      this.rope.update(this.tip.set(x, y, z), this.toward, power, dt);
    } else this.rope.update(null, this.toward, 0, dt);
    this.placeMouth();
    if (spray) {
      this.pour(spray, now, calm);
      this.wetGrass(spray, now);
    }
    this.stream.show(spray ? this.streamOf(spray, now) : []);
    this.ground.update(dt);
    this.drops.update(dt);
  }

  /** Voor een andere tuin, of na een ronde: alles is weer droog. */
  clear(): void {
    this.ground.clear();
    this.drops.clear();
    this.last = null;
  }

  private placeMouth(): void {
    const toward = new THREE.Vector3();
    this.rope.tip(this.mouth.position, toward);
    this.mouth.position.y += HOSE_RADIUS * 0.3;
    this.mouth.lookAt(toward.add(this.mouth.position));
  }

  /** Het water dat op dit moment uit de slang kwam, tussen twee stappen in. */
  private between(spray: Spray, born: number): Parcel | null {
    const at = born / STEP;
    const [a, b] = [spray.parcel(Math.floor(at)), spray.parcel(Math.floor(at) + 1)];
    if (!a || !b) return a;
    const mix = (from: number, to: number) => from + (to - from) * (at - Math.floor(at));
    return {
      x: mix(a.x, b.x), y: mix(a.y, b.y), z: mix(a.z, b.z), vx: mix(a.vx, b.vx), vy: mix(a.vy, b.vy), vz: mix(a.vz, b.vz),
      life: Math.min(a.life, b.life), onGrass: a.onGrass && b.onGrass,
    };
  }

  private streamOf(spray: Spray, now: number): StreamPoint[] {
    const points: StreamPoint[] = [];
    const count = quality().tier === 'laag' ? 15 : 33;
    for (let i = 0; i <= count; i++) {
      const age = (i / count) * WHOLE;
      const parcel = now - age < 0 ? null : this.between(spray, now - age);
      if (!parcel || age > parcel.life) break;
      const share = age / WHOLE;
      const at = drift(parcel, { x: parcel.vx, y: parcel.vy, z: parcel.vz }, age);
      points.push({ ...at, born: now - age, wide: 0.018 + share ** 0.8 * 0.085, cover: (1 - share ** 2.2) * spray.pressure(now - age) ** 0.5 });
    }
    // Waar de slang zwiept, maakt het water een scherpe knik. Die ronden we af, en in een te krappe bocht valt het uit elkaar.
    for (let i = points.length - 2; i > 0; i--) {
      const [a, b, c] = [points[i - 1]!, points[i]!, points[i + 1]!];
      const [ax, ay, az, cx, cy, cz] = [b.x - a.x, b.y - a.y, b.z - a.z, c.x - b.x, c.y - b.y, c.z - b.z];
      const [one, two] = [Math.hypot(ax, ay, az) || 1e-6, Math.hypot(cx, cy, cz) || 1e-6];
      const bend = Math.acos(Math.max(-1, Math.min(1, (ax * cx + ay * cy + az * cz) / one / two))) / (one + two);
      b.cover /= 1 + (bend * b.wide * 5) ** 2;
      for (const axis of ['x', 'y', 'z'] as const) b[axis] = (a[axis] + 2 * b[axis] + c[axis]) / 4;
    }
    return points;
  }

  /** Nieuwe druppels: uit de slang, en waar ze straks neerkomen meteen ook de spetters. */
  private pour(spray: Spray, now: number, calm: boolean): void {
    const { random, drops } = this;
    const share = calm ? 0.45 : 1;
    const { jet, mist, splash } = this.amounts;
    const each = 1 / (jet * share);
    const around = (size: number) => (random() + random() - 1) * size;
    for (; this.sent + each <= now; this.sent += each) {
      const parcel = this.between(spray, this.sent + random() * each);
      if (!parcel) continue;
      const wait = this.sent - now;
      const { x, y, z, vx, vy, vz, life, onGrass } = parcel;
      const slower = 1 - random() * 0.09;
      drops.add({ x, y, z, vx: vx * slower + around(0.32), vy: vy * slower + around(0.32), vz: vz * slower + around(0.32), wait, life, size: 0.005 + random() ** 2 * 0.013 });
      const end = drift(parcel, { x: vx, y: vy, z: vz }, life);
      if (random() < (splash * 30) / jet / 4) {
        for (let i = 0; i < 4; i++) {
          const [angle, out, up] = [random() * Math.PI * 2, 0.25 + random() * 0.85, 0.5 + random() * 1.3];
          // Tegen een ding spat het vooral terug.
          const back = onGrass ? 0.06 : -0.16;
          drops.add({
            x: end.x + around(0.12) - vx * 0.004, y: end.y + 0.015, z: end.z + around(0.12) - vz * 0.004, vx: Math.cos(angle) * out + vx * back, vy: up, vz: Math.sin(angle) * out + vz * back,
            wait: wait + life, life: (2 * up) / GRAVITY + (onGrass ? 0 : 0.12), size: 0.003 + random() ** 2 * 0.006,
          });
        }
      }
      if (!calm && random() < mist / jet) {
        const nearEnd = random() < 0.55;
        const age = nearEnd ? life : life * (0.45 + random() * 0.45);
        const at = drift(parcel, { x: vx, y: vy, z: vz }, age);
        drops.add({ x: at.x + around(0.2), y: at.y + (nearEnd ? 0.16 : 0), z: at.z + around(0.2), vx: vx * 0.12 + around(0.3), vy: 0.12, vz: vz * 0.12 + around(0.3), wait: wait + age, life: 1.1 + random() * 0.9, size: 0.34 + random() * 0.3, mist: true });
      }
    }
  }

  private wetGrass(spray: Spray, now: number): void {
    // Alles wat sinds het vorige beeld geland is. Een vlucht duurt niet altijd even lang, dus kijk naar de landing zelf.
    const from = this.landed;
    this.landed = now;
    for (let index = Math.max(0, Math.floor((from - LONGEST_FLIGHT) / STEP)); index * STEP <= now; index++) {
      const parcel = spray.parcel(index);
      if (!parcel?.onGrass) continue;
      const at = index * STEP + parcel.life;
      if (at <= from || at > now) continue;
      const { x, z } = drift(parcel, { x: parcel.vx, y: parcel.vy, z: parcel.vz }, parcel.life);
      this.ground.splash(x + (this.random() - 0.5) * 0.12, z + (this.random() - 0.5) * 0.12, 0.2 + this.random() * 0.16, 0.42);
    }
  }

  /** Maakt een dier nat zoals zijn houding zegt, met druppels eraf, en schudt het op het eind droog. Na `model.update`. */
  /** `rain` is hoe nat het van de regen is. Wat het natst is telt, en droog wordt het pas als geen van tweeën het nog raakt. */
  soak(model: AnimalModel, pose: AnimalPose, floor: number, dt: number, calm: boolean, rain: RainCoat | null = null): void {
    const left = pose.dead ? 0 : (pose.wet ?? 0);
    const rained = pose.dead || !rain ? 0 : rain.wet;
    let coat = this.coats.get(model);
    if (!coat) {
      if (left === 0 && rained === 0) return;
      // Wie net binnenkomt en al nat is, wordt niet nog een keer geraakt.
      this.coats.set(model, (coat = { left: left > WET_TIME - 0.5 ? 0 : left, amount: 0, owed: 0, turn: 0 }));
    }
    if (left === 0 && rained === 0 && coat.amount === 0) return;
    const { drops, random } = this;
    const share = quality().tier === 'laag' ? 0.4 : 1;
    const around = (size: number) => (random() + random() - 1) * size;
    if (left > coat.left + 0.5) {
      for (let i = 0; i < 46 * share; i++) {
        const [angle, out, up] = [random() * Math.PI * 2, 0.3 + random() * 1.3, 0.4 + random() * 1.7];
        drops.add({ x: pose.x + Math.cos(angle) * 0.1, y: pose.y + 0.08 + random() * 0.24, z: pose.z + Math.sin(angle) * 0.1, vx: Math.cos(angle) * out, vy: up, vz: Math.sin(angle) * out, wait: random() * 0.05, life: 0.3 + random() * 0.3, size: 0.004 + random() ** 2 * 0.007 });
      }
    }
    coat.left = left;
    const wanted = Math.max(soaked(left), rained);
    coat.amount += (wanted - coat.amount) * Math.min(1, dt * SOAK_SPEED);
    if (wanted === 0 && coat.amount < 0.01) coat.amount = 0;
    soakAnimal(model.root, coat.amount);

    const shake = Math.max(shakeOff(left), rained > 0 ? rainShake(rain!) : 0);
    coat.turn += dt * SHAKES * Math.PI * 2;
    model.wring(Math.sin(coat.turn) * SHAKE_ANGLE * shake * (calm ? 0.3 : 1));
    // Druppels van zijn buik en kop, en bij het schudden een krans van water.
    for (coat.owed += dt * share * (left > 0 ? 5 + 9 * Math.max(0, left - WET_TIME + 2) : rained * 4) + dt * share * shake * (calm ? 40 : 150); coat.owed >= 1; coat.owed--) {
      const angle = random() * Math.PI * 2;
      const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
      if (random() < shake) {
        const [out, up] = [0.7 + random() * 1.1, 0.35 + random() * 1.1];
        drops.add({ x: pose.x + cos * 0.1, y: pose.y + 0.12 + random() * 0.16, z: pose.z + sin * 0.1, vx: cos * out - sin * 0.6, vy: up, vz: sin * out + cos * 0.6, wait: 0, life: 0.28 + random() * 0.24, size: 0.0028 + random() ** 2 * 0.005 });
      } else {
        const high = 0.05 + random() * 0.09;
        drops.add({ x: pose.x + cos * 0.07 + around(0.03), y: pose.y + high, z: pose.z + sin * 0.09 + around(0.03), vx: 0, vy: 0, vz: 0, wait: 0, life: Math.sqrt((2 * high) / GRAVITY), size: 0.0034 + random() * 0.002 });
      }
    }
    if (left > 0 && pose.y - floor < 0.05 && random() < dt * 3) this.ground.splash(pose.x, pose.z, 0.2, 0.12);
  }
}
