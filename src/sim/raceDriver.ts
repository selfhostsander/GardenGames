import type { RaceMap } from '../maps/types';
import { alongRoute, routeFrom, type Route } from './raceCourse';
import { DRIVE_SHARE, TOP_SPEED, isBoosted, isSafe, maySet, type Driving } from './raceCar';
import { NO_INPUT, STEP, wrapAngle, type PigeonInput } from './pigeon';
import { isDropped } from './raceItems';

/** Wat een AI-rijder om zich heen ziet. */
export interface Sight {
  /** Alles op de baan waar je niet overheen wilt, zonder wat hij zelf net neerlegde. */
  traps: readonly { id: number; x: number; z: number; short?: boolean }[];
  /** Hoeveel meter de dichtstbijzijnde auto voor en achter hem rijdt. */
  ahead: number;
  behind: number;
  lap: number;
}

/** Zoveel van het gas geeft de langzaamste en de snelste AI-rijder. */
const SKILL = { min: 0.83, max: 0.955 };
/** Zo vaak ziet hij iets op de baan op tijd liggen. */
const DODGES = 0.5;
const TAKES_SHORTCUT = 0.35;

/** Een AI-rijder: volgt de baan met een eigen lijn, en gebruikt zijn items na een paar tellen. */
export class RaceDriver {
  private readonly skill: number;
  private readonly lane: number;
  private readonly phase: number;
  private time = 0;
  private lap = -1;
  private cuts = false;
  /** Seconden tot hij zijn item wil gebruiken, of null als hij er geen heeft. */
  private wait: number | null = null;
  /** Wat hij van elk ding op de baan vindt: links of rechts erlangs, of niet gezien. */
  private readonly noticed = new Map<number, number>();

  constructor(private readonly random: () => number) {
    this.skill = SKILL.min + random() * (SKILL.max - SKILL.min);
    this.lane = (random() - 0.5) * 1.1;
    this.phase = random() * 6;
  }

  think(self: Driving, map: RaceMap, sight: Sight): PigeonInput {
    this.time += STEP;
    if (sight.lap !== this.lap) {
      this.lap = sight.lap;
      this.cuts = this.random() < TAKES_SHORTCUT;
    }
    const { track } = map;
    const speed = Math.hypot(self.vx, self.vz);
    const { aside: own, ...route } = routeFrom(track, self.x, self.z);
    const look = 1.3 + speed * 0.29;
    const { shortcut } = track;
    let way: Route = route;
    let metres = look;
    if (this.cuts && shortcut && !route.short && route.from + look >= shortcut.from && route.from < shortcut.from + 4) {
      way = { short: true, from: 0 };
      metres = route.from + look - shortcut.from;
    }
    const { width } = alongRoute(track, way, metres);
    const room = width / 2 - 0.5;
    let aside = this.lane + Math.sin(this.time * 0.45 + this.phase) * 0.35;
    for (const trap of sight.traps) {
      const [dx, dz] = [trap.x - self.x, trap.z - self.z];
      const forward = -Math.sin(self.yaw) * dx - Math.cos(self.yaw) * dz;
      if (forward < 0 || forward > 6.5 || Math.hypot(dx, dz) > 7) continue;
      const there = routeFrom(track, trap.x, trap.z).aside;
      let choice = this.noticed.get(trap.id);
      if (choice === undefined) {
        choice = this.random() < DODGES ? (there > own ? -1 : 1) : 0;
        this.noticed.set(trap.id, choice);
      }
      if (choice) aside = there + choice * 1.05;
      // Past het aan die kant niet, dan aan de andere.
      if (choice && Math.abs(aside) > room) aside = there - choice * 1.05;
    }
    const goal = alongRoute(track, way, metres, Math.min(room, Math.max(-room, aside)));
    const off = wrapAngle(Math.atan2(self.x - goal.x, self.z - goal.z) - self.yaw);
    const steer = Math.min(1, Math.max(-1, off * 2.4));
    // Staat hij met zijn neus tegen iets aan, dan rijdt hij een stukje terug.
    const gas = Math.abs(off) > 1.9 && speed < 1.5 ? -0.6 : Math.abs(off) > 0.8 ? 0.6 : this.skill;
    return { ...NO_INPUT, yaw: self.yaw, moveX: (gas < 0 ? steer : -steer) / DRIVE_SHARE, moveZ: -gas / DRIVE_SHARE, peck: this.uses(self, map, sight, off) };
  }

  /** Na 1 tot 4 seconden zoekt hij een goed moment, en daarna wacht hij niet meer lang. */
  private uses(self: Driving, map: RaceMap, { ahead, behind }: Sight, off: number): boolean {
    const { item } = self.car;
    if (!item) {
      this.wait = null;
      return false;
    }
    this.wait ??= 1 + this.random() * 3;
    this.wait -= STEP;
    if (this.wait > 0 || !maySet(self, item, map)) return false;
    const isGood = isDropped(item) ? behind < 9 : item === 'mol' ? ahead < 25 : item === 'pot' ? !isSafe(self.car)
      : !isBoosted(self.car) && Math.abs(off) < 0.25 && Math.hypot(self.vx, self.vz) > TOP_SPEED * 0.5;
    return isGood || this.wait < -3;
  }
}
