import type { GameMode, RoundInfo } from '../sim/modes';
import { falcon } from './falcon';
import { hideHouse } from './hideHouse';
import { orchard, petrykOrchard } from './orchard';
import type { GameMap, PodiumSpot } from './types';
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
} satisfies Record<GameMode, PartyMap>;

/** De tuin van een ronde zoals hij nu is. Bij Petryk hoort daar ook bij waar het kindje staat. */
export const mapOf = (round: RoundInfo): GameMap =>
  (round.mode === 'petryk' ? roundMaps.petryk.petryk.places[round.child]! : roundMaps[round.mode]);
