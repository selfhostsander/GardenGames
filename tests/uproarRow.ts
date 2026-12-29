import type { HenSound } from '../src/audio/henSounds';
import { CAGE, beforeCage, layout } from '../src/maps/layout';
import { garden } from '../src/maps/garden';
import type { HenGuest } from '../src/render/hens/world';
import { CHOICES, type GameChoice } from '../src/sim/modes';
import { RUN_SPEED } from '../src/sim/pigeon';
import { gapTo, type Spot } from '../src/sim/walker';
import { CoopTest } from './henWorld';

export interface Said { time: number; sound: HenSound; x: number; strength: number; later: number }

/** De rij kooien met spelers erlangs, en alles wat er te horen is. */
export class Row extends CoopTest {
  readonly said: Said[] = [];
  readonly motors: (number | null)[] = [];
  calm = false;
  /** Hoe nat iedereen is. */
  wet = 0;
  readonly people = new Map<number, HenGuest>();

  constructor(choice: GameChoice = 'tournament') {
    super(choice);
    this.run(1.5);
    this.said.length = 0;
  }

  override step(dt = 1 / 60): void {
    this.time += dt;
    for (const door of Object.values(this.doors)) door.update(dt);
    this.coop.update({ ...this.state, guests: [...this.people.values()] }, { map: this.map, dt, calm: this.calm, camera: { x: 0.4, y: 0.8, z: 4.9 }, sees: () => true }, {
      play: (sound, { x }, strength = 1, later = 0) => this.said.push({ time: this.time, sound, x, strength, later }), motor: (speed) => this.motors.push(speed),
    });
  }

  put(id: number, { x, z }: Spot, speed = 0, y = garden.terrain(x, z)): void {
    this.people.set(id, { id, x, z, y, yaw: 0, pecks: 0, ready: false, speed, wet: this.wet });
  }

  get cries(): GameChoice[] {
    return this.said.filter(({ sound }) => sound.startsWith('gil-')).map(({ sound }) => sound.slice(4) as GameChoice);
  }

  times(sound: HenSound): number {
    return this.said.filter((one) => one.sound === sound).length;
  }

  get mood() {
    return this.coop.uproar.mood;
  }

  /** Loopt langs deze punten, en geeft terug hoe lang dat duurde. `sees` zegt in welke beelden de nieuwe plek al binnen is. */
  go(id: number, path: readonly Spot[], speed: number, { dt = 1 / 60, sees = () => true }: { dt?: number; sees?: () => boolean } = {}): void {
    const at = { ...path[0]! };
    this.put(id, at, speed);
    this.step(dt);
    for (const goal of path.slice(1)) {
      for (let left = gapTo(at, goal); left > 0.001; left = gapTo(at, goal)) {
        const share = Math.min(1, (speed * dt) / left);
        at.x += (goal.x - at.x) * share;
        at.z += (goal.z - at.z) * share;
        if (sees()) this.put(id, at, speed);
        this.step(dt);
      }
    }
    this.put(id, at, speed);
    this.step(dt);
    this.put(id, at);
  }
}

/** Langs alle kooien, van links naar rechts, op deze afstand van de tralies. Negatief is achterlangs. */
export const along = (gap = 0.25): Spot[] => {
  const away = Math.sign(gap) * (CAGE.depth / 2 + Math.abs(gap));
  const spots = CHOICES.map((id) => beforeCage(layout.cages[id], away));
  const [first, second, last, before] = [spots[0]!, spots[1]!, spots.at(-1)!, spots.at(-2)!];
  return [{ x: 2 * first.x - second.x, z: 2 * first.z - second.z }, ...spots, { x: 2 * last.x - before.x, z: 2 * last.z - before.z }];
};
export const back = (gap?: number) => along(gap).reverse();
/** Alle kippen die thuis zijn als dit spel gekozen is. */
export const homeIn = (choice: GameChoice) => CHOICES.filter((id) => id !== choice);

/** Heen en weer tot het losbarst. */
export function burst(row: Row): void {
  for (let i = 0; i < 6 && row.mood === 'rustig'; i++) row.go(1, i % 2 ? back() : along(), RUN_SPEED);
}
