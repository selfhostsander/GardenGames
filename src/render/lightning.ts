/** Zoveel seconden zit er minstens en hoogstens tussen twee bliksems. Vaker is niet goed voor je ogen. */
export const REST = { least: 7, most: 17 } as const;
/** Het licht komt in dit deel van een seconde op en zakt daarna rustig weg. Eén keer: nooit flikkeren. */
const [RISE, FALL] = [0.09, 0.32];
/** Hierna zie je er niets meer van. */
const LENGTH = 1.6;
/** Zo snel gaat geluid, in meters per seconde. */
const SOUND = 340;

export interface Strike {
  /** Hoe ver weg, in meters. De donder komt zoveel later. */
  far: number;
  /** Welke kant op, in radialen. */
  turn: number;
  seed: number;
}

/** Hoe licht de bliksem de lucht maakt, zoveel seconden na de inslag. Van 0 tot 1. */
export function flashAt(age: number): number {
  if (age < 0 || age > LENGTH) return 0;
  if (age < RISE) return Math.sin((age / RISE) * Math.PI / 2);
  // Loopt op het eind precies naar nul.
  return Math.exp(-(age - RISE) / FALL) * (1 - (age - RISE) / (LENGTH - RISE));
}

/** Bepaalt wanneer het bliksemt en dondert. Wie weinig beweging wil zien, hoort alleen de donder. */
export class Lightning {
  private wait: number;
  private age = Infinity;
  private strike: Strike | null = null;
  private readonly thunders: { left: number; strike: Strike }[] = [];

  constructor(private readonly random: () => number = Math.random) {
    this.wait = 2 + random() * 5;
  }

  /** Hoe licht het nu is, en waar de schicht staat zolang je hem ziet. */
  flash = 0;
  get shown(): { strike: Strike; age: number } | null {
    return this.strike && this.age < 0.5 ? { strike: this.strike, age: this.age } : null;
  }

  /** `power` is hoeveel storm het is, van 0 tot 1. Geeft de donder terug die nu begint. */
  update(dt: number, power: number, calm: boolean): Strike | null {
    this.age += dt;
    if (power > 0.8) this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = REST.least + this.random() * (REST.most - REST.least);
      const strike = { far: 350 + this.random() ** 1.5 * 1700, turn: this.random() * Math.PI * 2, seed: this.random() };
      this.thunders.push({ left: strike.far / SOUND, strike });
      if (!calm) [this.strike, this.age] = [strike, 0];
    }
    // Een inslag ver weg geeft minder licht.
    this.flash = this.strike && !calm ? flashAt(this.age) * power * (1 - this.strike.far / 4000) : 0;
    for (const thunder of this.thunders) thunder.left -= dt;
    return this.thunders[0] && this.thunders[0].left <= 0 ? this.thunders.shift()!.strike : null;
  }

  clear(): void {
    this.flash = 0;
    this.strike = null;
    this.thunders.length = 0;
  }
}
