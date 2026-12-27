import type { Store } from '../storage';

const KEY = 'garden-games-words';
/** Na zoveel keer drukken ken je het teken, en gaat het woord eronder weg. */
export const WORD_USES = 3;

/** Onthoudt per knop hoe vaak je hem gebruikte, zodat het woord er alleen de eerste keren bij staat. */
export class ButtonWords {
  private readonly uses: Record<string, unknown>;

  constructor(private readonly store: Store) {
    const saved = store.read(KEY);
    this.uses = typeof saved === 'object' && saved !== null && !Array.isArray(saved) ? { ...saved } : {};
  }

  shows(button: string): boolean {
    return this.count(button) < WORD_USES;
  }

  used(button: string): void {
    if (!this.shows(button)) return;
    this.uses[button] = this.count(button) + 1;
    this.store.write(KEY, this.uses);
  }

  private count(button: string): number {
    const count = this.uses[button];
    return typeof count === 'number' && count > 0 ? count : 0;
  }
}
