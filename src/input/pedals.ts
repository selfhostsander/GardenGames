import { FEELS, steerCurve, type SteerFeel } from './tilt';

export type Pedal = 'gas' | 'brake';

/** Zover van het midden van de stuurbalk stuur je helemaal in, als deel van de halve breedte. */
const FULL_SLIDE = 0.8;
/** Zo dicht bij het midden stuur je nog niet. */
const SLIDE_DEAD_ZONE = 0.06;

/** De pedalen en de stuurbalk onder je duimen. Weet niets van het scherm, dus de regels zijn los te testen. */
export class Pedals {
  sense: SteerFeel = 'normal';
  private readonly feet = new Map<number, Pedal>();
  private slide: { id: number; share: number } | null = null;

  press(id: number, pedal: Pedal): void {
    this.feet.set(id, pedal);
  }

  isPressed(pedal: Pedal): boolean {
    return [...this.feet.values()].includes(pedal);
  }

  /** Een vinger op de stuurbalk, met `share` van -1 (links) tot 1 (rechts). Een tweede vinger doet niets. */
  hold(id: number, share: number): void {
    if (!this.slide || this.slide.id === id) this.slide = { id, share: Math.min(1, Math.max(-1, share)) };
  }

  /** De vinger beweegt. Alleen wie de stuurbalk al vasthad, stuurt. */
  move(id: number, share: number): void {
    if (this.slide?.id === id) this.hold(id, share);
  }

  /** De vinger gaat omhoog, of het systeem nam hem over. */
  lift(id: number): void {
    this.feet.delete(id);
    if (this.slide?.id === id) this.slide = null;
  }

  clear(): void {
    this.feet.clear();
    this.slide = null;
  }

  /** 1 is vol gas en -1 remmen, en daarna achteruit. Met allebei ingedrukt rem je. */
  get gas(): number {
    return this.isPressed('brake') ? -1 : this.isPressed('gas') ? 1 : 0;
  }

  /** Waar je duim op de stuurbalk is, van -1 tot 1. */
  get thumb(): number {
    return this.slide?.share ?? 0;
  }

  get steer(): number {
    const { thumb } = this;
    return Math.sign(thumb) * steerCurve(Math.max(0, Math.abs(thumb) - SLIDE_DEAD_ZONE) / (FULL_SLIDE - SLIDE_DEAD_ZONE), FEELS[this.sense]);
  }
}
