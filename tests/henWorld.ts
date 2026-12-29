import type { HenSound } from '../src/audio/henSounds';
import { garden, layout } from '../src/maps/garden';
import type { GameMap } from '../src/maps/types';
import { allHens } from '../src/render/animals/chicken';
import { Coop, HENS, type CoopState } from '../src/render/hens/coop';
import type { GameHen } from '../src/render/hens/hen';
import type { CageDoor, HenWorld } from '../src/render/hens/world';
import { CHOICES, type GameChoice } from '../src/sim/modes';
import { groundHeight } from '../src/sim/pigeon';
import { isOver } from '../src/sim/shape';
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

/** Waar ze doorheen gaat, of undefined als dat nergens is. Over een lage rand springen mag, haar eigen kooi in en uit ook. */
export function hits(hen: GameHen): string | undefined {
  const own = layout.cages[hen.id];
  const { x, z } = hen.walker;
  const height = hen.rig.floor + hen.rig.air;
  const hit = garden.colliders.find((c) => !(Math.hypot(c.x - own.x, c.z - own.z) < 0.05) && height < c.height - 0.02 && (c.base ?? 0) < height + 0.35 && isOver(c, x, z, 0.06));
  return hit && `${hen.where} op ${x.toFixed(2)}, ${z.toFixed(2)} in ${hit.x.toFixed(2)}, ${hit.z.toFixed(2)}`;
}

/** Alle negen kippen zoals het spel ze aanstuurt, met nagemaakte deurtjes en zonder beeld. */
export class CoopTest {
  readonly doors = Object.fromEntries(CHOICES.map((id) => [id, new FakeDoor()])) as Record<GameChoice, FakeDoor>;
  readonly coop: Coop;
  readonly sounds: { time: number; sound: HenSound }[] = [];
  map: GameMap = garden;
  time = 0;
  calm = false;
  state: CoopState;

  constructor(choice: GameChoice, state: Partial<CoopState> = {}) {
    vi.stubGlobal('document', { createElement: () => fakeCanvas() });
    for (const shapes of allHens) while (!shapes.advance());
    this.state = { choice, games: [], ready: 0, count: null, round: null, guests: [], ...state };
    this.coop = new Coop(this.doors);
  }

  get chosen(): GameHen {
    return this.coop.hens.get(this.state.choice)!;
  }

  /** Eén beeld. */
  step(dt = 1 / 60): void {
    this.time += dt;
    for (const door of Object.values(this.doors)) door.update(dt);
    this.coop.update(this.state, { map: this.map, dt, calm: this.calm, camera: { x: 0.4, y: 0.8, z: 4.9 }, sees: () => true }, {
      play: (sound) => this.sounds.push({ time: this.time, sound }), motor: () => {},
    });
  }

  run(seconds: number, each: () => void = () => {}, dt = 1 / 60): this {
    for (let left = Math.round(seconds / dt); left > 0; left--) {
      this.step(dt);
      each();
    }
    return this;
  }
}
