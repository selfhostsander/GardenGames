import { heardFrom, type Ear } from './audio/hearing';
import type { Sounds } from './audio/sounds';
import { lineHeight, pegShare, pegs } from './maps/washline';
import type { Pose, Room } from './net/room';
import type { SceneView } from './render/scene';
import { aimAtWash, missing } from './sim/washing';
import { WEATHERS, type Weather } from './sim/weather';

/** Zo dicht loop je tegen iets aan de lijn aan, en zo hard zwaait het dan mee. */
const [BRUSH, SWEEP] = [0.2, 9];
/** Een lap natte was: hoe hard de tuinslang ertegenaan duwt. */
const SPRAYED = 26;

/** Laat de waslijn zien en horen. Wat er hangt komt uit de lobby, en het zwaaien uit wat je de dieren ziet doen. */
export class WashShow {
  private pecks = new Map<number, number>();
  private last: { weather: Weather; wearer: number | null } | null = null;

  constructor(private readonly view: SceneView, private readonly sounds: Sounds) {}

  /** Bij elk beeld, na de dieren. In een ronde heeft niemand iets aan: dat zou verraden wie een speler is. */
  update({ lobby, round, map, spray }: Pick<Room, 'lobby' | 'round' | 'map' | 'spray'>, poses: readonly Pose[], ear: Ear, dt: number): void {
    const { weather } = lobby;
    const wearer = round ? null : lobby.wearer;
    const home = this.view.showWash({ weather, wearer }, dt);
    if (map.id !== 'garden') return this.clear();
    const at = (of: Weather) => heardFrom(ear, { ...pegs[of], y: lineHeight(pegShare(of)) });
    for (const landed of home) this.sounds.clothFlap(at(landed), 0.5);
    const taken = this.last && wearer !== null && (this.last.weather !== weather || this.last.wearer !== wearer);
    this.last = { weather, wearer };
    if (taken) {
      this.sounds.pegSnap(at(weather));
      this.sounds.clothFlap(at(weather), 1);
    }

    const now = new Map<number, number>();
    for (const pose of poses) {
      const { id, pecks, x, z, y, yaw, speed } = pose;
      now.set(id, pecks);
      const isPeck = pecks > (this.pecks.get(id) ?? pecks);
      const aim = isPeck && !taken ? aimAtWash(map, pose, missing({ weather, wearer })) : null;
      if (aim) {
        // De was hangt nog vast: je trekt eraan en hij zwaait.
        this.view.wash.push(aim.weather, (pegs[aim.weather].x - x) * 9, (pegs[aim.weather].z - z) * 9);
        this.sounds.clothFlap(at(aim.weather), 0.6);
      }
      if (Math.abs(speed) < 0.3 && y < 0.1) continue;
      for (const near of WEATHERS) {
        if (Math.hypot(pegs[near].x - x, pegs[near].z - z) < BRUSH) this.view.wash.push(near, -Math.sin(yaw) * speed * SWEEP * dt, -Math.cos(yaw) * speed * SWEEP * dt);
      }
    }
    this.pecks = now;
    if (!spray || spray.pressure(spray.time) <= 0) return;
    for (const of of WEATHERS) {
      const push = spray.pushAt({ ...pegs[of], y: 0.5 }, 0.08, 0.4);
      if (push) this.view.wash.push(of, push.x * push.strength * SPRAYED * dt, push.z * push.strength * SPRAYED * dt);
    }
  }

  /** Voor een andere tuin. */
  clear(): void {
    this.pecks.clear();
    this.last = null;
  }
}
