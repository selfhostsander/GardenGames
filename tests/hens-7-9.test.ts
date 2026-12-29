import { afterEach, describe, expect, it, vi } from 'vitest';
import { garden, layout } from '../src/maps/garden';
import type { RaceHen } from '../src/render/hens/race';
import { CAR } from '../src/render/hens/raceDrive';
import type { HenGuest } from '../src/render/hens/world';
import { isOver } from '../src/sim/shape';
import { wrapAngle } from '../src/sim/pigeon';
import { HenTest } from './henWorld';

afterEach(() => vi.unstubAllGlobals());

const DT = 1 / 60;
const guest = (x: number, z: number, more: Partial<HenGuest> = {}): HenGuest => ({ id: 1, x, y: 0, z, yaw: 0, pecks: 0, ready: false, ...more });

describe('de racekip', () => {
  /** Het midden van de achteras zoals je het ziet, dus met een uitgebroken achterkant erbij. */
  const axle = ({ walker: { x, z, yaw } }: RaceHen) => ({ x: x + Math.sin(yaw) * CAR.back, z: z + Math.cos(yaw) * CAR.back, yaw });

  it('schuift nooit zijwaarts en draait nooit op de plek, behalve in haar slip', () => {
    const test = new HenTest('race');
    const hen = test.hen as RaceHen;
    let last = { ...axle(hen), rolled: hen.drive.rolled, slip: 0 };
    let [slipped, turned] = [0, 0];
    const check = () => {
      const now = { ...axle(hen), rolled: hen.drive.rolled, slip: hen.drive.slip };
      const middle = last.yaw + wrapAngle(now.yaw - last.yaw) / 2;
      const [dx, dz] = [now.x - last.x, now.z - last.z];
      const aside = Math.cos(middle) * dx - Math.sin(middle) * dz;
      const ahead = -Math.sin(middle) * dx - Math.cos(middle) * dz;
      if (now.slip === 0 && last.slip === 0) {
        expect(Math.abs(aside) / DT, 'opzij in meters per seconde').toBeLessThan(0.002);
        // De wielen draaien precies zo ver als de auto rijdt, ook achteruit.
        expect(now.rolled - last.rolled).toBeCloseTo(ahead, 4);
        // Hoeksnelheid is snelheid maal tan(stuurhoek) gedeeld door de wielbasis, en nooit krapper dan de wielen toelaten.
        const spin = wrapAngle(now.yaw - last.yaw);
        expect(spin).toBeCloseTo((ahead * Math.tan(hen.drive.steer)) / CAR.base, 4);
        expect(Math.abs(spin)).toBeLessThan((Math.abs(ahead) * Math.tan(CAR.steer)) / CAR.base + 1e-6);
        turned += Math.abs(spin);
      } else slipped += DT;
      last = now;
    };
    for (const [chosen, seconds] of [[false, 4], [true, 60], [false, 9], [true, 2.1], [false, 1], [true, 7], [false, 10]] as const) {
      test.chosen = chosen;
      test.run(seconds, check);
    }
    expect(hen.where).toBe('kooi');
    expect(turned).toBeGreaterThan(10);
    // De slip zit er echt in, maar blijft een kunstje.
    expect(slipped).toBeGreaterThan(0.5);
    expect(slipped).toBeLessThan(8);
  });

  it('raakt met geen hoek van de auto iets in de tuin, en past door haar deurtje', () => {
    const test = new HenTest('race');
    const hen = test.hen as RaceHen;
    const own = layout.cages.race;
    const rest = garden.colliders.filter((c) => Math.hypot(c.x - own.x, c.z - own.z) > 0.05);
    const check = () => {
      const { x, z, yaw } = hen.walker;
      for (const far of [-CAR.long, 0, CAR.long]) for (const side of [-CAR.half, CAR.half]) {
        const at = { x: x - Math.sin(yaw) * far + Math.cos(yaw) * side, z: z - Math.cos(yaw) * far - Math.sin(yaw) * side };
        const hit = rest.find((c) => c.height > 0.1 && (c.base ?? 0) < 0.4 && isOver(c, at.x, at.z, 0));
        expect(hit && `${hen.where} op ${at.x.toFixed(2)}, ${at.z.toFixed(2)}`).toBeUndefined();
        const [dx, dz] = [at.x - own.x, at.z - own.z];
        const [right, front] = [dx * Math.cos(own.turn) - dz * Math.sin(own.turn), dx * Math.sin(own.turn) + dz * Math.cos(own.turn)];
        if (Math.abs(front) < 0.4 && Math.abs(right) < 0.34) expect(Math.abs(right), 'in het deurtje').toBeLessThan(0.28);
      }
    };
    for (let i = 0; i < 12; i++) {
      test.chosen = i % 2 === 0;
      test.run(test.chosen ? 9 + i * 1.7 : 1.3 + i * 0.9, check);
    }
    test.chosen = false;
    test.run(10, check);
    expect(hen.where).toBe('kooi');
  });

  it('remt voor wie in de weg staat, toetert, en rijdt door als het vrij is', () => {
    const test = new HenTest('race', true, { guests: [guest(-0.3, 1.18)] });
    const hen = test.hen as RaceHen;
    let nearest = Infinity;
    test.run(20, () => {
      const { x, z, yaw } = hen.walker;
      // Afstand van de speler tot de rand van de auto.
      const [dx, dz] = [-0.3 - x, 1.18 - z];
      const [far, side] = [-Math.sin(yaw) * dx - Math.cos(yaw) * dz, Math.cos(yaw) * dx - Math.sin(yaw) * dz];
      nearest = Math.min(nearest, Math.hypot(Math.max(0, Math.abs(far) - CAR.long), Math.max(0, Math.abs(side) - CAR.half)));
    });
    expect(nearest).toBeGreaterThan(0.1);
    // Loopt er iemand het rondje in terwijl ze rijdt, dan staat ze er op tijd voor stil.
    test.world.guests = [];
    let waited = false;
    for (let i = 0; i < 40 && !waited; i++) {
      test.run(0.5);
      if (hen.drive.speed < 1.2) continue;
      const at = hen.drive.track!.at(Math.min(hen.drive.track!.length, hen.drive.done + 1.3));
      test.world.guests = [guest(at.x, at.z)];
      test.sounds.length = 0;
      test.run(1.6);
      expect(Math.hypot(hen.walker.x - at.x, hen.walker.z - at.z)).toBeGreaterThan(CAR.long + 0.1);
      expect(Math.abs(hen.drive.speed)).toBeLessThan(0.05);
      expect(test.sounds.some(({ sound }) => sound === 'toeter')).toBe(true);
      waited = true;
    }
    expect(waited).toBe(true);
    test.world.guests = [];
    test.run(12);
    expect(Math.hypot(hen.walker.x - layout.henSpot.x, hen.walker.z - layout.henSpot.z)).toBeLessThan(2.6);
  });

  it('rijdt vooruit langs opgegeven punten als het spel begint', () => {
    for (const waits of [0.4, 6, 14]) {
      const test = new HenTest('race', true).run(waits);
      const hen = test.hen as RaceHen;
      hen.dash([{ x: 0.2, z: 1.7 }, { x: -2.4, z: 1.2 }]);
      let near = Infinity;
      test.run(6, ({ walker }) => (near = Math.min(near, Math.hypot(walker.x - 0.2, walker.z - 1.7))));
      expect(near).toBeLessThan(0.3);
      expect(Math.hypot(hen.walker.x + 2.4, hen.walker.z - 1.2)).toBeLessThan(0.3);
    }
  });

  it('piept hooguit één keer per driekwart seconde bij het achteruitrijden', () => {
    const test = new HenTest('race', true).run(1);
    test.chosen = false;
    test.run(8);
    const beeps = test.sounds.filter(({ sound }) => sound === 'achteruit').map(({ time }) => time);
    expect(beeps.length).toBeGreaterThan(1);
    for (let i = 1; i < beeps.length; i++) expect(beeps[i]! - beeps[i - 1]!).toBeGreaterThan(0.75);
  });
});
