import type { RaceTrack } from '../maps/track';
import { wrapAngle } from '../sim/pigeon';
import { alongRoute, routeFrom } from '../sim/raceCourse';

/** Zover vooruit kijkt de hulp: een vast stuk, en meer naarmate je harder rijdt. */
const LOOKS = { near: 0.9, perSpeed: 0.2 };
/** Zo sterk draait de hulp naar de weg toe. */
const TURNS = 2.2;
/** Je houdt je eigen lijn, tot zoveel meter van het midden. Daarbuiten trekt de hulp je terug. */
const OWN_LINE = 1;
/** Kijk je verder dan dit van de weg af, dan wil je iets anders. De hulp wordt zwakker, en houdt daarna op. In radialen. */
const [FADES, STOPS] = [0.8, 1.4];
/** Pas vanaf deze snelheid helpt het helemaal. Achteruit nooit. */
const FULL_SPEED = 1.5;

/** Hoe je zou sturen om de weg te volgen: -1 is links en 1 rechts. 0 als je stilstaat, achteruitrijdt of ergens anders heen wilt. */
export function roadSteer({ x, z, yaw, speed }: { x: number; z: number; yaw: number; speed: number }, track: RaceTrack): number {
  if (speed <= 0) return 0;
  const { aside, ...route } = routeFrom(track, x, z);
  const goal = alongRoute(track, route, LOOKS.near + speed * LOOKS.perSpeed, Math.min(OWN_LINE, Math.max(-OWN_LINE, aside)));
  const off = -wrapAngle(Math.atan2(x - goal.x, z - goal.z) - yaw);
  const trust = Math.min(1, Math.max(0, (STOPS - Math.abs(off)) / (STOPS - FADES))) * Math.min(1, speed / FULL_SPEED);
  return Math.min(1, Math.max(-1, off * TURNS)) * trust;
}

/** Jouw stuur met `share` hulp erbij. Hoe verder je zelf stuurt, hoe minder de hulp doet; helemaal ingestuurd ben jij de baas. */
export const withHelp = (steer: number, road: number, share: number): number => steer + (1 - Math.abs(steer)) * share * road;
