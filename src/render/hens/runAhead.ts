import { beforeCage, layout } from '../../maps/layout';
import type { GameMap, RoundMap } from '../../maps/types';
import type { RoundInfo } from '../../sim/modes';
import type { GameHen } from './hen';
import { gapTo, type Spot } from '../../sim/walker';
import { HEN_RADIUS, OUTSIDE, isFree, route } from './route';
import type { HenWorld } from './world';

/**
 * Het begin van een spel. In de laatste seconde van het aftellen rent de losse kip al weg, en in de tuin van het spel rent ze
 * voor iedereen uit en gaat over de schutting. Zodra het echte spelen begint is ze er niet meer: ze staat niemand in de weg,
 * en je kunt haar nooit voor een speler of een AI-dier aanzien.
 */

/** Een plek om heen te rennen. Met `over` fladdert ze op weg ernaartoe over iets van zo hoog. */
export interface Stretch extends Spot { over?: number }

/** Hoe ze in een tuin zonder schuur begint, waar ze langs rent en hoe hard. Is er minder tijd dan `needs` seconden, dan komt ze niet. */
interface Show { from: Spot; path: readonly Stretch[]; pace: number; needs: number }

/** Over een schutting. */
const FENCE = 2.15;
/** Langs deze punten gaat ze na de schuurdeur de tuin uit. De tests controleren dat ze nergens doorheen loopt. */
const AWAY: Record<string, readonly Stretch[]> = {
  orchard: [{ x: 0.1, z: 7.2 }, { x: 0.35, z: 10.4, over: FENCE }],
  yard: [{ x: 2.4, z: 0.5 }, { x: 1, z: -6.3 }, { x: 0.8, z: -9.5, over: FENCE }],
  falcon: [{ x: 7.1, z: 3 }, { x: 8.7, z: 4.7 }, { x: 11.6, z: 6, over: FENCE }],
};
/** Zonder schuur komt ze van achter de rest, gaat ze ertussendoor en verdwijnt ze opzij, terwijl er nog afgeteld wordt. */
const SHOWS: Record<string, Show> = {
  // Vlak voor het hek langs, en het graan in.
  wheat: { from: { x: 36.4, z: 0.56 }, path: [{ x: 31.3, z: 0.56 }, { x: 30.94, z: 1.3 }, { x: 30.94, z: 8.3 }, { x: 30.9, z: 10.6, over: 0.6 }], pace: 2.6, needs: 7 },
  // Tussen de auto's door, onder de finish door, en achter de schuur langs.
  race: { from: { x: 8, z: 14.4 }, path: [{ x: -1.6, z: 14.4 }, { x: -0.9, z: 9 }, { x: -0.6, z: 3.6 }], pace: 3, needs: 9 },
  // Over het hek, de vlonder af en de schutting over.
  sail: { from: { x: -2.72, z: -7.72 }, path: [{ x: -1, z: -7.72 }, { x: 1.4, z: -7.72, over: 1.35 }, { x: 5.1, z: -7.5 }, { x: 8, z: -7.4, over: FENCE }], pace: 2.3, needs: 6 },
};

/** Zo lang na het openen van de deur is er een kier waar ze doorheen past. */
const AJAR = 0.4;
/** Zo lang blijft ze weg als het aftellen stopt. Wie te gast is, hoort soms iets later dan dat er een ronde begint. */
const PATIENCE = 0.6;
/** Bij een toernooi vertrekt er om de zoveel seconden één. */
const QUEUE = 0.13;
/** Bij de poort naast de schuur, achter in de lobbytuin. */
const GATE: Spot = { x: 4.9, z: -4.55 };

/** De tuin waar de ronde begint. */
const isRoundMap = (map: GameMap): map is RoundMap => 'start' in map;

export class RunAhead {
  /** De laatste ronde die we zagen: een ander spel, of weer een dichte schuur, is een nieuwe. */
  private last: RoundInfo | null = null;
  private hen: GameHen | null = null;
  /** Wat ze doet zodra de deur opengaat. */
  private away: readonly Stretch[] | null = null;
  /** Zoveel seconden staat de deur open, of is het aftellen gestopt. */
  private clock = 0;
  /** Zoveel seconden is het de laatste tel. */
  private leaving = 0;

  /** In de lobby, met de kippen die los zijn. Roep dit aan na hun `update`, dan hebben ze de laatste tel ook gehoord. */
  inLobby(w: HenWorld, hens: readonly GameHen[]): void {
    this.last = this.hen = null;
    const isLast = w.count === 1;
    // Het aftellen is gestopt en er begint niets: dan komen ze terug.
    this.clock = isLast ? 0 : this.clock + w.dt;
    if (!isLast && this.clock > PATIENCE) for (const hen of hens) if (hen.where === 'weg') hen.comeBack(w);
    this.leaving = isLast ? this.leaving + w.dt : 0;
    if (!isLast) return;
    // Bij een toernooi gaan ze in een sliert, met voorop wie het dichtst bij de poort staat.
    const isAlone = hens.length === 1;
    const waiting = hens.filter((hen) => hen.where !== 'weg' && hen.isLoose).sort((a, b) => gapTo(a.walker, GATE) - gapTo(b.walker, GATE));
    const gone = hens.filter(({ where }) => where === 'weg').length;
    for (const [i, hen] of waiting.entries()) {
      if (this.leaving < (gone + i) * QUEUE) break;
      hen.dash(route(hen.walker, isAlone && hen.id === 'hide' ? beforeCage(layout.cages.hide, OUTSIDE) : GATE, w.map));
    }
  }

  /** In de tuin van een ronde. Geeft true terug zolang ze te zien is. */
  inRound(round: RoundInfo, w: HenWorld, hen: GameHen): boolean {
    const { last } = this;
    this.last = round;
    const isEarly = round.phase === 'shed' || round.phase === 'counting';
    if (isEarly && (last?.phase !== round.phase || last.mode !== round.mode)) this.begin(round, w, hen);
    if (this.hen !== hen || (!isEarly && round.phase !== 'leaving')) {
      this.hen = null;
      return false;
    }
    const isOpen = round.phase === 'leaving';
    const { map } = w;
    // Met de deur dicht botst ze ertegenaan. Bij een hek vliegt ze er juist overheen.
    const world = (isOpen || !this.away) && isRoundMap(map) ? { ...w, map: map.start.open } : w;
    if (isOpen && this.away) {
      this.clock += w.dt;
      if (this.clock > AJAR) {
        hen.dash(this.away);
        this.away = null;
      }
    }
    hen.update(world, false);
    if (hen.isAway && !this.away) this.hen = null;
    return this.hen !== null;
  }

  /** Zet haar klaar achter de rest. Wie pas binnenkomt als de deur al open is, ziet haar niet. */
  private begin(round: RoundInfo, w: HenWorld, hen: GameHen): void {
    const { map } = w;
    [this.hen, this.away, this.clock] = [null, null, 0];
    if (!isRoundMap(map)) return;
    const { slots, exit } = map.start;
    const show = SHOWS[map.id];
    if (show) {
      if ('countdown' in round && round.countdown < show.needs) return;
      hen.appear(w, show.from, show.path, show.pace);
    } else {
      const away = AWAY[map.id];
      if (!away) return;
      // Tussen twee rijen dieren door, van zo ver naar achteren als er plek is.
      const lane = exit[0]!.x + Math.abs(slots[1]!.x - slots[0]!.x) / 2;
      const back = Math.min(...slots.map(({ z }) => z));
      const from = [1.2, 0.9, 0.6, 0.35].map((far) => ({ x: lane, z: back - far })).find((spot) => isFree(spot, map, HEN_RADIUS + 0.05)) ?? { x: lane, z: back };
      hen.appear(w, from, [{ x: lane, z: exit[0]!.z - 0.75 }, exit[0]!]);
      this.away = [exit[1]!, ...away];
    }
    this.hen = hen;
  }
}
