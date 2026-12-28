import type { Sounds } from './audio/sounds';
import type { Room } from './net/room';
import type { SceneView, ScreenPoint } from './render/scene';
import { DEFAULT_ANIMAL } from './sim/animals';
import { Ceremony, burstsFor, type Frame, type Guest } from './sim/podium';
import { PODIUM_TIME } from './sim/tournament';
import type { Label } from './ui/ui';

/**
 * Het feest na het laatste spel van een toernooi. Kijkt bij elk beeld zelf in welke fase het toernooi is, dus het kan niet
 * blijven hangen: is het podium voorbij, om welke reden ook, dan is alles meteen opgeruimd.
 */
export class PodiumShow {
  private ceremony: Ceremony | null = null;
  /** Waar deze eindstand bij hoort. Verandert die toch nog, dan wordt het podium opnieuw gemaakt. */
  private key = '';
  private time: number | null = null;
  private free: Frame['free'] | null = null;
  /** Wie er in de tuin was. Zo houdt iemand die weggaat zijn plaats, naam en dier. */
  private readonly guests = new Map<number, Guest>();

  constructor(private readonly view: SceneView, private readonly sounds: Sounds) {}

  /** Onthoud wie er zijn. Alleen tijdens een toernooi, en een andere tuin begint opnieuw. */
  private remember({ lobby }: Room): void {
    for (const { id, name, animal } of lobby.players) this.guests.set(id, { name, animal });
  }

  /** De naam van wie er staat of stond. */
  nameOf(player: number): string {
    return this.guests.get(player)?.name ?? 'Vertrokken speler';
  }

  /**
   * Eén beeld van het feest. Geeft null als er nu geen podium is, en anders de namen die erboven horen. `free` is het deel
   * van het beeld waar geen paneel overheen staat.
   */
  frame(room: Room, free: Frame['free'], dt: number): Map<string, Label> | null {
    const { tournament } = room;
    if (!tournament) {
      this.end();
      return null;
    }
    this.remember(room);
    const { phase, game, size, scores, left } = tournament;
    // Een parkourbaan is weg bij het podium.
    const map = room.map.bare ?? room.map;
    const spot = map.podium;
    const isLast = phase === 'podium' || (phase === 'result' && game === size);
    if (!isLast || !spot || scores.length === 0) {
      this.stop();
      return null;
    }
    const key = JSON.stringify([map.id, scores.map(({ player, place }) => [player, place, this.guests.get(player)])]);
    if (!this.ceremony || (key !== this.key && this.time === null)) {
      this.key = key;
      this.ceremony = new Ceremony(map, spot, scores, (player) => ({ name: this.nameOf(player), animal: this.guests.get(player)?.animal ?? DEFAULT_ANIMAL }));
      this.view.preparePodium(this.ceremony);
    }
    if (phase === 'result') return null;

    // Wie later binnenkomt, valt midden in hetzelfde feest.
    const before = this.time ?? Math.max(0, PODIUM_TIME - left);
    const now = (this.time = before + dt);
    // Wordt het paneel groter of draait de telefoon, dan schuift de camera rustig mee.
    const share = this.view.isCalm ? 1 : 1 - Math.exp(-5 * dt);
    const old = this.free ?? free;
    const slide = (side: keyof Frame['free']) => old[side] + (free[side] - old[side]) * share;
    this.free = { left: slide('left'), top: slide('top'), right: slide('right'), bottom: slide('bottom') };
    this.view.showPodium(now, this.free, dt);
    this.hear(before, now);
    return this.labels(this.ceremony);
  }

  private hear(before: number, now: number): void {
    if (before === 0) this.sounds.confetti();
    for (const { at, side, size } of burstsFor(this.view.isCalm)) if (at > before && at <= now) this.sounds.firework(side / 4, size);
  }

  private labels({ names }: Ceremony): Map<string, Label> {
    const labels = new Map<string, Label>();
    for (const { place, names: all, x, y, z } of names) {
      const point: ScreenPoint | null = this.view.screenPoint(x, y, z);
      if (point) labels.set(`plaats ${place}`, { ...point, text: all.join('\n'), look: 'podium' });
    }
    return labels;
  }

  private stop(): void {
    if (this.ceremony) this.view.endPodium();
    this.ceremony = this.time = this.free = null;
  }

  get isOpen(): boolean {
    return this.time !== null;
  }

  /** Voor een andere tuin, of als het toernooi voorbij is. */
  end(): void {
    this.stop();
    this.guests.clear();
  }
}
