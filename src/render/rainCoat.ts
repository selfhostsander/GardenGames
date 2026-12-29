/** Hoe nat een dier van de regen is. Alleen voor het beeld: de spelregels weten hier niets van. */
export interface RainCoat {
  /** Van 0 (droog) tot 1 (drijfnat). */
  wet: number;
  /** Over zoveel seconden schudt het zich uit. */
  next: number;
  /** Zoveel seconden is het nu aan het schudden, of null. */
  shaking: number | null;
  /** Viel er net nog regen op? Wie onder een dak komt, schudt zich daar één keer uit. */
  isHit: boolean;
}

/** Zoveel seconden in de regen tot je drijfnat bent, en zoveel onder een dak tot je weer droog bent. */
export const [SOAK_TIME, DRY_TIME] = [9, 26];
/** Zo lang duurt een keer schudden. */
export const RAIN_SHAKE = 1.1;
/** Van regen word je minder nat dan van een straal uit de slang. */
const MOST = 0.85;
/** Onder een dak schudt een nat dier zich meestal meteen even uit. Dat scheelt zoveel water. */
const SHAKEN_OFF = 0.35;

export const dryCoat = (random: () => number): RainCoat => ({ wet: 0, next: 5 + random() * 9, shaking: null, isHit: false });

/** Eén beeld verder. `rain` is hoe hard het regent, van 0 tot 1. Verandert het oude niet. */
export function weatherCoat({ wet, next, shaking, isHit: wasHit }: RainCoat, rain: number, isDry: boolean, dt: number, random: () => number): RainCoat {
  const hit = isDry ? 0 : rain, isHit = hit > 0.05;
  wet = isHit ? Math.min(MOST, wet + (dt * hit) / SOAK_TIME) : Math.max(0, wet - dt / DRY_TIME);
  if (shaking !== null) {
    if (!isHit) wet = Math.max(0, wet - (dt / RAIN_SHAKE) * SHAKEN_OFF);
    shaking += dt;
    return { wet, next, shaking: shaking < RAIN_SHAKE ? shaking : null, isHit };
  }
  if (wet < 0.25) return { wet, next: Math.max(next, 2), shaking: null, isHit };
  next = wasHit && !isHit ? Math.min(next, 1.2) : next - dt;
  if (next > 0) return { wet, next, shaking: null, isHit };
  return { wet, next: 9 + random() * 14, shaking: 0, isHit };
}

/** Hoe hard het dier nu schudt, van 0 tot 1. */
export const rainShake = ({ shaking }: RainCoat): number => (shaking === null ? 0 : Math.sin((shaking / RAIN_SHAKE) * Math.PI) ** 0.6);
