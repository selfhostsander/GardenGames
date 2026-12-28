import type { Store } from './storage';

const KEY = 'garden-games-best-times';

const isTime = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

/** Je beste tijd op elke parkourbaan, in tienden van seconden. Alleen in je eigen browser: niemand anders hoort hem. */
export class BestTimes {
  constructor(private readonly store: Store) {}

  /** `map` is het id van de tuin. */
  of(map: string): number | null {
    const time = this.all[map];
    return isTime(time) ? time : null;
  }

  /** Bewaart de tijd als die sneller is. */
  add(map: string, time: number): void {
    const best = this.of(map);
    if (isTime(time) && (best === null || time < best)) this.store.write(KEY, { ...this.all, [map]: time });
  }

  private get all(): Record<string, unknown> {
    const saved = this.store.read(KEY);
    return typeof saved === 'object' && saved !== null && !Array.isArray(saved) ? { ...saved } : {};
  }
}
