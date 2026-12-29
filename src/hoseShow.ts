import { heardFrom, type Ear } from './audio/hearing';
import type { WaterSounds } from './audio/waterSounds';
import { layout } from './maps/layout';
import type { GameMap } from './maps/types';
import type { Pose, Room } from './net/room';
import type { SceneView } from './render/scene';
import { drift } from './sim/hose';
import { nearestInteractable } from './sim/interact';
import { STEP } from './sim/pigeon';
import { SHAKE_TIME, WET_TIME } from './sim/wet';

/** Laat de tuinslang in de lobby zien en horen. Alles volgt uit de straal en uit wat je de dieren ziet doen. */
export class HoseShow {
  /** Per dier: hoe vaak het gepikt had en hoe nat het was. */
  private before = new Map<number, { pecks: number; wet: number }>();

  constructor(private readonly view: SceneView, private readonly sounds: WaterSounds) {}

  /** Bij elk beeld. `alpha` is hoe ver dit beeld tussen twee stappen zit. */
  update({ spray, map }: Pick<Room, 'spray' | 'map'>, alpha: number, poses: readonly Pose[], ear: Ear, dt: number): void {
    this.view.hose.update(spray, (alpha - 1) * STEP, dt, this.view.isCalm);
    // Alleen in de lobbytuin maakt de slang iemand nat.
    if (map.id === 'garden') this.follow(poses, map, ear, dt);
    if (!spray || spray.pressure(spray.time) <= 0) return this.sounds.flow(null);
    const { time } = spray;
    // Het water dat nu ongeveer neerkomt.
    let landing = spray.nozzle(time);
    let onGrass = true;
    for (let index = Math.floor(time / STEP); index >= 0; index--) {
      const parcel = spray.parcel(index);
      if (!parcel || time - index * STEP < parcel.life) continue;
      landing = drift(parcel, { x: parcel.vx, y: parcel.vy, z: parcel.vz }, parcel.life);
      ({ onGrass } = parcel);
      break;
    }
    this.sounds.flow({ power: spray.pressure(time), hose: heardFrom(ear, spray.nozzle(time)), landing: heardFrom(ear, landing), onGrass });
  }

  /** Voor een andere tuin. */
  clear(): void {
    this.before.clear();
    this.sounds.flow(null);
  }

  private follow(poses: readonly Pose[], map: GameMap, ear: Ear, dt: number): void {
    const now: typeof this.before = new Map();
    for (const pose of poses) {
      const { id, pecks, wet = 0, x, z } = pose;
      const last = this.before.get(id) ?? { pecks, wet };
      now.set(id, { pecks, wet });
      if (pecks > last.pecks && nearestInteractable(map, x, z)?.id === 'tap') this.sounds.squeak(heardFrom(ear, { ...layout.tap, y: layout.tap.height }));
      if (wet > last.wet) this.sounds.splat(heardFrom(ear, pose));
      if (wet > 0 && wet <= SHAKE_TIME && last.wet > SHAKE_TIME) this.sounds.shake(heardFrom(ear, pose));
      if (wet > SHAKE_TIME && wet < WET_TIME - 0.5 && Math.random() < dt * 4) this.sounds.drip(heardFrom(ear, pose));
    }
    this.before = now;
  }
}
