import type { GameMode, RoundInfo } from '../sim/modes';
import { falcon } from './falcon';
import { hideHouse } from './hideHouse';
import { orchard, petrykOrchard } from './orchard';
import { race } from './race';
import type { GameMap, PodiumSpot } from './types';
import { wheat } from './wheat';
import { yard } from './yard';

/** Een tuin voor een ronde. Alleen de plek van het podium hoeft hij op te geven, de rest van dat feest gaat vanzelf. */
type PartyMap = GameMap & { podium: PodiumSpot };

/** Op welke map je elke gamemode speelt. Een andere map kies je alleen hier; host en gast gebruiken allebei deze lijst. */
export const roundMaps = {
  impostor: orchard,
  petryk: petrykOrchard,
  hide: hideHouse,
  ffa: yard,
  tag: falcon,
  light: wheat,
  race,
} satisfies Record<GameMode, PartyMap>;

/** De tuin van een ronde zoals hij nu voor jou is: bij Petryk met het kindje op zijn plek, en bij Red light, green light met of zonder hek. */
export function mapOf(round: RoundInfo): GameMap {
  if (round.mode === 'petryk') return roundMaps.petryk.petryk.places[round.child]!;
  if (round.mode !== 'light') return roundMaps[round.mode];
  const { start, race } = roundMaps.light;
  if (round.phase === 'counting') return roundMaps.light;
  return round.runners.some(({ body, state }) => body === round.bodyId && state === 'safe') ? race.home : start.open;
}
