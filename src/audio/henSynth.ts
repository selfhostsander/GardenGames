// Gereedschap waar de geluiden van de kooien en hun kippen mee gemaakt worden: een stem, een toon en een zucht.
import { Cavity, between, finish } from './voices/synth';
import type { Random, Render, Samples } from './voices/voice';

/** Een verloop als punten [moment van 0 tot 1, waarde], vloeiend verbonden. */
export type Curve = readonly (readonly [number, number])[];

/** Een holte die meeklinkt: toonhoogte met de snavel dicht en open, scherpte en sterkte. */
export type Resonance = readonly [closed: number, open: number, sharpness: number, gain: number];

/** Iets uit een keel, of uit iets dat zo klinkt, zoals een toeter: een trillend vlies met holtes eromheen. */
export interface Song {
  start: number;
  seconds: number;
  /** Toonhoogte in hertz. */
  pitch: Curve;
  loud: Curve;
  /** Hoe ver de snavel open is, van 0 tot 1. */
  beak?: Curve;
  throat?: readonly Resonance[];
  /** Hoger geeft meer boventonen. */
  bright?: number;
  breath?: number;
  /** Van 0 tot 1: om en om sterke en zwakke trillingen, dus schor. */
  rough?: number;
  /** Rollen van de keel: aantal per seconde, diepte in sterkte en in toonhoogte. */
  roll?: readonly [rate: number, depth: number, bend: number];
}

/** Een zuivere toon met boventonen: metaal, hout, een plop. */
export interface Tone {
  start: number;
  seconds: number;
  pitch: Curve;
  /** Boventonen: hoeveel keer zo hoog, hoe sterk, en hoeveel keer zo snel uitgestorven. */
  partials: readonly (readonly [ratio: number, gain: number, fade?: number])[];
  gain: number;
  /** Een vorm met een begin en een eind. Zonder is het een tik die uitsterft. */
  loud?: Curve;
}

/** Ruis door een holte: lucht, veren, stro, karton. */
export interface Puff {
  start: number;
  seconds: number;
  pitch: Curve;
  sharpness: number;
  gain: number;
  /** Deel van de duur waarin de ruis aanzwelt. */
  attack: number;
}

export interface Parts {
  songs?: readonly Song[];
  tones?: readonly Tone[];
  puffs?: readonly Puff[];
}

/** Op zo'n sterkte staat elke opname. Hoe hard je hem hoort, staat in `henSounds.ts`. */
export const PEAK = 0.5;
/** Zoveel punten achter elkaar houden de holtes dezelfde stand. */
const BLOCK = 32;
/** Zo komen een stem en een zucht van sterkte 1 even hoog uit als een toon van sterkte 1. */
const SONG_LEVEL = 1.9;
const PUFF_LEVEL = 0.46;
/** Een warme kippenkeel: vooral laag, en bovenin maar een beetje. */
export const HEN_THROAT: readonly Resonance[] = [[600, 1080, 3, 1], [1450, 1950, 4.5, 0.42], [2700, 3200, 4.5, 0.12]];

export const flat = (value: number): Curve => [[0, value], [1, value]];
export const scale = (curve: Curve, factor: number): Curve => curve.map(([time, value]) => [time, value * factor] as const);

export function at(curve: Curve, time: number): number {
  let i = 1;
  while (i < curve.length - 1 && time > curve[i]![0]) i++;
  const [t0, v0] = curve[i - 1]!;
  const [t1, v1] = curve[i]!;
  const x = Math.min(1, Math.max(0, (time - t0) / (t1 - t0)));
  return v0 + (v1 - v0) * x * x * (3 - 2 * x);
}

function sing(out: Samples, rate: number, random: Random, song: Song): void {
  const { throat = HEN_THROAT, bright = 5.5, breath = 0.2, rough = 0.1, beak = flat(0.4), roll } = song;
  const first = Math.floor(song.start * rate);
  const length = Math.min(out.length - first, Math.floor(song.seconds * rate));
  const cavities = throat.map(() => new Cavity(rate));
  const height = 1.65 * Math.sqrt(bright) * SONG_LEVEL;
  // Geen twee trillingen zijn even hoog. De ene langzaam, de andere snel.
  const [slow, fast] = [between(random, 4, 7), between(random, 17, 25)];
  const [slowAt, fastAt] = [random() * 7, random() * 7];
  let phase = -Math.PI;
  let rolled = random();
  let odd = 0;
  let strength = 1;
  let loud = 0;
  for (let from = 0; from < length; from += BLOCK) {
    const [seconds, time] = [from / rate, from / length];
    let [swell, bend] = [1, 1];
    if (roll) {
      rolled += (roll[0] * BLOCK) / rate;
      // Snel open, trager dicht: zo klappert een keel in plaats van te golven.
      const wave = Math.exp(1.6 * (Math.cos(2 * Math.PI * rolled + 0.6 * Math.sin(2 * Math.PI * rolled)) - 1));
      swell = 1 - roll[1] + roll[1] * wave;
      bend = 1 + roll[2] * (wave - 0.5);
    }
    const rise = (at(song.loud, (from + BLOCK) / length) * swell - loud) / BLOCK;
    const hz = at(song.pitch, time) * bend * (1 + 0.009 * Math.sin(slowAt + slow * seconds * 6.28) + 0.006 * Math.sin(fastAt + fast * seconds * 6.28));
    const open = at(beak, time);
    throat.forEach(([low, high, sharpness], i) => cavities[i]!.tune(low + (high - low) * open, sharpness));
    const advance = (2 * Math.PI * hz) / rate;
    for (let i = from, end = Math.min(length, from + BLOCK); i < end; i++) {
      phase += advance;
      if (phase > Math.PI) {
        phase -= 2 * Math.PI;
        odd = 1 - odd;
        strength = (1 - 0.8 * rough * odd) * (1 + (0.06 + 0.3 * rough) * (random() - 0.5));
      }
      loud += rise;
      const pulse = Math.exp(bright * (Math.cos(phase) - 1));
      const source = (height * Math.sin(phase) * pulse * strength + breath * SONG_LEVEL * (random() * 2 - 1) * (0.4 + pulse)) * loud;
      let sum = 0;
      for (let c = 0; c < cavities.length; c++) sum += throat[c]![3] * cavities[c]!.pass(source);
      out[first + i]! += sum;
    }
  }
}

function ring(out: Samples, rate: number, { start, seconds, pitch, partials, gain, loud }: Tone): void {
  const first = Math.floor(start * rate);
  const length = Math.min(out.length - first, Math.floor(seconds * rate));
  const phases = partials.map(() => 0);
  for (let from = 0; from < length; from += BLOCK) {
    const advance = (2 * Math.PI * at(pitch, from / length)) / rate;
    for (let i = from, end = Math.min(length, from + BLOCK); i < end; i++) {
      const time = i / length;
      // Een tik begint meteen, maar niet zo abrupt dat hij kraakt.
      const shape = loud ? at(loud, time) : Math.min(1, i / (0.0015 * rate)) * (1 - time);
      let sum = 0;
      for (let p = 0; p < partials.length; p++) {
        const [ratio, strength, fade = 1] = partials[p]!;
        phases[p]! += advance * ratio;
        sum += strength * Math.sin(phases[p]!) * (loud ? 1 : Math.exp(-5 * fade * time));
      }
      out[first + i]! += sum * shape * gain;
    }
  }
}

function blow(out: Samples, rate: number, random: Random, { start, seconds, pitch, sharpness, gain, attack }: Puff): void {
  const first = Math.floor(start * rate);
  const length = Math.min(out.length - first, Math.floor(seconds * rate));
  const cavity = new Cavity(rate);
  let even = 1;
  for (let i = 0; i < length; i++) {
    const time = i / length;
    if (i % BLOCK === 0) {
      const hz = at(pitch, time);
      cavity.tune(hz, sharpness);
      // Een smalle band laat minder ruis door; dit maakt elke band even sterk.
      even = PUFF_LEVEL * Math.sqrt((rate * sharpness) / (2 * hz));
    }
    const fade = time < attack ? Math.sin((Math.PI / 2) * (time / attack)) : ((1 - time) / (1 - attack)) ** 2.2;
    out[first + i]! += cavity.pass(random() * 2 - 1) * fade * gain * even;
  }
}

/** Maakt van losse delen één opname: zonder gebrom onderin, met zachte randen en altijd op dezelfde sterkte. */
export const mix = (build: (random: Random) => Parts): Render => (rate, random) => {
  const { songs = [], tones = [], puffs = [] } = build(random);
  const seconds = Math.max(...[...songs, ...tones, ...puffs].map((part) => part.start + part.seconds)) + 0.01;
  const out = new Float32Array(Math.ceil(seconds * rate));
  for (const song of songs) sing(out, rate, random, song);
  for (const tone of tones) ring(out, rate, tone);
  for (const puff of puffs) blow(out, rate, random, puff);
  return finish(out, rate, PEAK, 60, 0.0015, 0.01);
};
