/** Hoe schuin je telefoon staat, en wat je stuur daarvan maakt. Weet niets van het scherm of de sensor, dus alles is los te testen. */

const RAD = Math.PI / 180;

/** Zo schuin mag je telefoon staan zonder dat je stuurt, in graden. Een hand staat nooit helemaal stil. */
export const DEAD_ZONE = 2;
/** Hoe fel je stuurt op een telefoon. */
export const STEER_FEELS = ['calm', 'normal', 'sharp'] as const;
export type SteerFeel = (typeof STEER_FEELS)[number];
/**
 * `fullLock`: bij zoveel graden stuur je helemaal in. Voor de hoek waarbij een telefoon zijn beeld omdraait, want een iPhone kan
 * dat niet vastzetten. `curve`: hoger is preciezer rond het midden. De auto stuurt nooit zelf mee; dit is alles wat er verschilt.
 */
export const FEELS: Record<SteerFeel, { fullLock: number; curve: number }> = {
  calm: { fullLock: 36, curve: 1.7 }, normal: { fullLock: 34, curve: 1.4 }, sharp: { fullLock: 25, curve: 1.4 },
};
/** Zoveel mag je ruststand scheef zijn. Samen met `fullLock` blijft het onder de hoek waarbij het beeld omdraait. */
export const MAX_REST = 8;
/** Zoveel seconden loopt je stuur achter op je handen. Genoeg tegen trillen. Langer lijkt rustiger, maar dan stuur je steeds te laat bij. */
const SMOOTHING = 0.045;
/** Je ruststand is waar je telefoon ongeveer deze tijd stond. */
const SETTLING = 0.4;
/** Hoe zwaar het telt dat een telefoon achterover ligt. Lager maakt sturen dan lichter. */
const LEANING = 0.7;

const limit = (value: number, most: number) => Math.min(most, Math.max(-most, value));

/**
 * Hoeveel graden je je scherm als een stuur gedraaid hebt: 0 is recht en positief is naar rechts. `beta` en `gamma` komen uit
 * `deviceorientation`, en `turned` is hoeveel graden het beeld gedraaid is (`screen.orientation.angle`). Rekent met waar boven
 * is in plaats van met de hoeken zelf, want die springen als je een telefoon rechtop houdt. Null als de sensor niets zegt.
 */
export function tiltOf(beta: number | null | undefined, gamma: number | null | undefined, turned: number): number | null {
  if (!Number.isFinite(beta) || !Number.isFinite(gamma)) return null;
  const [b, g] = [beta! * RAD, gamma! * RAD];
  // Waar boven is, gezien vanuit een telefoon die rechtop staat: naar rechts, naar boven en uit het scherm.
  const [x, y, out] = [-Math.cos(b) * Math.sin(g), Math.sin(b), Math.cos(b) * Math.cos(g)];
  const [sin, cos] = [Math.sin(turned * RAD), Math.cos(turned * RAD)];
  const right = x * cos - y * sin;
  const up = x * sin + y * cos;
  // Een telefoon die plat ligt, kun je niet als een stuur draaien. Dan telt welke kant omlaag wijst.
  return Math.atan2(-right, Math.hypot(up, out * LEANING)) / RAD;
}

/** Maakt van een deel van -1 tot 1 een stuur dat rond het midden precies is. */
export function steerCurve(share: number, { curve }: { curve: number } = FEELS.normal): number {
  return Math.sign(share) * Math.min(1, Math.abs(share)) ** curve;
}

/** Het stuur bij zoveel graden vanaf je ruststand: -1 is helemaal links en 1 helemaal rechts. */
export function steerAt(degrees: number, feel: SteerFeel = 'normal'): number {
  return Math.sign(degrees) * steerCurve(Math.max(0, Math.abs(degrees) - DEAD_ZONE) / (FEELS[feel].fullLock - DEAD_ZONE), FEELS[feel]);
}

/** Je telefoon als stuur: onthoudt je ruststand en haalt het trillen eruit. Tijden zijn in seconden. */
export class TiltWheel {
  sense: SteerFeel = 'normal';
  private tilt: number | null = null;
  private settled = 0;
  private rest = 0;
  private turned = 0;
  private last = 0;

  /** Geeft terug of deze meting iets zegt. */
  feel(beta: number | null | undefined, gamma: number | null | undefined, turned: number, now: number): boolean {
    const tilt = tiltOf(beta, gamma, turned);
    if (tilt === null) return false;
    if (this.tilt === null || turned !== this.turned) {
      // Draaide het beeld om, dan ben je nog aan het draaien. Recht is dan gewoon waterpas.
      this.rest = this.tilt === null ? limit(tilt, MAX_REST) : 0;
      [this.tilt, this.settled] = [tilt, tilt];
    } else {
      const passed = Math.max(0, now - this.last);
      this.tilt += (tilt - this.tilt) * (1 - Math.exp(-passed / SMOOTHING));
      this.settled += (tilt - this.settled) * (1 - Math.exp(-passed / SETTLING));
    }
    [this.turned, this.last] = [turned, now];
    return true;
  }

  /** Zoals je je telefoon nu vasthoudt, is voortaan rechtdoor. */
  center(): void {
    this.rest = limit(this.settled, MAX_REST);
  }

  forget(): void {
    this.tilt = null;
    this.rest = 0;
  }

  get steer(): number {
    return this.tilt === null ? 0 : steerAt(this.tilt - this.rest, this.sense);
  }
}
