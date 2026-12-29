import type { HenSound } from '../src/audio/henSounds';
import { garden } from '../src/maps/garden';
import { HENS } from '../src/render/hens/coop';
import type { GameHen } from '../src/render/hens/hen';
import type { CageDoor, HenWorld } from '../src/render/hens/world';
import type { GameChoice } from '../src/sim/modes';
import { groundHeight } from '../src/sim/pigeon';
import { vi } from 'vitest';
import { fakeCanvas } from './fakeCanvas';

/** Een deurtje dat in een halve seconde open is, en even snel weer dicht. */
export class FakeDoor implements CageDoor {
  wants = false;
  open = 0;
  update(dt: number): void {
    this.open = Math.min(1, Math.max(0, this.open + (this.wants ? dt : -dt) * 2));
  }
}

/** Eén kip in de echte tuin, zonder beeld: om na te rekenen waar ze loopt en wat ze doet. */
export class HenTest {
  readonly door = new FakeDoor();
  readonly hen: GameHen;
  /** Wat ze liet horen, met het moment erbij. */
  readonly sounds: { time: number; sound: HenSound }[] = [];
  readonly world: HenWorld;
  time = 0;

  constructor(readonly id: GameChoice, public chosen = false, world: Partial<HenWorld> = {}) {
    vi.stubGlobal('document', { createElement: () => fakeCanvas() });
    this.world = {
      dt: 0, time: 0, calm: false, simple: false, map: garden, camera: { x: 0.4, y: 0.8, z: 4.9 }, guests: [], ready: 0, count: null, others: [],
      floor: (x, z) => groundHeight(x, z, garden.terrain(x, z) + 0.12, garden),
      sees: () => true, play: (sound) => this.sounds.push({ time: this.time, sound }), motor: () => {}, ...world,
    };
    this.hen = new HENS[id](this.door);
    this.hen.settle(this.world, chosen);
    this.door.open = Number(chosen);
  }

  /** Laat de tijd lopen. `each` ziet elke stap, bijvoorbeeld om te kijken of ze nergens doorheen gaat. */
  run(seconds: number, each: (hen: GameHen) => void = () => {}, dt = 1 / 60): this {
    for (let left = Math.round(seconds / dt); left > 0; left--) {
      this.time += dt;
      this.door.update(dt);
      this.hen.update({ ...this.world, dt, time: this.time }, this.chosen);
      each(this.hen);
    }
    return this;
  }
}
