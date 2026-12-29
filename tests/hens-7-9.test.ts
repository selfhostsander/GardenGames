import { afterEach, describe, expect, it, vi } from 'vitest';
import { Vector3, type Mesh } from 'three';
import { garden, layout } from '../src/maps/garden';
import { CAGE } from '../src/maps/layout';
import type { GameHen } from '../src/render/hens/hen';
import type { RaceHen } from '../src/render/hens/race';
import { CAR, Planner } from '../src/render/hens/raceDrive';
import { isFree } from '../src/render/hens/route';
import type { HenGuest } from '../src/render/hens/world';
import { isOver } from '../src/sim/shape';
import { GRAVITY, wrapAngle } from '../src/sim/pigeon';
import { CRATE } from '../src/render/hens/tournamentGear';
import { seededRandom } from '../src/render/textures';
import { HenTest } from './henWorld';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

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

  it('heeft plek voor al haar kunstjes, en rijdt haar acht om de voerbak Dier heen', () => {
    const test = new HenTest('race', true);
    const { x, z } = layout.bowls.animal;
    let [around, last] = [0, NaN];
    let nearest = Infinity;
    test.run(70, ({ walker }) => {
      nearest = Math.min(nearest, Math.hypot(walker.x - x, walker.z - z));
      const angle = Math.atan2(walker.x - x, walker.z - z);
      if (!Number.isNaN(last)) around += wrapAngle(angle - last);
      last = angle;
    });
    expect(Math.abs(around)).toBeGreaterThan(Math.PI * 1.9);
    expect(nearest).toBeGreaterThan(CAR.half + 0.35);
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
        if (hit) expect.fail(`${hen.where} op ${at.x.toFixed(2)}, ${at.z.toFixed(2)}`);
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

  it('vindt vanuit elke stand een weg, hoe vaak en wanneer je ook wisselt, en rekent daar maar af en toe en weinig aan', () => {
    const planner = new Planner();
    const checks = vi.spyOn(Planner.prototype, 'short');
    let [frames, searching, most] = [0, 0, 0];
    for (let seed = 0; seed < 12; seed++) {
      const random = seededRandom(seed);
      const test = new HenTest('race', false, { simple: seed % 2 === 1 });
      const hen = test.hen as RaceHen;
      let last = { ...axle(hen), slip: 0 };
      for (let i = 0; i < 40; i++) {
        test.chosen = !test.chosen;
        const goal = test.chosen ? 'start' : 'kooi';
        const since = test.time;
        let arrived = false;
        checks.mockClear();
        test.run(0.1 + random() ** 2 * 14, () => {
          arrived ||= hen.where === goal;
          const label = `reeks ${seed}, wissel ${i}, na ${(test.time - since).toFixed(1)} s ${hen.where}`;
          if (test.time - since > 12) expect(arrived, label).toBe(true);
          const now = { ...axle(hen), slip: hen.drive.slip };
          const middle = last.yaw + wrapAngle(now.yaw - last.yaw) / 2;
          const [dx, dz] = [now.x - last.x, now.z - last.z];
          // Ze verspringt nooit, dus de noodoplossing komt er niet aan te pas.
          expect(Math.hypot(dx, dz), label).toBeLessThan(0.06);
          if (now.slip === 0 && last.slip === 0) expect(Math.abs(Math.cos(middle) * dx - Math.sin(middle) * dz) / DT, label).toBeLessThan(0.002);
          last = now;
          frames++;
          if (checks.mock.calls.length > 0) searching++;
          most = Math.max(most, checks.mock.calls.length);
          checks.mockClear();
          expect(planner.short(hen.drive, garden), label).toBeLessThan(0.02);
          checks.mockClear();
        });
      }
    }
    // Honderd plekken narekenen kost hier nog geen drie milliseconden, en in bijna alle beelden doet ze het niet.
    expect(most).toBeLessThan(140);
    expect(searching / frames).toBeLessThan(0.02);
  }, 60_000);

  it('zit ze echt klem, dan probeert ze het rustig en staat ze na een tijdje toch op haar plek', () => {
    const test = new HenTest('race', true).run(1);
    const hen = test.hen as RaceHen;
    const { x, z } = hen.walker;
    const walls = [[0.45, 0], [-0.45, 0], [0, 0.5], [0, -0.5]].map(([dx, dz]) => ({ kind: 'circle' as const, x: x + dx!, z: z + dz!, r: 0.12, height: 1 }));
    test.world.map = { ...garden, colliders: [...garden.colliders, ...walls] };
    test.chosen = false;
    const checks = vi.spyOn(Planner.prototype, 'short');
    let most = 0;
    test.run(25, () => {
      most = Math.max(most, checks.mock.calls.length);
      checks.mockClear();
    });
    expect(hen.where).toBe('kooi');
    expect(most).toBeLessThan(140);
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

describe('de parkourkip', () => {
  /** Haar kruin, in de tuin. Daar staat ze op bij een kopstand. */
  const crown = (hen: GameHen) => hen.rig.worldOf('head', [0, 0.46, -0.135]).clone();
  const isUpright = ({ rig }: GameHen) => rig.tip === 0 && rig.roll === 0 && rig.whirl === 0;

  it('staat op haar kop zonder te schuiven, doet salto\'s, en heeft ook rustige momenten', () => {
    const test = new HenTest('parkour', true);
    let [headstand, still, flips, last] = [0, 0, 0, 0];
    let pinned: Vector3 | null = null;
    let slid = 0;
    test.run(60, (hen) => {
      const { tip } = hen.rig;
      if (hen.rig.air > 0.25 && tip > 3 && last <= 3) flips++;
      const upside = tip > 2.45 && tip < 2.95 && hen.rig.air < 0.08;
      if (upside) {
        headstand++;
        const now = crown(hen);
        pinned ??= now;
        slid = Math.max(slid, Math.hypot(now.x - pinned.x, now.z - pinned.z));
      } else pinned = null;
      if (isUpright(hen) && hen.rig.air < 0.01 && hen.walker.speed < 0.05) still++;
      last = tip;
    });
    expect(headstand * DT).toBeGreaterThan(8);
    expect(slid).toBeLessThan(0.05);
    expect(flips).toBeGreaterThanOrEqual(1);
    expect(still * DT).toBeGreaterThan(12);
  });

  it('valt in elke sprong even snel als al het andere in de tuin', () => {
    const test = new HenTest('parkour', true);
    const heights: number[] = [];
    test.run(40, (hen) => heights.push(hen.rig.tip > 0.3 && hen.rig.tip < 6 && hen.rig.air > 0.12 ? hen.rig.air : NaN));
    let checked = 0;
    for (let i = 2; i < heights.length; i++) {
      const fall = (heights[i]! - 2 * heights[i - 1]! + heights[i - 2]!) / DT ** 2;
      if (Number.isNaN(fall)) continue;
      expect(fall).toBeCloseTo(-GRAVITY, 0);
      checked++;
    }
    expect(checked).toBeGreaterThan(15);
  });

  it('komt altijd eerst overeind als ze ineens naar huis moet', () => {
    for (let after = 0.5; after < 32; after += 1.7) {
      const test = new HenTest('parkour', true).run(after);
      test.chosen = false;
      let last = { ...test.hen.walker };
      test.run(9, (hen) => {
        // Lopen doet ze alleen rechtop, of met een salto in de lucht.
        if (hen.where === 'terug' && hen.walker.speed > 0.3 && hen.rig.air < 0.01) expect(isUpright(hen)).toBe(true);
        expect(Math.hypot(hen.walker.x - last.x, hen.walker.z - last.z)).toBeLessThan(0.09);
        last = { ...hen.walker };
      });
      expect(test.hen.where).toBe('kooi');
    }
  });

  it('rolt of springt nergens doorheen, ook niet door wie er bij haar staat', () => {
    const test = new HenTest('parkour', true);
    test.run(45, ({ walker, rig }) => {
      if (rig.air < 0.06) expect(isFree(walker, garden, 0.12)).toBe(true);
    });
    // Er staat iemand vlak voor haar: dan is er geen plaats voor een kunstje die kant op.
    const crowded = new HenTest('parkour', true, { guests: [guest(layout.henSpot.x + 0.1, layout.henSpot.z + 0.6)] });
    crowded.run(20, ({ walker }) => expect(Math.hypot(walker.x - layout.henSpot.x - 0.1, walker.z - layout.henSpot.z - 0.6)).toBeGreaterThan(0.25));
  });

  it('telt op haar kop en op haar poten precies één keer per seconde mee', () => {
    for (const after of [4, 10.5, 16]) {
      const test = new HenTest('parkour', true).run(after);
      for (let count = 5; count > 0; count--) {
        test.world.count = count;
        test.run(1);
      }
      expect(test.sounds.filter(({ sound }) => sound === 'tel')).toHaveLength(5);
    }
  });
});

describe('de toernooikip', () => {
  const cape = (hen: GameHen) => (hen.props.getObjectByName('mantel') as Mesh).geometry.attributes.position!;

  it('houdt haar mantel heel, op haar rug en boven het gras, wat ze ook doet', () => {
    const test = new HenTest('tournament', true, { guests: [guest(0.2, 1.4)] });
    const check = (hen: GameHen) => {
      const spots = cape(hen);
      const back = { x: Math.sin(hen.walker.yaw), z: Math.cos(hen.walker.yaw) };
      for (let i = 0; i < spots.count; i++) {
        const [x, y, z] = [spots.getX(i), spots.getY(i), spots.getZ(i)];
        const away = Math.hypot(x - hen.walker.x, z - hen.walker.z);
        // Hij komt nooit voor haar borst te hangen.
        const behind = (x - hen.walker.x) * back.x + (z - hen.walker.z) * back.z;
        // Voor elk punt in elk beeld `expect` aanroepen duurt langer dan de hele kip, dus alleen als het misgaat.
        if (away < 0.62 && y > hen.rig.floor && behind > -0.32) continue;
        expect(away).toBeLessThan(0.62);
        expect(y).toBeGreaterThan(hen.rig.floor);
        expect(behind).toBeGreaterThan(-0.32);
      }
    };
    test.run(25, check);
    test.hen.startle({ ...test.world, time: test.time }, { x: 0.6, z: 0.6 });
    test.run(5, check);
    test.chosen = false;
    test.run(8, check);
  });

  it('houdt haar mantel in de kooi binnen de tralies', () => {
    const test = new HenTest('tournament', false);
    const { x, z, turn } = layout.cages.tournament;
    test.run(20, (hen) => {
      const spots = cape(hen);
      for (let i = 0; i < spots.count; i++) {
        const [dx, dz] = [spots.getX(i) - x, spots.getZ(i) - z];
        const [aside, deep] = [Math.abs(dx * Math.cos(turn) - dz * Math.sin(turn)), Math.abs(dx * Math.sin(turn) + dz * Math.cos(turn))];
        if (aside < CAGE.width / 2 && deep < CAGE.depth / 2) continue;
        expect(aside).toBeLessThan(CAGE.width / 2);
        expect(deep).toBeLessThan(CAGE.depth / 2);
      }
    });
  });

  it('gooit af en toe confetti, en ruimt die ook weer op', () => {
    const test = new HenTest('tournament', true);
    const flakes = test.hen.props.getObjectByName('snippers')!;
    let [seen, gone] = [0, 0];
    test.run(90, () => (flakes.visible ? seen++ : gone++));
    expect(seen * DT).toBeGreaterThan(4);
    expect(gone).toBeGreaterThan(5 / DT);
    const calm = new HenTest('tournament', true, { calm: true }).run(60);
    expect(calm.sounds.some(({ sound }) => sound === 'confetti')).toBe(false);
  });

  it('blijft bij Start op haar kistje, met de beker in de lucht', () => {
    const test = new HenTest('tournament', true).run(1);
    const cup = test.hen.rig.stand.getObjectByName('beker')!;
    let high = 0;
    test.run(40, ({ walker, rig }) => {
      expect(Math.hypot(walker.x - layout.henSpot.x, walker.z - layout.henSpot.z)).toBeLessThan(0.12);
      expect(rig.floor).toBeCloseTo(CRATE.height, 1);
      if (cup.getWorldPosition(new Vector3()).y > rig.floor + 0.42) high++;
    });
    expect(high * DT).toBeGreaterThan(20);
  });

  it('proost precies één keer per seconde bij het aftellen', () => {
    const test = new HenTest('tournament', true).run(6);
    for (let count = 5; count > 0; count--) {
      test.world.count = count;
      test.run(1);
    }
    expect(test.sounds.filter(({ sound }) => sound === 'tel')).toHaveLength(5);
  });
});
