/**
 * Alle RC-auto's waar je mee kunt racen. Ze zijn even groot en rijden even goed: je kiest alleen hoe je eruitziet.
 * Een auto erbij: zet hem hier neer en geef hem een ontwerp in src/render/cars/designs.ts.
 */
export const CARS = [
  { kind: 'buggy', name: 'Zandhaas', about: 'Lichte buggy met een kooi van buizen en grove banden. Gek op kuilen.' },
  { kind: 'monster', name: 'Stamper', about: 'Monstertruck op reuzenwielen, met lange veren en twee rookpijpen.' },
  { kind: 'oldtimer', name: 'Opoe', about: 'Deftige oldtimer met ronde spatborden, spaakwielen en een grille die altijd gepoetst is.' },
  { kind: 'racer', name: 'Flits', about: 'Platte raceauto met een grote vleugel. Lijkt al hard te gaan als hij stilstaat.' },
  { kind: 'pickup', name: 'Sjouwer', about: 'Hoekige pick-up met gereedschap in de laadbak. Niet stuk te krijgen.' },
  { kind: 'tractor', name: 'Knol', about: 'Trekkertje met enorme achterwielen, een schoorsteen en altijd wat modder.' },
] as const;

export type CarKind = (typeof CARS)[number]['kind'];

/** De botsvorm in meters, voor elke auto gelijk. Antenne, vlam, staart en oren tellen niet mee. */
export const CAR_SIZE = { length: 0.85, width: 0.55 } as const;

/** Acht kleuren die je ook van achteren en van ver uit elkaar houdt, één per speler. */
export const CAR_COLORS = ['#d3352b', '#2a69c4', '#f0b21d', '#2f9a4a', '#e8742a', '#7e479e', '#e6699f', '#22a7a8'] as const;
