import { DataUtils } from 'three';

/** Rekenwerk dat je in stukjes kunt doen: bij elke `yield` mag het even wachten. */
export type Work<T> = Generator<void, T, void>;

/** Doet het hele werk in één keer. */
export function allOf<T>(work: Work<T>): T {
  for (;;) {
    const { done, value } = work.next();
    if (done) return value as T;
  }
}

/** Maakt van gewone getallen de halve die de videokaart in een plaatje wil. Bij een heel lichtraster zijn dat er bijna een miljoen. */
export function* halves(values: Float32Array): Work<Uint16Array> {
  const out = new Uint16Array(values.length);
  for (let i = 0; i < values.length; i++) {
    if (i % 8192 === 0) yield;
    out[i] = DataUtils.toHalfFloat(values[i]!);
  }
  return out;
}

/** Werk per tuin dat één keer moet gebeuren, elk beeld een klein stukje. Zo hapert er niets als het weer verandert. */
export class Slowly<T> {
  private readonly known = new Map<string, T>();
  private busy: { key: string; work: Work<T> } | null = null;

  constructor(private readonly budget = 3) {}

  /** Geeft het resultaat, of null als het nog niet af is. Met `hurry` is het altijd af. */
  get(key: string, begin: () => Work<T>, hurry: boolean): T | null {
    const known = this.known.get(key);
    if (known !== undefined) return known;
    if (this.busy?.key !== key) this.busy = { key, work: begin() };
    const { work } = this.busy;
    const end = performance.now() + this.budget;
    do {
      const { done, value } = work.next();
      if (!done) continue;
      this.busy = null;
      this.known.set(key, value as T);
      return value as T;
    } while (hurry || performance.now() < end);
    return null;
  }
}
