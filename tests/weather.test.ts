import { describe, expect, it } from 'vitest';
import { garden, layout } from '../src/maps/garden';
import { nightSpots } from '../src/maps/nightSpots';
import { roundMaps } from '../src/maps/rounds';
import { isSheltered, rainLands } from '../src/maps/shelter';
import { nearestOn } from '../src/maps/track';
import type { GameMap } from '../src/maps/types';
import { measureLamps } from '../src/render/lampField';
import { flashAt, Lightning, REST } from '../src/render/lightning';
import { DRY_TIME, dryCoat, rainShake, SOAK_TIME, weatherCoat, type RainCoat } from '../src/render/rainCoat';
import { measureRain } from '../src/render/rainMap';
import { BLEND_TIME, hazeOf, LOOKS, lookBetween, WeatherBlend } from '../src/render/weather';
import { isOver } from '../src/sim/shape';
import { isWeather, WEATHERS } from '../src/sim/weather';
import { Vector3 } from 'three';
import { seeded } from './seeded';

const maps: Record<string, GameMap> = { lobby: garden, ...roundMaps };
const STEP = 1 / 60;

describe('droog staan', () => {
  it('weet per tuin een plek in de open lucht en een plek onder een dak', () => {
    const dry: Record<keyof typeof maps, readonly [x: number, y: number, z: number]> = {
      hide: [8.1, 0, 4.5],
      impostor: [roundMaps.impostor.start.slots[0]!.x, 0, roundMaps.impostor.start.slots[0]!.z],
      petryk: [roundMaps.petryk.start.slots[0]!.x, 0, roundMaps.petryk.start.slots[0]!.z],
      ffa: [roundMaps.ffa.start.slots[0]!.x, 0, roundMaps.ffa.start.slots[0]!.z],
      race: [roundMaps.race.start.slots[0]!.x, 0, roundMaps.race.start.slots[0]!.z],
    };
    for (const [name, [x, y, z]] of Object.entries(dry)) expect(isSheltered(maps[name]!, x, y + maps[name]!.terrain(x, z), z), name).toBe(true);
    for (const [name, map] of Object.entries(maps)) {
      const { x, z } = map.podium ?? layout.rug;
      expect(isSheltered(map, x, map.terrain(x, z), z), name).toBe(false);
    }
  });

  it('telt alleen wat boven je hangt', () => {
    const roof = { kind: 'box', x: 0, z: 0, halfW: 1, halfD: 1, height: 1.2, base: 1 } as const;
    const crate = { kind: 'box', x: 3, z: 0, halfW: 1, halfD: 1, height: 1 } as const;
    const map = { colliders: [roof, crate], terrain: () => 0 };
    expect(isSheltered(map, 0, 0, 0)).toBe(true);
    expect(isSheltered(map, 0, 1.2, 0)).toBe(false);
    expect(isSheltered(map, 3, 1, 0)).toBe(false);
    expect(isSheltered(map, 2, 0, 0)).toBe(false);
    expect(rainLands(map, 0, 0)).toBe(1.2);
    expect(rainLands(map, 3, 0)).toBe(1);
    expect(rainLands(map, 9, 0)).toBe(0);
  });

  it('laat op de kaart van de regen nergens een druppel door een dak of muur vallen', () => {
    for (const [name, map] of Object.entries(maps)) {
      const { heights, columns, rows, minX, minZ, width, depth } = measureRain(map);
      const random = seeded(5);
      for (let i = 0; i < 400; i++) {
        const at = Math.floor(random() * heights.length);
        const [x, z] = [minX + (((at % columns) + 0.5) / columns) * width, minZ + ((Math.floor(at / columns) + 0.5) / rows) * depth];
        expect(heights[at], `${name} ${x} ${z}`).toBeCloseTo(rainLands(map, x, z), 4);
      }
    }
  });
});

describe('een nat dier', () => {
  const run = (coat: RainCoat, rain: number, isDry: boolean, seconds: number) => {
    const random = seeded(3);
    let shakes = 0;
    for (let t = 0; t < seconds; t += STEP) {
      const next = weatherCoat(coat, rain, isDry, STEP, random);
      if (next.shaking !== null && coat.shaking === null) shakes++;
      coat = next;
    }
    return { coat, shakes };
  };

  it('wordt nat in de regen, schudt af en toe, en droogt onder een dak', () => {
    const wet = run(dryCoat(seeded(1)), 1, false, SOAK_TIME + 1);
    expect(wet.coat.wet).toBeGreaterThan(0.8);
    const long = run(wet.coat, 1, false, 60);
    expect(long.shakes).toBeGreaterThan(1);
    expect(long.shakes).toBeLessThan(8);
    expect(run(wet.coat, 1, true, 4).shakes).toBe(1);
    expect(run(wet.coat, 1, true, DRY_TIME).coat.wet).toBe(0);
    expect(run(wet.coat, 0, false, DRY_TIME).coat.wet).toBe(0);
  });

  it('wordt van een zonnige dag niet nat', () => {
    const { coat, shakes } = run(dryCoat(seeded(1)), 0, false, 60);
    expect([coat.wet, shakes, rainShake(coat)]).toEqual([0, 0, 0]);
  });
});

describe('ander weer', () => {
  it('schuift in een paar seconden over, zonder sprong', () => {
    for (const from of WEATHERS) for (const to of WEATHERS) {
      const blend = new WeatherBlend(from);
      expect(blend.set(to)).toBe(from !== to);
      let before = blend.look;
      for (let t = 0; t < BLEND_TIME + STEP; t += STEP) {
        blend.update(STEP);
        const { look } = blend;
        for (const key of ['sun', 'moon', 'wet', 'rain', 'fog', 'lamps'] as const) expect(Math.abs(look[key] - before[key]), `${from} ${to} ${key}`).toBeLessThan(0.02);
        // Er is één lamp. Zon en maan schijnen dus nooit tegelijk.
        expect(look.sun * look.moon).toBe(0);
        before = look;
      }
      expect(blend.isDone).toBe(true);
      expect(blend.look).toBe(LOOKS[to]);
    }
  });

  it('kan ook meteen, en gaat verder vanaf wat je ziet als iemand zich bedenkt', () => {
    const blend = new WeatherBlend();
    expect(blend.set('night', true)).toBe(true);
    expect(blend.look).toBe(LOOKS.night);
    blend.set('rain');
    for (let i = 0; i < 90; i++) blend.update(STEP);
    const seen = blend.look;
    blend.set('sun');
    blend.update(0);
    expect(blend.look.wet).toBeCloseTo(seen.wet, 5);
  });

  it('laat de zon precies zoals hij was', () => {
    expect(LOOKS.sun).toMatchObject({ sky: [0, 0, 0, 0], sun: 1, moon: 0, shade: 1.3, haze: [1, 1, 1], air: [1, 1, 1], wet: 0, rain: 0, wind: 1, lamps: 0, pane: [1, 1, 1] });
    for (const map of Object.values(maps)) expect(hazeOf(LOOKS.sun, map)).toBeCloseTo(0.0092 * (map.haze ?? 1), 8);
    expect(lookBetween(LOOKS.rain, LOOKS.sun, 1)).toBe(LOOKS.sun);
  });

  it('verstopt in de mist nergens wat dichtbij is, en laat de overkant nog net zien', () => {
    // Zoveel zie je er nog van op deze afstand. Zo rekent FogExp2.
    const left = (density: number, far: number) => Math.exp(-((density * far) ** 2));
    for (const [name, map] of Object.entries(maps)) {
      const density = hazeOf(LOOKS.mist, map);
      const { minX, maxX, minZ, maxZ } = map.bounds;
      const across = Math.hypot(maxX - minX, maxZ - minZ);
      expect(left(density, 4), name).toBeGreaterThan(0.87);
      expect(left(density, across), name).toBeGreaterThan(0.2);
      expect(left(density, across), name).toBeLessThan(name === 'light' ? 0.7 : 0.5);
      // Vanaf de start zie je het meisje van Red light, green light nog goed.
      if (name === 'light') expect(left(density, 65), name).toBeGreaterThan(0.7);
    }
  });

  it('herkent alleen echt weer', () => {
    expect(WEATHERS.every(isWeather)).toBe(true);
    for (const other of ['', 'snow', null, undefined, 3, {}]) expect(isWeather(other)).toBe(false);
  });
});

describe('bliksem', () => {
  /** Alle momenten waarop het licht begon op te komen, en het felste dat het werd. */
  const watch = (calm: boolean, power = 1) => {
    const lightning = new Lightning(seeded(11));
    const [starts, thunders]: [number[], { at: number; far: number }[]] = [[], []];
    let [before, brightest] = [0, 0];
    for (let i = 0; i < 60 * 60 * 10; i++) {
      const thunder = lightning.update(STEP, power, calm);
      if (thunder) thunders.push({ at: i * STEP, far: thunder.far });
      if (lightning.flash > 0 && lightning.flash > before && before === 0) starts.push(i * STEP);
      if (calm) expect(lightning.shown).toBeNull();
      brightest = Math.max(brightest, lightning.flash);
      before = lightning.flash;
    }
    return { starts, thunders, brightest };
  };

  it('flitst hoogstens eens per zes seconden, en nooit helemaal wit', () => {
    const { starts, brightest } = watch(false);
    expect(starts.length).toBeGreaterThan(30);
    for (let i = 1; i < starts.length; i++) expect(starts[i]! - starts[i - 1]!).toBeGreaterThan(6);
    expect(REST.least).toBeGreaterThan(6);
    expect(brightest).toBeLessThan(1);
  });

  it('is één zachte flits: op en neer, zonder flikkeren', () => {
    let turns = 0;
    for (let t = STEP; t < 2; t += STEP) if (Math.sign(flashAt(t + STEP) - flashAt(t)) < 0 && flashAt(t) > flashAt(t - STEP)) turns++;
    expect(turns).toBe(1);
    expect(flashAt(-1)).toBe(0);
    expect(flashAt(2)).toBe(0);
  });

  it('dondert pas na de flits, later als hij verder weg is', () => {
    const { starts, thunders } = watch(false);
    for (const { at, far } of thunders.slice(0, 20)) expect(starts.some((start) => Math.abs(at - start - far / 340) < 0.1)).toBe(true);
  });

  it('flitst niet voor wie weinig beweging wil zien, maar dondert wel', () => {
    const { starts, thunders, brightest } = watch(true);
    expect([starts.length, brightest]).toEqual([0, 0]);
    expect(thunders.length).toBeGreaterThan(30);
  });

  it('blijft weg als het niet stormt', () => {
    const { starts, thunders } = watch(false, 0);
    expect([starts.length, thunders.length]).toEqual([0, 0]);
  });
});

describe('licht in de nacht', () => {
  it('zet lampjes waar niemand er last van heeft', () => {
    for (const [name, map] of Object.entries(maps)) {
      const spots = nightSpots(map);
      expect(spots.length, name).toBeGreaterThan(8);
      expect(spots.length, name).toBeLessThan(45);
      for (const { x, z } of spots) {
        expect(map.colliders.some((c) => c.base === undefined && isOver(c, x, z, 0.05)), `${name} ${x} ${z}`).toBe(false);
        expect(isSheltered(map, x, map.terrain(x, z), z), `${name} ${x} ${z}`).toBe(false);
        const track = (map as { track?: { line: Parameters<typeof nearestOn>[0] } }).track;
        if (track) {
          const { away, width } = nearestOn(track.line, x, z);
          expect(away).toBeGreaterThan(width / 2);
        }
      }
    }
  });

  it('zet nergens een lampje bij waar er al een hangt', () => {
    const [first] = nightSpots(garden);
    expect(nightSpots(garden, [first!]).every(({ x, z }) => Math.hypot(x - first!.x, z - first!.z) > 2)).toBe(true);
  });

  it('schijnt niet door een muur', () => {
    const wall = { kind: 'box', x: 0, z: 0, halfW: 3, halfD: 0.1, height: 3 } as const;
    const map = { bounds: { minX: -3, maxX: 3, minZ: -3, maxZ: 3 }, colliders: [wall] };
    const { data, cells, from, size } = measureLamps(map, [{ at: new Vector3(0, 1, 1), strength: 1 }]);
    const light = (x: number, y: number, z: number) => {
      const cell = [x, y, z].map((value, i) => Math.floor(((value - from.getComponent(i)) / size.getComponent(i)) * cells[i]!));
      return data[((cell[2]! * cells[1] + cell[1]!) * cells[0] + cell[0]!) * 4 + 3]!;
    };
    expect(light(0, 0.4, 0.8)).toBeGreaterThan(0.3);
    expect(light(0, 0.4, -0.8)).toBe(0);
  });
});

it('verandert niets aan de spelregels: die weten niet wat voor weer het is', () => {
  const files = { ...import.meta.glob<string>('../src/sim/**/*.ts', { query: '?raw', import: 'default', eager: true }), ...import.meta.glob<string>('../src/maps/**/*.ts', { query: '?raw', import: 'default', eager: true }) };
  expect(Object.keys(files).length).toBeGreaterThan(40);
  // Waar een lampje staat vraagt alleen het beeld, en dat kijkt daarvoor wie er onder een dak staat. Aan de waslijn kies je het weer.
  expect(Object.keys(files).sort().filter((path) => /from '[^']*\/(weather|rainCoat|rainMap|lightning|shelter|nightSpots)'/.test(files[path]!))).toEqual(['../src/maps/nightSpots.ts', '../src/maps/washline.ts', '../src/sim/washing.ts']);
  for (const map of Object.values(maps)) {
    const before = JSON.stringify([map.colliders, map.bounds, map.interactables]);
    measureRain(map);
    nightSpots(map);
    expect(JSON.stringify([map.colliders, map.bounds, map.interactables])).toBe(before);
  }
});
