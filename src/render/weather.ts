import type { GameMap } from '../maps/types';
import type { Weather } from '../sim/weather';

type Color = readonly [r: number, g: number, b: number];

/** Hoe het eruitziet bij dit weer. Alleen getallen, dus tussen twee soorten weer kun je gewoon mengen. */
export interface Look {
  /** Deel van de lucht dat er zo uitziet: regen, mist, storm en nacht. De rest is heldere lucht. */
  sky: readonly [rain: number, mist: number, storm: number, night: number];
  /** Zonlicht en maanlicht, van 0 tot 1. Nooit allebei: er is één lamp, en die schijnt van één kant. */
  sun: number;
  moon: number;
  /** Zoveel lichter dan echt is het in de schaduw. In het donker went een oog, en je moet elkaar kunnen vinden. */
  shade: number;
  /** Kleur van de verte, keer die van heldere lucht. Zie `SKY_EDGE`. */
  haze: Color;
  /** Hoe dik de gewone nevel is, en hoeveel ervan echte mist is. Zie `hazeOf`. */
  thick: number;
  fog: number;
  /** Licht van de hemel op stof, druppels en natte vacht. In de zon is dat 1. */
  air: Color;
  /** Hoe nat alles is, en hoe hard het regent. */
  wet: number;
  rain: number;
  /** Zoveel keer harder waait het. */
  wind: number;
  /** Hoe fel de lampen hun omgeving verlichten. Overdag zie je daar niets van. */
  lamps: number;
  /** Zoveel licht komt er door een raam naar binnen. */
  pane: Color;
}

/** Kleur vlak boven de horizon, per soort lucht. De verte lost daarin op, dus de hemel moet daar precies zo zijn. */
export const SKY_EDGE = {
  sun: [0.342, 0.539, 0.733],
  rain: [0.4, 0.44, 0.48],
  mist: [0.6, 0.63, 0.65],
  storm: [0.088, 0.108, 0.135],
  night: [0.021, 0.033, 0.062],
} as const satisfies Record<Weather, Color>;

const hazeLike = (weather: Weather): Color => {
  const [edge, clear] = [SKY_EDGE[weather], SKY_EDGE.sun];
  return [edge[0] / clear[0], edge[1] / clear[1], edge[2] / clear[2]];
};

export const LOOKS: Record<Weather, Look> = {
  sun: { sky: [0, 0, 0, 0], sun: 1, moon: 0, shade: 1.3, haze: [1, 1, 1], thick: 1, fog: 0, air: [1, 1, 1], wet: 0, rain: 0, wind: 1, lamps: 0, pane: [1, 1, 1] },
  rain: { sky: [1, 0, 0, 0], sun: 0, moon: 0, shade: 1.75, haze: hazeLike('rain'), thick: 1.9, fog: 0, air: [0.95, 0.9, 0.86], wet: 1, rain: 0.7, wind: 1.1, lamps: 0.12, pane: [0.6, 0.62, 0.64] },
  mist: { sky: [0, 1, 0, 0], sun: 0, moon: 0, shade: 1.7, haze: hazeLike('mist'), thick: 1, fog: 1, air: [1.25, 1.15, 1.05], wet: 0.25, rain: 0, wind: 0.35, lamps: 0.12, pane: [0.75, 0.76, 0.78] },
  storm: { sky: [0, 0, 1, 0], sun: 0, moon: 0, shade: 5.2, haze: hazeLike('storm'), thick: 1.7, fog: 0, air: [0.5, 0.52, 0.55], wet: 1, rain: 1, wind: 2.6, lamps: 0.4, pane: [0.27, 0.3, 0.34] },
  night: { sky: [0, 0, 0, 1], sun: 0, moon: 1, shade: 16, haze: hazeLike('night'), thick: 0.8, fog: 0, air: [0.09, 0.13, 0.21], wet: 0, rain: 0, wind: 0.7, lamps: 1, pane: [0.018, 0.028, 0.05] },
};

/** Zoveel seconden duurt het tot het andere weer er helemaal is. */
export const BLEND_TIME = 4;

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const mixAll = <T extends readonly number[]>(a: T, b: T, t: number): T => a.map((value, i) => mix(value, b[i]!, t)) as unknown as T;

/** Zon of maan onderweg. Komt het licht straks van een andere kant, dan gaat het eerst uit en draait de lamp in het donker. */
function lightBetween(a: Look, b: Look, t: number): Pick<Look, 'sun' | 'moon'> {
  if ((a.moon > 0 && b.sun > 0) || (a.sun > 0 && b.moon > 0)) {
    const [before, after] = [Math.max(0, 1 - 2 * t), Math.max(0, 2 * t - 1)];
    return { sun: a.sun * before + b.sun * after, moon: a.moon * before + b.moon * after };
  }
  return { sun: mix(a.sun, b.sun, t), moon: mix(a.moon, b.moon, t) };
}

/** Het beeld tussen twee soorten weer in. */
export function lookBetween(a: Look, b: Look, t: number): Look {
  if (t <= 0) return a;
  if (t >= 1) return b;
  return {
    ...lightBetween(a, b, t),
    sky: mixAll(a.sky, b.sky, t), haze: mixAll(a.haze, b.haze, t), air: mixAll(a.air, b.air, t), pane: mixAll(a.pane, b.pane, t),
    shade: mix(a.shade, b.shade, t), thick: mix(a.thick, b.thick, t), fog: mix(a.fog, b.fog, t), wet: mix(a.wet, b.wet, t), rain: mix(a.rain, b.rain, t),
    wind: mix(a.wind, b.wind, t), lamps: mix(a.lamps, b.lamps, t),
  };
}

/** Schuift van het ene weer naar het andere. Kiest iemand onderweg iets anders, dan gaat het verder vanaf wat je nu ziet. */
export class WeatherBlend {
  look: Look;
  private from: Look;
  private at = 1;

  constructor(public weather: Weather = 'sun') {
    this.look = this.from = LOOKS[weather];
  }

  /** Hoe ver we zijn, van 0 tot 1, met een rustig begin en eind. */
  get share(): number {
    return this.at * this.at * (3 - 2 * this.at);
  }

  get isDone(): boolean {
    return this.at >= 1;
  }

  /** Geeft terug of er iets verandert. */
  set(weather: Weather, instant = false): boolean {
    if (weather === this.weather && (this.isDone || !instant)) return false;
    this.weather = weather;
    this.from = this.look;
    this.at = instant ? 1 : 0;
    if (instant) this.look = LOOKS[weather];
    return true;
  }

  update(dt: number): void {
    if (this.isDone) return;
    this.at = Math.min(1, this.at + dt / BLEND_TIME);
    this.look = lookBetween(this.from, LOOKS[this.weather], this.share);
  }
}

/** Hoe dik gewone nevel is: op 60 meter zie je ongeveer half zo veel. */
export const HAZE = 0.0092;
/** In de mist verdwijnt wat zo ver weg staat, als deel van de tuin van hoek tot hoek, bijna helemaal. */
const LOST_AT = 1.15;

/**
 * Hoe dik de lucht is. Mist hoort bij de maat van de tuin: overal zie je wat dichtbij is goed, en de overkant nog net. Dit
 * hangt niet af van de kwaliteit van het beeld, dus niemand ziet verder dan een ander.
 */
export function hazeOf({ thick, fog }: Look, { bounds: { minX, maxX, minZ, maxZ }, haze = 1, mist = 1 }: Pick<GameMap, 'bounds' | 'haze' | 'mist'>): number {
  const across = Math.hypot(maxX - minX, maxZ - minZ);
  return mix(HAZE * haze * thick, (1.2 * mist) / (LOST_AT * across), fog);
}
