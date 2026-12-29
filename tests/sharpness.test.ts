import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { useHaze, useSqueezedLight } from '../src/render/haze';
import { COMPUTER_SLOW, COMPUTER_STEPS, MODEST_FINEST, USUAL_FINEST, PHONE_SLOW, PHONE_STEPS, SHARPEST, Sharpness, type Memory, type Step } from '../src/render/sharpness';
import { useSoftShadows } from '../src/render/shadows';

/** Een venster van 1728 bij 1117 op een scherm met twee beeldpunten per pixel, zoals een laptop van 16 inch. */
const LAPTOP = { ratio: 2, page: 1728 * 1117 };
const FULL_HD = { ratio: 1, page: 1920 * 1080 };
const FOUR_K = { ratio: 1, page: 3840 * 2160 };
const PHONE = { ratio: 3, page: 390 * 844 };

const make = (screen: typeof LAPTOP, { chases = true, finest = SHARPEST, memory = undefined as Memory | undefined } = {}) => {
  const sharpness = new Sharpness(screen.ratio, COMPUTER_STEPS, COMPUTER_SLOW, chases, finest, memory);
  sharpness.page = screen.page;
  return sharpness;
};
const phone = () => {
  const sharpness = new Sharpness(PHONE.ratio, PHONE_STEPS, PHONE_SLOW, false, USUAL_FINEST);
  sharpness.page = PHONE.page;
  return sharpness;
};

interface Machine {
  /** Zoveel seconden kost een beeld, naast de beeldpunten. */
  fixed?: number;
  /** Zoveel seconden kost een miljoen beeldpunten met alles aan. */
  each: number;
  /** Zo vaak per seconde ververst het scherm. */
  hertz?: number;
}
/** Hoelang een beeld op deze computer duurt. Een scherm toont een beeld pas als het ververst, dus dat gaat in hele stapjes. */
function machine({ fixed = 0.002, each, hertz = 60 }: Machine) {
  let owed = 0;
  return ({ step, ratio, page }: Sharpness): number => {
    const parts = 0.7 + (step.shafts ? 0.03 : 0) + (step.occlusion ? 0.13 : 0) + (step.glow ? 0.06 : 0) + ((step.samples ?? 0) > 2 ? 0.08 : 0);
    owed += Math.max(1 / hertz, fixed + ((ratio ** 2 * page) / 1e6) * each * parts);
    const shown = Math.max(1, Math.floor(owed * hertz + 1e-6));
    owed -= shown / hertz;
    return shown / hertz;
  };
}
/** Net als in het spel: eerst kijken hoe snel het scherm is, dan het tempo beoordelen. Geeft de tijd van elke wissel. */
function run(sharpness: Sharpness, frame: (now: Sharpness) => number, seconds: number): number[] {
  const changes: number[] = [];
  for (let time = 0; time < seconds; ) {
    const dt = frame(sharpness);
    time += dt;
    sharpness.watch(dt);
    if (sharpness.frame(Math.min(dt, 0.1))) changes.push(time);
  }
  return changes;
}
const steady = (dt: number) => () => dt;
/** Hoeveel beelden per seconde je over tien seconden ziet. */
const rate = (sharpness: Sharpness, frame: (now: Sharpness) => number) => {
  let [time, frames] = [0, 0];
  for (; time < 10; frames++) time += frame(sharpness);
  return frames / time;
};
const FULL = { shafts: true, occlusion: true, samples: 4, blur: true, glow: true };

describe('zo scherp begint het', () => {
  it('tekent op hoog elk beeldpunt van een laptop en van een 4K-scherm', () => {
    expect(make(LAPTOP).ratio).toBe(2);
    expect(make(FOUR_K).ratio).toBe(1);
    expect(make({ ratio: 2, page: 2560 * 1440 }).ratio).toBeCloseTo(Math.sqrt(8.4e6 / (2560 * 1440)));
  });

  it('begint een eenvoudige videokaart en een telefoon bij niet meer beeldpunten dan ze aankunnen', () => {
    const modest = make(LAPTOP, { finest: MODEST_FINEST });
    expect(modest.ratio ** 2 * LAPTOP.page).toBeCloseTo(3e6, -1);
    expect(make(FULL_HD, { finest: MODEST_FINEST }).ratio).toBe(1);
    expect(phone().ratio).toBe(2);
  });
});

describe('de ladder zelf', () => {
  it('wordt eerst grover, en zet dan pas iets uit: wat je het minst mist het eerst', () => {
    const first = (key: keyof Step) => COMPUTER_STEPS.findIndex((step) => !step[key]);
    const under = COMPUTER_STEPS.findIndex((step) => step.under);
    expect([first('blur'), first('shafts'), COMPUTER_STEPS.findIndex(({ samples }) => samples === 2), under, first('occlusion'), first('glow')]).toEqual([6, 7, 8, 9, 10, 11]);
    for (const steps of [COMPUTER_STEPS, PHONE_STEPS]) for (let i = 1; i < steps.length; i++) expect(steps[i]!.share * (steps[i]!.under ?? 1)).toBeLessThanOrEqual(steps[i - 1]!.share * (steps[i - 1]!.under ?? 1));
  });

  it('gaat op een heel groot scherm wel onder één beeldpunt per pixel voordat er iets uit gaat', () => {
    const large = make(FOUR_K);
    run(large, steady(1 / 120), 0.5);
    run(large, machine({ each: 0.0022, hertz: 120 }), 20);
    expect(large.step).toMatchObject(FULL);
    expect(large.ratio).toBeLessThan(1);
    expect(large.ratio ** 2 * FOUR_K.page).toBeGreaterThanOrEqual(3e6 - 1);
  });
});

describe('tempo op een computer', () => {
  it('houdt alles aan zolang het vloeiend gaat, ook als er af en toe een beeld hapert', () => {
    const sharpness = make(LAPTOP);
    let i = 0;
    expect(run(sharpness, () => (i++ % 5 === 0 ? 0.05 : 1 / 60), 60)).toEqual([]);
    expect(sharpness.step).toBe(COMPUTER_STEPS[0]);
  });

  it('is na een paar seconden waar het vloeiend is, hoe traag de computer ook is', () => {
    for (const each of [0.0045, 0.006, 0.009, 0.014, 0.022]) for (const screen of [LAPTOP, FULL_HD, FOUR_K]) {
      const [sharpness, computer] = [make(screen), machine({ each })];
      const changes = run(sharpness, computer, 20);
      if (changes.length > 0) expect(changes.at(-1), `${each} ${screen.page}`).toBeLessThan(9);
      const bottom = sharpness.step === COMPUTER_STEPS.at(-1);
      expect(bottom || rate(sharpness, computer) > 40, `${each} ${screen.page} ${rate(sharpness, computer)}`).toBe(true);
    }
  });

  it('gaat niet verder omlaag dan nodig', () => {
    // Haalt met alles aan 40 beelden per seconde. Een vijfde minder beeldpunten is dan bijna genoeg.
    const sharpness = make(LAPTOP);
    run(sharpness, machine({ each: 0.003 }), 60);
    expect(sharpness.step).toMatchObject(FULL);
    expect(sharpness.ratio).toBeGreaterThanOrEqual(1.4);
  });

  it('slaat stappen over die op dit scherm niets veranderen', () => {
    const sharpness = make(FULL_HD);
    run(sharpness, steady(0.025), 1.5);
    expect(sharpness.ratio).toBe(1);
    expect(sharpness.step.blur).toBe(false);
  });

  it('telt het laden van een tuin niet mee', () => {
    const sharpness = make(LAPTOP);
    for (let i = 0; i < 15; i++) sharpness.frame(0.08);
    sharpness.rest();
    for (let i = 0; i < 45; i++) sharpness.frame(0.08);
    expect(run(sharpness, steady(1 / 60), 5)).toEqual([]);
  });

  it('zet alles terug als tekenen niet is wat het traag maakt', () => {
    const sharpness = make(LAPTOP);
    run(sharpness, steady(0.05), 30);
    expect(sharpness.step).toBe(COMPUTER_STEPS[0]);
    expect(run(sharpness, steady(0.05), 60)).toEqual([]);
  });
});

describe('de spaarstand van een browser', () => {
  it('kijkt één seconde of het aan het tekenen ligt, en laat daarna alles aan', () => {
    for (const sharpness of [make(LAPTOP), phone()]) {
      const before = sharpness.step;
      const changes = run(sharpness, steady(1 / 30), 120);
      expect(changes).toHaveLength(2);
      expect(changes[1]! - changes[0]!).toBeLessThan(1.1);
      expect(sharpness.step).toBe(before);
    }
  });

  it('ziet het verschil met een computer die net te traag is voor zestig', () => {
    // Elk beeld duurt net iets langer dan een zestigste, dus het scherm toont er precies dertig.
    const sharpness = make(LAPTOP);
    const computer = (now: Sharpness) => (now.ratio > 1.5 ? 1 / 30 : 1 / 60);
    const changes = run(sharpness, computer, 20);
    expect(changes.at(-1)).toBeLessThan(6);
    expect(sharpness.ratio).toBeLessThanOrEqual(1.5);
    expect(sharpness.step).toMatchObject(FULL);
  });

  it('gaat daarna nog wel omlaag als het echt hapert', () => {
    const sharpness = make(LAPTOP);
    run(sharpness, steady(1 / 30), 10);
    expect(run(sharpness, steady(0.06), 3).length).toBeGreaterThan(0);
  });
});

describe('een telefoon', () => {
  it('wordt grover als hij de dertig beelden per seconde maar net haalt', () => {
    const sharpness = phone();
    const changes = run(sharpness, machine({ fixed: 0.008, each: 0.024 }), 20);
    expect(changes.at(-1)).toBeLessThan(6);
    expect(sharpness.ratio).toBeLessThan(2);
    expect(sharpness.ratio).toBeGreaterThanOrEqual(1.15);
  });

  it('blijft scherp als het vloeiend gaat', () => {
    expect(run(phone(), machine({ each: 0.008 }), 60)).toEqual([]);
  });
});

describe('tempo op een snel scherm', () => {
  it('herkent een scherm van 120 beelden per seconde, en noemt 60 niet snel', () => {
    const [fast, plain] = [make(LAPTOP), make(LAPTOP)];
    run(fast, steady(1 / 120), 0.5);
    run(plain, steady(1 / 60), 0.5);
    expect(fast.isSwift).toBe(true);
    expect(plain.isSwift).toBe(false);
  });

  it('laat zich niet foppen door één kort beeld na een lang beeld', () => {
    const sharpness = make(LAPTOP);
    let i = 0;
    run(sharpness, () => (i++ % 8 === 0 ? 0.03 : i % 8 === 2 ? 0.004 : 1 / 60), 5);
    expect(sharpness.isSwift).toBe(false);
  });

  it('laat alles staan bij honderd beelden per seconde', () => {
    // Negen en een halve milliseconde met alles aan, op alle beeldpunten van de laptop.
    const [sharpness, computer] = [make(LAPTOP), machine({ each: 0.00097, hertz: 120 })];
    expect(rate(make(LAPTOP), computer)).toBeGreaterThan(100);
    expect(run(sharpness, computer, 120)).toEqual([]);
    expect(sharpness.ratio).toBe(2);
  });

  it('wordt een beetje grover als het dat niet haalt, en niet meer dan een beetje', () => {
    const [sharpness, computer] = [make(LAPTOP), machine({ each: 0.0013, hertz: 120 })];
    expect(rate(make(LAPTOP), computer)).toBeLessThan(90);
    run(sharpness, computer, 60);
    expect(rate(sharpness, computer)).toBeGreaterThan(100);
    expect(sharpness.ratio).toBeGreaterThanOrEqual(1.6);
    expect(sharpness.step).toMatchObject(FULL);
  });

  it('gaat terug naar scherp als grover tekenen het niet sneller maakt', () => {
    const [sharpness, computer] = [make(LAPTOP), machine({ fixed: 0.0135, each: 0, hertz: 120 })];
    const changes = run(sharpness, computer, 60);
    expect(changes.length).toBeGreaterThan(0);
    expect(changes.at(-1)).toBeLessThan(10);
    expect(sharpness.ratio).toBe(2);
  });

  it('blijft scherp op een scherm van 60, ook als de computer dat maar net haalt', () => {
    expect(run(make(LAPTOP), steady(1 / 60), 60)).toEqual([]);
  });

  it('houdt alles aan als het venster een tijd niet te zien is', () => {
    const sharpness = make(LAPTOP);
    run(sharpness, steady(1 / 120), 2);
    // De browser tekent dan één beeld per seconde. Het spel rekent met hooguit een tiende.
    expect(run(sharpness, steady(1), 600)).toEqual([]);
    expect(run(sharpness, steady(1 / 120), 5)).toEqual([]);
  });
});

describe('weer mooier worden', () => {
  it('komt na een druk moment vanzelf weer helemaal boven, midden in een tuin', () => {
    for (const hertz of [60, 120]) {
      const sharpness = make(LAPTOP);
      run(sharpness, machine({ each: 0.0009, hertz }), 5);
      // Even was de computer met iets anders bezig.
      run(sharpness, machine({ each: 0.006, hertz }), 6);
      expect(sharpness.ratio).toBeLessThan(1.7);
      const back = run(sharpness, machine({ each: 0.0009, hertz }), 400);
      expect(sharpness.step).toBe(COMPUTER_STEPS[0]);
      // Stap voor stap, en niet heen en weer.
      expect(back.length).toBeLessThan(COMPUTER_STEPS.length);
    }
  });

  it('houdt het tijdens een druk moment zo vloeiend als het kan, en haalt daarna weer 100', () => {
    const sharpness = make(LAPTOP);
    // Op zijn mooist net geen 100, zoals een MacBook Pro in de lobby.
    const calm = machine({ fixed: 0.0035, each: 0.00094, hertz: 120 });
    run(sharpness, calm, 20);
    expect(rate(sharpness, calm)).toBeGreaterThan(99);
    const sharp = sharpness.step.share;
    expect(sharp).toBeGreaterThan(0.75);

    const busy = machine({ fixed: 0.007, each: 0.00188, hertz: 120 });
    run(sharpness, busy, 12);
    const during = rate(sharpness, busy);
    expect(during).toBeGreaterThan(rate(make(LAPTOP), busy) * 1.3);

    run(sharpness, calm, 120);
    expect(sharpness.step).toMatchObject({ ...FULL, share: sharp });
    expect(rate(sharpness, calm)).toBeGreaterThan(99);
  });

  it('probeert later opnieuw of het de 100 haalt als het eerst niet hielp', () => {
    const sharpness = make(LAPTOP);
    // De processor is druk met iets anders. Grover tekenen helpt dan niet.
    run(sharpness, machine({ fixed: 0.0125, each: 0, hertz: 120 }), 25);
    expect(sharpness.step).toEqual(COMPUTER_STEPS[0]);
    const calm = machine({ fixed: 0.0035, each: 0.00094, hertz: 120 });
    run(sharpness, calm, 150);
    expect(rate(sharpness, calm)).toBeGreaterThan(99);
    expect(sharpness.step.share).toBeGreaterThan(0.75);
  });

  it('is ook van helemaal onderaan binnen anderhalve minuut weer boven', () => {
    const sharpness = make(LAPTOP);
    run(sharpness, machine({ each: 0.02 }), 10);
    expect(sharpness.step).not.toMatchObject({ glow: true, occlusion: true });
    run(sharpness, machine({ each: 0.001 }), 90);
    expect(sharpness.step).toEqual(COMPUTER_STEPS[0]);

    // Kan het mooiste net niet, dan springt hij daar niet voor niets steeds overheen.
    const almost = make(LAPTOP);
    run(almost, machine({ each: 0.02 }), 10);
    const calm = machine({ fixed: 0.0035, each: 0.00094, hertz: 120 });
    run(almost, calm, 150);
    expect(almost.step).toMatchObject(FULL);
    expect(almost.step.share).toBeGreaterThan(0.75);
  });

  it('kijkt opnieuw of de ladder helpt als het haperen eerst door iets anders kwam', () => {
    const sharpness = make(LAPTOP);
    run(sharpness, steady(0.05), 30);
    expect(sharpness.step).toEqual(COMPUTER_STEPS[0]);
    run(sharpness, machine({ each: 0.001 }), 20);
    const slow = machine({ each: 0.006 });
    run(sharpness, slow, 15);
    expect(rate(sharpness, slow)).toBeGreaterThan(50);
  });

  it('wacht na een druk moment niet langer omdat iets mooiers daarvoor niet lukte', () => {
    const sharpness = make(LAPTOP);
    const calm = machine({ fixed: 0.0035, each: 0.00094, hertz: 120 });
    // Het mooiste lukt een paar keer net niet, dus daar wacht hij steeds langer mee.
    run(sharpness, calm, 240);
    run(sharpness, machine({ fixed: 0.007, each: 0.00188, hertz: 120 }), 12);
    const during = sharpness.step.share;
    run(sharpness, calm, 40);
    expect(sharpness.step.share).toBeGreaterThan(during);
  });

  it('gaat niet omlaag van één slechte seconde als het al een tijd goed ging', () => {
    for (const hertz of [60, 120]) {
      const [sharpness, computer] = [make(LAPTOP), machine({ each: 0.0009, hertz })];
      run(sharpness, computer, 20);
      expect(run(sharpness, steady(0.05), 0.8)).toEqual([]);
      expect(run(sharpness, computer, 60)).toEqual([]);
      // Twee slechte seconden achter elkaar wel.
      expect(run(sharpness, steady(0.05), 4).length).toBeGreaterThan(0);
    }
  });

  it('probeert bij een andere tuin meteen een stap mooier', () => {
    const sharpness = make(LAPTOP);
    run(sharpness, machine({ each: 0.006 }), 6);
    const free = machine({ each: 0.0009 });
    run(sharpness, free, 18);
    const before = COMPUTER_STEPS.indexOf(sharpness.step);
    sharpness.enter();
    expect(COMPUTER_STEPS.indexOf(sharpness.step)).toBeLessThan(before);
    expect(run(sharpness, free, 14)).toEqual([]);
  });

  it('probeert het steeds minder vaak als het niet lukt, ook als je van tuin wisselt', () => {
    for (const hertz of [60, 120]) for (const switches of [false, true]) {
      const [sharpness, computer] = [make(LAPTOP), machine({ each: hertz === 60 ? 0.0035 : 0.0013, hertz })];
      run(sharpness, computer, 20);
      const { step } = sharpness;
      const changes: number[] = [];
      for (let minute = 0; minute < 40; minute++) {
        if (switches) sharpness.enter();
        changes.push(...run(sharpness, computer, 60));
      }
      expect(sharpness.step).toBe(step);
      // Elke poging is er één omhoog en één terug.
      expect(changes.length / 2, `${hertz} ${switches}`).toBeGreaterThan(3);
      expect(changes.length / 2, `${hertz} ${switches}`).toBeLessThan(11);
    }
  });

  it('merkt binnen een seconde dat iets mooiers niet lukt', () => {
    const [sharpness, computer] = [make(LAPTOP), machine({ each: 0.0035 })];
    run(sharpness, computer, 20);
    const [up, down] = run(sharpness, computer, 30);
    expect(down! - up!).toBeLessThan(1);
  });

  it('doet het niet als je maar kort in een tuin was', () => {
    const sharpness = make(LAPTOP);
    run(sharpness, machine({ each: 0.006 }), 6);
    const { step } = sharpness;
    sharpness.enter();
    expect(sharpness.step).toBe(step);
  });
});

describe('onthouden op dit apparaat', () => {
  const notebook = () => {
    let known: ReturnType<Memory['read']> = null;
    return { read: () => known, write: (now: NonNullable<typeof known>) => void (known = now) };
  };

  it('begint de volgende keer één stap mooier dan wat nodig was', () => {
    const [memory, computer] = [notebook(), machine({ each: 0.0035 })];
    const first = make(LAPTOP, { memory });
    run(first, computer, 40);
    const second = make(LAPTOP, { memory });
    expect(second.ratio).toBeGreaterThan(first.ratio);
    expect(run(second, computer, 40)).toHaveLength(1);
    expect(second.step).toBe(first.step);
  });

  it('komt vanzelf weer helemaal boven als één slecht moment een lage stap achterliet', () => {
    const memory = notebook();
    memory.write({ step: COMPUTER_STEPS.length - 1, saves: false });
    let visits = 0;
    for (; visits < 30 && make(LAPTOP, { memory }).step !== COMPUTER_STEPS[0]; visits++) {
      const sharpness = make(LAPTOP, { memory });
      for (let i = 0; i < 3; i++) {
        run(sharpness, machine({ each: 0.0009 }), 30);
        sharpness.enter();
      }
      run(sharpness, machine({ each: 0.0009 }), 30);
    }
    expect(visits).toBeLessThan(5);
  });

  it('onthoudt niets van een paar tellen', () => {
    const memory = notebook();
    run(make(LAPTOP, { memory }), machine({ each: 0.006 }), 8);
    expect(memory.read()).toBeNull();
  });

  it('test de spaarstand niet elke keer opnieuw, maar vergeet hem zodra het sneller kan', () => {
    const memory = notebook();
    run(make(LAPTOP, { memory }), steady(1 / 30), 40);
    const saving = make(LAPTOP, { memory });
    expect(run(saving, steady(1 / 30), 40)).toEqual([]);
    const plugged = make(LAPTOP, { memory });
    run(plugged, steady(1 / 60), 20);
    expect(run(plugged, machine({ each: 0.0044 }), 10).length).toBeGreaterThan(0);
  });

  it('kan tegen een stap die niet meer bestaat', () => {
    const memory = notebook();
    memory.write({ step: 400, saves: false });
    expect(make(LAPTOP, { memory }).step).toBe(COMPUTER_STEPS.at(-2));
  });
});

it('past nog op de shaders van Three.js', () => {
  expect(() => useSoftShadows(12, true)).not.toThrow();
  // Een tweede tuinbeeld op dezelfde pagina mag niets dubbel doen.
  for (let i = 0; i < 2; i++) {
    useHaze();
    useSqueezedLight();
  }
  expect(THREE.ShaderChunk.tonemapping_fragment.split('throughHaze')).toHaveLength(2);
  expect(THREE.ShaderChunk.colorspace_fragment.split('PLAIN_LIGHT')).toHaveLength(2);
  expect(THREE.ShaderChunk.shadowmap_pars_fragment).toContain('const vec2 SPOTS[ 12 ]');
  expect(THREE.ShaderLib.standard.fragmentShader.indexOf('#include <tonemapping_fragment>')).toBeLessThan(THREE.ShaderLib.standard.fragmentShader.indexOf('#include <colorspace_fragment>'));
});
