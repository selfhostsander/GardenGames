/**
 * De poten van een lopende kip. Een voet die staat, blijft op zijn plek op de grond tot hij weer opgetild wordt, hoe de kip
 * ook draait of remt. Zo glijdt er nooit iets. Hoe snel de poten gaan volgt uit hoe ver ze echt loopt.
 */

export type Two<T> = readonly [T, T];

/** Waar een voet staat, gezien vanuit de kip: vooruit, naar rechts, hoe hoog, en hoe ver de tenen hangen. */
export interface Footing { forward: number; aside: number; lift: number; droop: number }

interface Foot {
  x: number;
  z: number;
  /** Waar hij opgetild is, of null als hij staat. */
  from: { x: number; z: number } | null;
  /** Hoe ver hij in zijn zwaai is, van 0 tot 1. */
  swing: number;
}

/** Zo ver staat een voet uit het midden, en zo ver voor of achter het lijf komt hij bij rustig lopen en bij rennen. */
const ASIDE = 0.05;
const REACH = [0.05, 0.088] as const;
/** Deel van de tijd dat een voet op de grond staat. Onder de helft zijn er momenten dat ze zweeft: dan rent ze. */
const DUTY = [0.66, 0.4] as const;
/** Zoveel passen per seconde zet ze om weer recht te gaan staan of op de plek te draaien. */
const SHUFFLE = 2.4;
/** Staat een voet zo ver van zijn plek, dan verzet ze hem. */
const LOOSE_FOOT = 0.022;
/** Sneller dan dit is geen lopen maar verplaatst worden. */
const TELEPORT = 0.6;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const share = (value: number, low: number, high: number) => Math.min(1, Math.max(0, (value - low) / (high - low)));
const soft = (t: number) => t * t * (3 - 2 * t);
const part = (value: number) => value - Math.floor(value);

export class Gait {
  /** Loopt met elke twee passen één op. */
  phase = 0;
  /** Gemeten snelheid in meters per seconde, iets afgevlakt. */
  speed = 0;
  /** Zoveel zakt het lijf door, helt het over (positief is naar rechts) en schuift de kop naar voren. */
  bob = 0;
  roll = 0;
  push = 0;
  /** Waar in dit beeld een voet neerkwam: links, rechts. Voor geluid en stof. */
  landed: [boolean, boolean] = [false, false];
  readonly feet: [Foot, Foot] = [{ x: 0, z: 0, from: null, swing: 0 }, { x: 0, z: 0, from: null, swing: 0 }];
  private last: { x: number; z: number; yaw: number } | null = null;
  private vx = 0;
  private vz = 0;

  /** Voor een kip die ineens ergens anders staat: beide voeten netjes onder het lijf. */
  plant(x: number, z: number, yaw: number): void {
    this.last = { x, z, yaw };
    [this.vx, this.vz, this.speed, this.bob, this.roll, this.push, this.phase] = [0, 0, 0, 0, 0, 0, 0];
    this.feet.forEach((foot, i) => Object.assign(foot, this.home(i, x, z, yaw), { from: null, swing: 0 }));
  }

  /** De plek recht onder de heup. */
  private home(i: number, x: number, z: number, yaw: number): { x: number; z: number } {
    const side = i ? ASIDE : -ASIDE;
    return { x: x + Math.cos(yaw) * side, z: z - Math.sin(yaw) * side };
  }

  /** `grounded` is false zolang ze springt: dan hangen de voeten onder het lijf. */
  update(x: number, z: number, yaw: number, dt: number, grounded = true): Two<Footing> {
    if (!this.last || Math.hypot(x - this.last.x, z - this.last.z) > TELEPORT * Math.max(dt, 1 / 30) * 10) this.plant(x, z, yaw);
    const last = this.last!;
    this.landed = [false, false];
    if (dt > 0) {
      const follow = 1 - Math.exp(-dt * 30);
      this.vx += ((x - last.x) / dt - this.vx) * follow;
      this.vz += ((z - last.z) / dt - this.vz) * follow;
    }
    this.last = { x, z, yaw };
    const speed = (this.speed = Math.hypot(this.vx, this.vz));
    const fast = share(speed, 0.45, 1.7);
    const duty = mix(DUTY[0], DUTY[1], fast);
    const reach = mix(REACH[0], REACH[1], share(speed, 0.1, 1.1));
    if (!grounded) {
      // In de lucht hangen ze stil onder het lijf. Bij het neerkomen staan ze daar meteen.
      this.feet.forEach((foot, i) => Object.assign(foot, this.home(i, x, z, yaw), { from: null, swing: 0 }));
      this.bob *= Math.exp(-dt * 12);
      this.roll *= Math.exp(-dt * 12);
      this.push *= Math.exp(-dt * 12);
      return [{ forward: 0, aside: 0, lift: 0, droop: 0 }, { forward: 0, aside: 0, lift: 0, droop: 0 }];
    }

    const walking = speed > 0.03 ? (speed * duty) / (2 * reach) : 0;
    const away = Math.max(...this.feet.map((foot, i) => { const at = this.home(i, x, z, yaw); return Math.hypot(foot.x - at.x, foot.z - at.z); }));
    const restless = this.feet.some(({ from }) => from) || away > (speed > 0.03 ? reach * 1.25 : LOOSE_FOOT);
    const rate = Math.max(walking, restless ? SHUFFLE : 0);
    this.phase += rate * dt;
    // Zover voor het lijf komt een voet neer, zodat hij er halverwege recht onder staat.
    const ahead = rate > 0 ? duty / rate / 2 : 0;
    const height = mix(0.028, 0.05, fast);

    const steps = this.feet.map((foot, i): Footing => {
      const at = part(this.phase + i / 2);
      const home = this.home(i, x, z, yaw);
      let lift = 0;
      if (at < duty || rate === 0) {
        if (foot.from) {
          foot.from = null;
          this.landed[i] = true;
        }
      } else {
        if (!foot.from) foot.from = { x: foot.x, z: foot.z };
        foot.swing = (at - duty) / (1 - duty);
        const left = rate > 0 ? ((1 - foot.swing) * (1 - duty)) / rate : 0;
        const goal = { x: home.x + this.vx * (left + ahead), z: home.z + this.vz * (left + ahead) };
        const t = soft(foot.swing);
        foot.x = mix(foot.from.x, goal.x, t);
        foot.z = mix(foot.from.z, goal.z, t);
        lift = Math.sin(foot.swing * Math.PI) ** 0.8;
      }
      const [dx, dz] = [foot.x - home.x, foot.z - home.z];
      return { forward: -Math.sin(yaw) * dx - Math.cos(yaw) * dz, aside: Math.cos(yaw) * dx - Math.sin(yaw) * dz, lift: lift * height, droop: lift * mix(0.7, 1.05, fast) };
    });

    const strong = share(speed, 0.05, 0.6);
    const follow = 1 - Math.exp(-dt * 22);
    // Bij grote passen zakt ze door haar poten, en ze veert twee keer per paar passen.
    const bounce = Math.cos((this.phase - duty / 2) * Math.PI * 4) * mix(0.005, -0.012, fast);
    this.bob += (strong * (-0.012 - 0.012 * fast + bounce) - this.bob) * follow;
    this.roll += (strong * mix(0.055, 0.03, fast) * Math.sin((this.phase - duty / 2 + 0.25) * Math.PI * 2) - this.roll) * follow;
    // De kop blijft even hangen waar hij is en schiet dan vooruit, zoals bij elke lopende kip.
    const nod = part(this.phase * 2 + 0.15);
    const thrust = nod < 0.62 ? 0.5 - nod / 0.62 : -0.5 + soft((nod - 0.62) / 0.38);
    this.push += (strong * thrust * mix(0.05, 0.026, fast) - this.push) * (1 - Math.exp(-dt * 40));
    return steps as unknown as Two<Footing>;
  }
}
