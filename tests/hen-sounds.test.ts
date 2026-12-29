import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CENTER, heardFrom, type Heard } from '../src/audio/hearing';
import { HEN_SOUNDS, HenSounds, RULES, type HenRecording, type HenSound } from '../src/audio/henSounds';
import { PEAK } from '../src/audio/henSynth';
import { HEN_RECIPES, recordHens } from '../src/audio/henTakes';
import { MOST } from '../src/audio/rattleSounds';
import { beforeCage, layout } from '../src/maps/layout';
import { COUNTDOWN_SECONDS } from '../src/sim/lobby';
import { CHOICES, type GameChoice } from '../src/sim/modes';
import { seeded } from './seeded';
import { effort } from './speed';

const RATE = 48000;
const peakOf = (samples: Float32Array): number => samples.reduce((top, value) => Math.max(top, Math.abs(value)), 0);
const powerOf = (samples: Float32Array): number => samples.reduce((sum, value) => sum + value * value, 0);
/** Hoe hoog een geluid gemiddeld klinkt, in hertz: hoe sneller de punten op en neer gaan, hoe hoger. */
const heightOf = (samples: Float32Array): number => (Math.sqrt(powerOf(samples.map((value, i) => value - (samples[i - 1] ?? 0))) / powerOf(samples)) * RATE) / (2 * Math.PI);

describe.each(HEN_SOUNDS)('de opnames van %s', (name) => {
  const renders = [...new Set(HEN_RECIPES[name])];

  it('zijn net, kort genoeg en niet schel', () => {
    for (const render of renders) {
      for (const seed of [1, 2, 3]) {
        const samples = render(RATE, seeded(seed));
        expect(samples.every(Number.isFinite)).toBe(true);
        expect(peakOf(samples)).toBeGreaterThan(0.15);
        expect(peakOf(samples)).toBeLessThanOrEqual(PEAK + 1e-6);
        // Geen tik aan de randen en geen gelijkspanning.
        expect(peakOf(samples.subarray(0, 10))).toBeLessThan(0.1);
        expect(peakOf(samples.subarray(-10))).toBeLessThan(0.02);
        expect(Math.abs(samples.reduce((sum, value) => sum + value, 0) / samples.length)).toBeLessThan(0.002);
        expect(samples.length / RATE).toBeLessThan(1.7);
        expect(heightOf(samples)).toBeLessThan(4000);
      }
    }
  });

  it('klinken elke keer anders en zijn snel berekend', () => {
    const [first, second] = [seeded(1), seeded(2)].map((random) => renders[0]!(RATE, random));
    // De piepjes van het achteruitrijden komen uit een kastje, en dat piept altijd hetzelfde.
    if (name !== 'achteruit') expect(second).not.toEqual(first);
    expect(HEN_RECIPES[name].length).toBeGreaterThan(name.startsWith('klik') ? 0 : 1);
    expect(effort((seed) => renders[0]!(RATE, seeded(seed)), [1, 2, 3, 4, 5], 20)).toBeLessThan(20);
  });
});

// Een nagebootste geluidskaart die bijhoudt welke knopen er zijn, en wat er te horen is.

let clock = 0;
let nodes: FakeNode[] = [];

class FakeParam {
  /** Wat er nog komt: vanaf dan gaat de waarde hierheen. */
  plan: { value: number; at: number }[] = [];
  constructor(private start: number) { this.check(start); }
  get value(): number { return this.plan.filter(({ at }) => at <= clock).at(-1)?.value ?? this.start; }
  setTargetAtTime(value: number, at: number, speed: number) {
    [value, at, speed].forEach(this.check);
    this.plan.push({ value, at });
  }
  cancelScheduledValues(at: number) { this.plan = this.plan.filter((step) => step.at < at); }
  // Een echte knoop weigert dit ook.
  private check(value: number) { if (!Number.isFinite(value)) throw new TypeError(`geen getal: ${value}`); }
}
class FakeNode {
  readonly params: Record<string, FakeParam> = {};
  to: (FakeNode | FakeParam)[] = [];
  started = false;
  end = Infinity;
  /** Wanneer de opname uit zichzelf klaar is. */
  private over = Infinity;
  onended: (() => void) | null = null;
  readonly buffer: FakeBuffer | undefined;
  constructor(_: unknown, options: Record<string, unknown> = {}) {
    for (const [name, value] of Object.entries(options)) if (typeof value === 'number') this.params[name] = new FakeParam(value);
    this.buffer = options.buffer as FakeBuffer | undefined;
    nodes.push(this);
  }
  get gain() { return this.params.gain!; }
  get pan() { return this.params.pan!; }
  get frequency() { return this.params.frequency!; }
  connect<T extends FakeNode | FakeParam>(node: T): T {
    this.to.push(node);
    return node;
  }
  disconnect() { this.to = []; }
  start(_at = 0, _from = 0, length = Infinity) {
    this.started = true;
    if (this.buffer) this.over = this.end = clock + Math.min(length,  this.buffer.samples.length / RATE / (this.params.playbackRate?.value ?? 1));
  }
  stop(at: number) {
    if (!this.started) throw new Error('stopt voor het begin');
    // De laatste keer telt, maar een opname gaat nooit langer door dan hij is.
    if (this.end > clock) this.end = Math.min(this.over, at);
  }
}
interface FakeBuffer { samples: Float32Array; name: string; take: number }
class FakeContext {
  sampleRate = RATE;
  get currentTime() { return clock; }
  createBuffer(): FakeBuffer & { copyToChannel(samples: Float32Array): void } {
    const buffer = { samples: new Float32Array(), name: '', take: 0, copyToChannel: (samples: Float32Array) => void Object.assign(buffer, { samples }, labels.get(samples)) };
    return buffer;
  }
}
/** Onthoudt van elke opname wat het is. */
const labels = new Map<Float32Array, { name: string; take: number }>();
const recordings: HenRecording['sounds'][] = [];
recordHens(RATE, seeded(9), (sounds) => {
  for (const [name, list] of Object.entries(sounds)) list.forEach((samples, take) => labels.set(samples, { name, take }));
  recordings.push(sounds);
});
class FakeWorker {
  onmessage: ((event: { data: HenRecording }) => void) | null = null;
  postMessage({ rate }: { rate: number }) {
    expect(rate).toBe(RATE);
    for (const sounds of recordings) this.onmessage!({ data: { sounds } });
  }
}

const alive = () => nodes.filter((node) => node.to.length > 0);
const sources = () => nodes.filter((node) => node.buffer);
/** Hoe hard deze opname op zijn hoogst aankomt. */
const levelOf = (source: FakeNode): number => peakOf(source.buffer!.samples) * (source.to[0] as FakeNode).gain.value;

function advance(seconds: number): void {
  clock += seconds;
  for (const node of nodes) {
    if (node.end > clock) continue;
    node.end = Infinity;
    node.onended?.();
  }
}

function lobby(): HenSounds {
  const hens = new HenSounds();
  hens.start(new FakeContext() as unknown as AudioContext, new FakeNode(null) as unknown as AudioNode);
  nodes = [];
  return hens;
}

/** Speelt elke `every` seconden hetzelfde, en geeft van elke keer dat het klonk het moment en de sterkte. */
function repeat(hens: HenSounds, name: HenSound, every: number, seconds: number): { at: number; level: number }[] {
  const heard: { at: number; level: number }[] = [];
  for (let i = 0; i < seconds / every; i++) {
    const before = sources().length;
    hens.play(name, CENTER);
    const source = sources()[before];
    if (source) heard.push({ at: clock, level: levelOf(source) });
    advance(every);
  }
  return heard;
}
const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

beforeEach(() => {
  clock = 100;
  nodes = [];
  vi.stubGlobal('Worker', FakeWorker);
  for (const kind of ['AudioBufferSourceNode', 'GainNode', 'StereoPannerNode', 'BiquadFilterNode', 'OscillatorNode']) vi.stubGlobal(kind, FakeNode);
  vi.spyOn(Math, 'random').mockImplementation(seeded(5));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ALWAYS = HEN_SOUNDS.filter((name) => RULES[name].always);
const NOW_AND_THEN = HEN_SOUNDS.filter((name) => !RULES[name].always);

describe('een kip laat zich horen', () => {
  it.each(HEN_SOUNDS)('%s klinkt, niet te hard, en ruimt zichzelf op', (name) => {
    const hens = lobby();
    hens.play(name, { gain: 1, pan: -0.4 });
    const [source, gain, panner] = nodes;
    expect(nodes).toHaveLength(3);
    expect(source!.buffer!.name).toBe(name);
    expect(levelOf(source!)).toBeGreaterThan(0.005);
    // Zachter dan het dier van een andere speler.
    expect(levelOf(source!)).toBeLessThan(0.25);
    expect(gain!.to).toEqual([panner]);
    expect(panner!.pan.value).toBe(-0.4);
    advance(2);
    expect(alive()).toEqual([]);
  });

  it('een stem van een kip blijft onder de roep van je eigen dier', () => {
    const hens = lobby();
    for (const name of ['tok', 'speur', 'mijn', 'doos-tok', 'hup', 'kakel', 'schrik', 'tel'] as const) {
      hens.play(name, CENTER);
      expect(levelOf(sources().at(-1)!), name).toBeLessThan(0.14);
      advance(2);
    }
  });

  it('wie te ver weg is, te zacht doet of onzin doorgeeft, maakt niets aan', () => {
    const hens = lobby();
    for (const name of HEN_SOUNDS) {
      hens.play(name, { gain: 0, pan: 0 });
      hens.play(name, { gain: 0.001, pan: 0.5 });
      hens.play(name, CENTER, 0);
      hens.play(name, { gain: NaN, pan: 0 });
      hens.play(name, CENTER, NaN);
    }
    hens.motor(1, { gain: 0, pan: 0 });
    hens.motor(null, CENTER);
    expect(nodes).toEqual([]);
  });

  it('doet niets zolang er nog nergens geklikt is', () => {
    const hens = new HenSounds();
    hens.play('tok', CENTER);
    hens.motor(1, CENTER);
    hens.clear();
    expect(nodes).toEqual([]);
  });

  it('harder vallen klinkt harder, en verder weg zachter', () => {
    const level = (heard: Heard, strength: number) => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      nodes = [];
      lobby().play('plof', heard, strength);
      return levelOf(sources()[0]!);
    };
    expect(level(CENTER, 0.2)).toBeLessThan(level(CENTER, 1));
    expect(level({ gain: 0.3, pan: 0 }, 1)).toBeCloseTo(level(CENTER, 1) * 0.3);
    expect(level(CENTER, 5)).toBeCloseTo(level(CENTER, 1));
  });

  it('klinkt nooit twee keer achter elkaar hetzelfde', () => {
    const hens = lobby();
    repeat(hens, 'tok', 15, 300);
    const heard = sources().map((source) => [source.buffer!.take, source.params.playbackRate!.value]);
    expect(heard).toHaveLength(20);
    for (let i = 1; i < heard.length; i++) expect(heard[i]![0]).not.toBe(heard[i - 1]![0]);
    expect(new Set(heard.map(([, speed]) => speed)).size).toBe(20);
  });
});

describe('lang in de lobby staan', () => {
  it.each(NOW_AND_THEN)('%s dooft uit als het steeds terugkomt, en is na rust weer nieuw', (name) => {
    const hens = lobby();
    const { gap, fresh } = RULES[name];
    const heard = repeat(hens, name, gap * 1.05, 180);
    const [first, late] = [heard.filter(({ at }) => at < 100 + 20), heard.filter(({ at }) => at > 100 + 120)];
    expect(late.length, 'zeldzamer').toBeLessThan((first.length * 60) / 20);
    expect(late.length, 'hooguit een paar keer per minuut').toBeLessThanOrEqual(Math.ceil(fresh * 2));
    expect(late.length, 'niet helemaal weg').toBeGreaterThan(0);
    expect(mean(late.map(({ level }) => level)), 'zachter').toBeLessThan(0.6 * mean(heard.slice(0, fresh).map(({ level }) => level)));
    advance(180);
    const again = repeat(hens, name, gap * 1.05, gap);
    expect(again[0]!.level).toBeGreaterThan(0.75 * mean(heard.slice(0, fresh).map(({ level }) => level)));
  });

  it.each(ALWAYS)('%s volgt op een speler, en blijft dus elke keer te horen', (name) => {
    const hens = lobby();
    const heard = repeat(hens, name, 0.7, 120);
    expect(heard).toHaveLength(Math.ceil(120 / 0.7));
    expect(mean(heard.slice(-20).map(({ level }) => level))).toBeGreaterThan(0.5 * mean(heard.slice(0, 5).map(({ level }) => level)));
  });

  it('twee kippen die in hetzelfde beeld pikken, hoor je één keer', () => {
    const hens = lobby();
    hens.play('pik', CENTER);
    hens.play('pik', CENTER);
    expect(sources()).toHaveLength(1);
  });

  it('er klinken er nooit meer dan zes tegelijk, en een speler gaat voor', () => {
    const hens = lobby();
    for (const name of NOW_AND_THEN) hens.play(name, CENTER);
    // Wie plaats moet maken, stopt binnen een tiende seconde.
    const playing = () => sources().filter(({ end }) => end > clock + 0.1001);
    expect(playing().length).toBeLessThanOrEqual(6);
    for (const name of ALWAYS) hens.play(name, { gain: 0.2, pan: 0 });
    expect(playing().map(({ buffer }) => buffer!.name).sort()).toEqual([...ALWAYS].sort());
    for (const name of NOW_AND_THEN) hens.play(name, CENTER);
    expect(playing()).toHaveLength(6);
    expect(playing().reduce((sum, source) => sum + levelOf(source), 0)).toBeLessThan(0.5);
  });
});

describe('meetellen', () => {
  it('elke tel is hoger, en de laatste is een andere, duidelijkere tok', () => {
    const hens = lobby();
    for (let round = 0; round < 2; round++) {
      nodes = [];
      repeat(hens, 'tel', 1, COUNTDOWN_SECONDS);
      const speeds = sources().slice(0, -1).map((source) => source.params.playbackRate!.value);
      for (let i = 1; i < speeds.length; i++) expect(speeds[i]).toBeGreaterThan(speeds[i - 1]!);
      const takes = sources().map(({ buffer }) => buffer!.take);
      expect(takes.at(-1)).toBe(HEN_RECIPES.tel.length - 1);
      expect(takes.slice(0, -1)).not.toContain(takes.at(-1));
      advance(4);
    }
  });

  it('begint na een afgebroken reeks weer onderaan', () => {
    const hens = lobby();
    repeat(hens, 'tel', 1, 3);
    advance(3);
    nodes = [];
    hens.play('tel', CENTER);
    expect(sources()[0]!.params.playbackRate!.value).toBe(1);
  });
});

describe('de motor', () => {
  const FRAME = 1 / 60;
  const drive = (hens: HenSounds, speed: number, seconds: number) => {
    for (let i = 0; i < seconds / FRAME; i++) {
      hens.motor(speed, CENTER);
      advance(FRAME);
    }
  };
  const voice = () => nodes.find((node) => node.params.frequency && node.started)!;
  /** De sterkte vlak voor het links en rechts. */
  const level = () => nodes.find((node) => node.to.some((next) => next instanceof FakeNode && next.params.pan))!;

  it('gaat harder en hoger zoemen als ze harder rijdt, met één stel knopen', () => {
    const hens = lobby();
    drive(hens, 0.3, 0.3);
    const [made, slow, soft] = [nodes.length, voice().frequency.value, level().gain.value];
    drive(hens, 2, 0.3);
    expect(nodes).toHaveLength(made);
    expect(voice().frequency.value).toBeGreaterThan(slow * 1.4);
    expect(level().gain.value).toBeGreaterThan(soft * 1.3);
    expect(level().gain.value).toBeLessThan(0.04);
  });

  it('is een kwart seconde zonder aanroep vanzelf stil, en ruimt daarna op', () => {
    const hens = lobby();
    drive(hens, 1, 0.5);
    advance(0.15);
    expect(level().gain.value).toBeGreaterThan(0);
    advance(0.11);
    expect(level().gain.value).toBe(0);
    advance(1);
    expect(alive()).toEqual([]);
    // En hij start gewoon weer.
    nodes = [];
    drive(hens, 1, 0.1);
    expect(level().gain.value).toBeGreaterThan(0);
  });

  it('gaat met null uit zonder klik', () => {
    const hens = lobby();
    drive(hens, 1, 0.5);
    const { gain } = level();
    hens.motor(null, CENTER);
    expect(gain.plan.at(-1)).toMatchObject({ value: 0, at: clock });
    // Pas als het is weggestorven, stoppen de tonen.
    expect(voice().end).toBeGreaterThan(clock + 0.4);
    advance(1);
    expect(alive()).toEqual([]);
  });

  it('wordt zachter als hij maar blijft rijden, en is na een pauze weer fris', () => {
    const hens = lobby();
    drive(hens, 1.5, 0.5);
    const first = level().gain.value;
    drive(hens, 1.5, 40);
    expect(level().gain.value).toBeLessThan(first * 0.5);
    advance(90);
    nodes = [];
    drive(hens, 1.5, 0.5);
    expect(level().gain.value).toBeGreaterThan(first * 0.9);
  });

  it('kan tegen een snelheid die geen getal is', () => {
    const hens = lobby();
    expect(() => drive(hens, NaN, 0.1)).not.toThrow();
  });
});

describe('de roep van het kindje', () => {
  const FRAME = 1 / 60;
  /** Zes seconden opname. In het stuk dat klinkt is de top een half, en daarbuiten nog harder. */
  const samples = Float32Array.from({ length: RATE * 6 }, (_, i) => (i < RATE ? 0.9 : 0.5 * Math.sin(i / 20)));
  const recorded = () => {
    const hens = lobby();
    hens.record({ samples, sampleRate: RATE, getChannelData: () => samples } as unknown as AudioBuffer, 1, 4);
    return hens;
  };
  const shout = (hens: HenSounds, seconds: number, heard: Heard = CENTER, strength = 1) => {
    for (let i = 0; i < Math.round(seconds / FRAME); i++) {
      hens.play('roep', heard, strength);
      advance(FRAME);
    }
  };
  const level = (source: FakeNode) => 0.5 * (source.to[0] as FakeNode).gain.value;

  it('is één keer de opname, harder dan een tok en zachter dan het dier van een ander', () => {
    const hens = recorded();
    shout(hens, 2);
    expect(sources()).toHaveLength(1);
    expect(sources()[0]!.buffer!.samples).toBe(samples);
    expect(level(sources()[0]!)).toBeGreaterThan(0.09);
    expect(level(sources()[0]!)).toBeLessThan(0.22);
    advance(4);
    expect(alive()).toEqual([]);
  });

  it('beweegt met hem mee', () => {
    const hens = recorded();
    shout(hens, 0.5, { gain: 1, pan: -0.5 });
    const [source, , panner] = nodes;
    const near = level(source!);
    shout(hens, 0.5, { gain: 0.3, pan: 0.6 });
    expect(level(source!)).toBeCloseTo(near * 0.3);
    expect(panner!.pan.value).toBe(0.6);
    expect(nodes).toHaveLength(3);
  });

  it('sterft vanzelf snel weg als hij uit beeld is, en begint later opnieuw', () => {
    const hens = recorded();
    shout(hens, 1);
    advance(0.2);
    expect(level(sources()[0]!)).toBe(0);
    advance(0.6);
    expect(alive()).toEqual([]);
    shout(hens, 1);
    expect(sources()).toHaveLength(2);
    expect(level(sources()[1]!)).toBeGreaterThan(0.09);
  });

  it('zwijgt meteen als er in een ronde een kindje roept, en als de tuin weg is', () => {
    for (const stop of [(hens: HenSounds) => { hens.mayCall = false; hens.hush(); }, (hens: HenSounds) => hens.clear()]) {
      nodes = [];
      const hens = recorded();
      shout(hens, 1);
      stop(hens);
      expect(level(sources()[0]!)).toBe(0);
      if (!hens.mayCall) shout(hens, 1);
      advance(1);
      expect(sources()).toHaveLength(1);
      expect(alive()).toEqual([]);
    }
  });

  it('maakt niets aan zonder opname, van te ver weg of met onzin', () => {
    shout(lobby(), 0.1);
    for (const [heard, strength] of [[{ gain: 0, pan: 0 }, 1], [CENTER, 0], [{ gain: NaN, pan: 0 }, 1], [CENTER, NaN]] as const) shout(recorded(), 0.1, heard, strength);
    expect(nodes).toEqual([]);
  });
});

it('clear maakt alles stil, ook de motor', () => {
  const hens = lobby();
  hens.play('kakel', CENTER);
  hens.play('dans', CENTER);
  hens.motor(1, CENTER);
  hens.clear();
  for (const source of sources()) expect(source.end).toBeLessThanOrEqual(clock + 0.1001);
  advance(1);
  expect(alive()).toEqual([]);
});

describe('het geratel langs de tralies', () => {
  beforeEach(() => vi.stubGlobal('Worker', FakeWorker));

  const cries = CHOICES.map((id) => `gil-${id}` as HenSound);
  /** Zo klinkt het midden voor de rij, vlak voor een kooi: de ergste plek die er is. */
  const body = { ...beforeCage(layout.cages.light, 0.65), y: 0 };
  const from = (id: GameChoice) => heardFrom({ body, camera: { ...body, yaw: 0 }, reach: 9 }, { ...layout.cages[id], y: 0.35 });
  /** Wat er klinkt. Wie plaats moest maken en al wegsterft, telt niet mee. */
  const ringing = () => sources().filter((source) => source.to.length > 0 && source.end > clock && levelOf(source) > 0);

  it('klinkt met een hele rij tegelijk nooit te hard', () => {
    const hens = lobby();
    let most = 0;
    for (let i = 0; i < 40; i++) {
      CHOICES.forEach((id, k) => hens.play(cries[k]!, from(id)));
      for (let n = 0; n < 5; n++) hens.play('spijl', CENTER, 1, n * 0.05);
      most = Math.max(most, ringing().length);
      // Zelfs als alle toppen precies samenvallen, is dit nog onder de volle uitslag van 1.
      expect(ringing().reduce((sum, source) => sum + levelOf(source), 0)).toBeLessThan(1);
      advance(0.12);
    }
    expect(most).toBe(MOST.gil + MOST.tik);
    advance(3);
    expect(alive()).toEqual([]);
  });

  it('drukt de gewone kippengeluiden niet weg', () => {
    const hens = lobby();
    for (const cry of cries) hens.play(cry, CENTER);
    const before = sources().length;
    hens.play('kakel', CENTER);
    expect(sources()).toHaveLength(before + 1);
  });

  it('valt bij de stilte meteen stil, en daarna hoor je alleen de tok', () => {
    const hens = lobby();
    for (const cry of cries) hens.play(cry, CENTER);
    hens.play('stilte', CENTER);
    advance(0.11);
    expect(ringing()).toEqual([]);
    // Ook van achter in de tuin mis je hem niet.
    hens.play('natok', { gain: 0.1, pan: 0 });
    expect(ringing()).toHaveLength(1);
    expect(levelOf(ringing()[0]!)).toBeGreaterThan(0.06);
  });
});
