import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHOICES, type GameChoice } from '../src/sim/modes';
import { gapTo } from '../src/sim/walker';
import { CoopTest, hits } from './henWorld';

/** Hoe dicht twee losse kippen bij elkaar zijn, vergeleken met hoe breed ze samen zijn. Een kip in haar kooi telt niet mee. */
const tightest = ({ coop }: CoopTest): number => {
  const loose = [...coop.hens.values()].filter((hen) => hen.isLoose);
  return Math.min(Infinity, ...loose.flatMap((a, i) => loose.slice(i + 1).map((b) => gapTo(a.walker, b.walker) / (a.girth + b.girth))));
};

/**
 * Wisselt van elk van deze kippen naar alle andere, en kijkt of ze elkaar dan niet raken. Samen is dat 72 keer negen kippen
 * nabouwen. Daarom staat het in drie bestanden, want alleen die lopen naast elkaar.
 */
export function testSwitching(choices: readonly GameChoice[]): void {
  afterEach(() => vi.unstubAllGlobals());

  describe('alle kippen samen', () => {
    it.each(choices)('raken elkaar niet als je van %s wisselt', (from) => {
      const tight: string[] = [];
      const all: number[] = [];
      for (const to of CHOICES) {
        if (from === to) continue;
        const test = new CoopTest(from).run(1.5);
        test.state = { ...test.state, choice: to };
        let least = Infinity;
        test.run(9, () => {
          least = Math.min(least, tightest(test));
          for (const hen of test.coop.hens.values()) expect(hits(hen)).toBeUndefined();
        }, 1 / 30);
        all.push(least);
        if (least < 1) tight.push(`${from} > ${to}: ${least.toFixed(2)}`);
        expect(test.chosen.where, `${from} > ${to}`).toBe('start');
        expect(test.coop.hens.get(from)!.where, `${from} > ${to}`).toBe('kooi');
      }
      // Bijna altijd lopen er echt twee tegelijk los.
      expect(all.filter(Number.isFinite).length).toBeGreaterThanOrEqual(7);
      expect(tight).toEqual([]);
    });
  });
}
