import { wrapAngle } from '../../sim/pigeon';

/** Een plek op het gras. */
export interface Spot { x: number; z: number }

export interface Legs {
  /** Meters per seconde bij het rennen, en hoe snel ze optrekt en remt. */
  top: number;
  gain: number;
  brake: number;
  /** Zo snel draait ze, in radialen per seconde. */
  turn: number;
}

export const HEN_LEGS: Legs = { top: 1.7, gain: 4.5, brake: 5.5, turn: 7 };

/** De kant op waar je heen kijkt als je van hier naar daar loopt. Nul is naar min z, net als bij de dieren. */
export const headingTo = (from: Spot, to: Spot): number => Math.atan2(from.x - to.x, from.z - to.z);
export const gapTo = (from: Spot, to: Spot): number => Math.hypot(from.x - to.x, from.z - to.z);

/** Loopt langs punten: trekt op, remt op tijd, en draait eerst haar neus voordat ze gaat. Ze loopt nooit zijwaarts. */
export class Walker {
  x = 0;
  z = 0;
  yaw = 0;
  speed = 0;
  /** Hoe snel ze nu draait. Positief is naar links. */
  turning = 0;

  constructor(readonly legs: Legs = HEN_LEGS) {}

  put({ x, z, yaw }: Spot & { yaw: number }): void {
    Object.assign(this, { x, z, yaw, speed: 0, turning: 0 });
  }

  /** Eén stap langs `path`. Punten die ze gehad heeft, gaan eruit. Geeft true terug zodra ze er is en stilstaat. */
  go(path: Spot[], dt: number, pace = this.legs.top): boolean {
    while (path.length > 1 && gapTo(this, path[0]!) < 0.14) path.shift();
    const goal = path[0];
    if (!goal) return this.stop(dt);
    const near = gapTo(this, goal);
    if (near < 0.035 || (path.length === 1 && near < 0.09 && this.speed < 0.06)) {
      path.shift();
      return path.length === 0 && this.stop(dt);
    }
    const off = wrapAngle(headingTo(this, goal) - this.yaw);
    this.steer(off, dt);
    let left = near;
    for (let i = 1; i < path.length; i++) left += gapTo(path[i - 1]!, path[i]!);
    // Met haar neus de verkeerde kant op zet ze eerst kleine pasjes op de plek.
    const facing = Math.max(0, Math.cos(off)) ** 2;
    this.push(Math.min(pace, Math.sqrt(2 * this.legs.brake * 0.6 * left)) * (Math.abs(off) > 1.1 ? 0 : facing), dt);
    this.advance(dt);
    return false;
  }

  /** Draait op de plek. Geeft true terug als ze goed staat. */
  face(yaw: number, dt: number): boolean {
    const off = wrapAngle(yaw - this.yaw);
    this.steer(off, dt);
    this.push(0, dt);
    this.advance(dt);
    return Math.abs(off) < 0.05;
  }

  stop(dt: number): boolean {
    this.turning *= Math.exp(-dt * 14);
    this.push(0, dt);
    this.advance(dt);
    return this.speed < 0.02;
  }

  private steer(off: number, dt: number): void {
    const wanted = Math.min(this.legs.turn, Math.max(-this.legs.turn, off * 9));
    this.turning += (wanted - this.turning) * (1 - Math.exp(-dt * 16));
    // Nooit voorbij de goede kant.
    const step = this.turning * dt;
    this.yaw = wrapAngle(this.yaw + (Math.abs(step) > Math.abs(off) ? off : step));
  }

  private push(wanted: number, dt: number): void {
    const { gain, brake } = this.legs;
    this.speed += Math.min(gain * dt, Math.max(-brake * dt, wanted - this.speed));
  }

  private advance(dt: number): void {
    this.x -= Math.sin(this.yaw) * this.speed * dt;
    this.z -= Math.cos(this.yaw) * this.speed * dt;
  }
}
