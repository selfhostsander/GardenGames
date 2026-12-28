/**
 * De items van de race met RC-auto's. Een item erbij: zet het hier in de lijst met zijn kansen, en vertel bij `useItem` in
 * raceCar.ts of `RaceRound.used` in race.ts wat het doet.
 */
export const RACE_ITEMS = [
  { kind: 'accu', name: 'Volle accu', chance: [21, 24, 27] },
  { kind: 'pot', name: 'Bloempot', chance: [35, 20, 10] },
  { kind: 'laken', name: 'Wapperlaken', chance: [0, 10, 41] },
  { kind: 'slak', name: 'Slakkenspoor', chance: [25, 13, 3] },
  { kind: 'kabouter', name: 'Boze kabouter', chance: [19, 13, 4] },
  { kind: 'mol', name: 'Mollengang', chance: [0, 20, 15] },
] as const satisfies readonly { kind: string; name: string; /** Voorop, midden en achteraan, in procenten. */ chance: readonly [number, number, number] }[];

export type RaceItem = (typeof RACE_ITEMS)[number]['kind'];

export const isRaceItem = (value: unknown): value is RaceItem => RACE_ITEMS.some(({ kind }) => kind === value);
export const raceItemName = (kind: RaceItem): string => RACE_ITEMS.find((item) => item.kind === kind)!.name;

/** Wat er op de baan kan liggen of rijden, en hoeveel seconden. */
export const THING_TIME = { slak: 12, kabouter: 15, mol: 3 } as const;
export type ThingKind = keyof typeof THING_TIME;
export const isThing = (value: unknown): value is ThingKind => typeof value === 'string' && Object.hasOwn(THING_TIME, value);
/** Die leg je achter je neer. Een mol gaat vooruit. */
export const isDropped = (kind: RaceItem): kind is 'slak' | 'kabouter' => kind === 'slak' || kind === 'kabouter';

/** 0 is voorop, 1 is het midden en 2 is achteraan. */
export type PlaceGroup = 0 | 1 | 2;

/** Wie zo weinig meter achter de koploper zit, telt hooguit als midden. */
export const CLOSE_BEHIND = 10;

/** In welke groep je loot. `behind` is hoeveel meter je achter de koploper zit. */
export function placeGroup(place: number, cars: number, behind: number): PlaceGroup {
  if (place === 1 || (place === 2 && cars >= 6)) return 0;
  return place > cars - Math.round(cars / 3) && behind >= CLOSE_BEHIND ? 2 : 1;
}

export function drawItem(group: PlaceGroup, random: () => number): RaceItem {
  let left = random() * RACE_ITEMS.reduce((sum, { chance }) => sum + chance[group], 0);
  for (const { kind, chance } of RACE_ITEMS) {
    left -= chance[group];
    if (left < 0) return kind;
  }
  return 'accu';
}
