/**
 * Alles in beeld is solide, behalve wat hier staat. Elke uitzondering heeft een reden.
 * De test in tests/solid.test.ts faalt als er iets anders staat waar je doorheen kunt.
 * Wat plat op de grond ligt, zoals het kleed, de deurmat en schaduwvlekken, hoeft hier niet bij.
 */
export const LOOSE = {
  grass: 'gras buigt mee',
  leaves: 'bladeren en bloemen buigen mee; de kern van de plant en de heg zelf zijn wel solide',
  cords: 'touw, snoer en lampjes zijn te dun',
  flame: 'vlammen en vonken uit een uitlaat zijn alleen licht',
  race: 'nestkastjes, accu\'s en wat er op de racebaan ligt: daar rijd je juist doorheen, en dan gebeurt er iets',
  hose: 'een tuinslang is dun en buigzaam, dus je duwt hem zo opzij',
  wash: 'wasgoed waait opzij, dus je loopt er gewoon onderdoor',
  hatch: 'het deurtje van een kippenhok klapt open tot boven je kop',
  water: 'door de ondiepe vijver kun je waden',
} as const;

export type Loose = keyof typeof LOOSE;
