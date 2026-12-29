// De recepten: hoe elk geluid van de kooien en hun kippen in elkaar zit. Alles in seconden en hertz, zonder browser.
import { flat, mix, scale, type Curve, type Puff, type Resonance, type Song, type Tone } from './henSynth';
import type { HenRecording, HenTake } from './henSounds';
import { RATTLE_RECIPES } from './rattleTakes';
import { hen } from './voices/birds';
import { between } from './voices/synth';
import type { Random, Render } from './voices/voice';

/** Een gewone tok van deze kippen. Net onder die van de dieren van spelers, zodat je ze uit elkaar hoort. */
const TOK = 345;
/** Zoveel halve tonen hoger. */
const up = (halves: number): number => 2 ** (halves / 12);

// --- Bouwstenen ---

/** Eén tok: harde inzet, zakkende toon en een snavel die meteen weer sluit. */
function tok(random: Random, start: number, loud = 1, tune = 1, more: Partial<Song> = {}): Song {
  return {
    start, seconds: between(random, 0.085, 0.11), loud: scale([[0, 0], [0.07, 1], [0.32, 0.7], [0.7, 0.2], [1, 0]], loud),
    pitch: scale([[0, 1.1], [0.2, 1.08], [0.6, 0.95], [1, 0.74]], TOK * tune * between(random, 0.96, 1.05)),
    beak: [[0, 0.5], [0.3, 0.4], [1, 0]], rough: 0.18, ...more,
  };
}

/** Een aangehouden kreet met een eigen melodie. `pitch` is keer de toon van een tok. */
const cry = (start: number, seconds: number, pitch: Curve, loud: Curve, more: Partial<Song> = {}): Song => ({
  start, seconds, pitch: scale(pitch, TOK), loud, beak: [[0, 0.2], [0.3, 0.8], [1, 0.1]], ...more,
});

/** Tooook: aangehouden, oplopend, en dan klapt de keel dicht. */
const drawl = (random: Random, start: number, loud: number, top: number): Song =>
  cry(start, between(random, 0.34, 0.5), [[0, 0.93], [0.2, 1], [0.85, top], [1, top * 0.8]], scale([[0, 0], [0.12, 0.6], [0.8, 1], [0.93, 0.7], [1, 0]], loud),
    { roll: [between(random, 12, 16), 0.45, 0.06], beak: [[0, 0.1], [0.8, 0.6], [1, 0]] });

/** Een kreet met open snavel, zoals aan het eind van kakelen. */
const squawk = (random: Random, start: number, seconds: number, loud: number, top = 1.8): Song =>
  cry(start, seconds, scale([[0, 1.25], [0.2, top], [0.6, top * 0.93], [1, 1.05]], between(random, 0.96, 1.04)), scale([[0, 0], [0.12, 1], [0.55, 0.8], [1, 0]], loud),
    { bright: 6.5, rough: 0.14, beak: [[0, 0.3], [0.2, 1], [0.7, 0.8], [1, 0.2]] });

/** Neuriën met dichte snavel. */
const HUM: readonly Resonance[] = [[330, 420, 1.6, 1], [900, 1100, 2, 0.12]];
const hum = (start: number, seconds: number, pitch: Curve, loud: number, more: Partial<Song> = {}): Song => ({
  start, seconds, pitch, loud: scale([[0, 0], [0.2, 0.9], [0.7, 1], [1, 0]], loud), throat: HUM, bright: 2, breath: 0.08, rough: 0.03, ...more,
});

const puff = (start: number, seconds: number, from: number, to: number, gain: number, attack = 0.12, sharpness = 1.2): Puff => ({ start, seconds, pitch: [[0, from], [1, to]], gain, attack, sharpness });

/** Een doffe bons: een lage toon die zakt, met de klap van het oppervlak erbovenop. */
const thud = (start: number, hz: number, gain: number, surface = 500): { tone: Tone; puff: Puff } => ({
  tone: { start, seconds: 0.13, pitch: [[0, hz * 1.5], [0.35, hz], [1, hz * 0.8]], partials: [[1, 1], [2.1, 0.22, 2]], gain },
  puff: puff(start, 0.05, surface, surface * 0.6, gain * 0.5, 0.06),
});

/** Een tikje van metaal: korte boventonen die niet op elkaar passen. */
const clink = (start: number, hz: number, gain: number, seconds = 0.06): Tone => ({
  start, seconds, pitch: flat(hz), partials: [[1, 1], [1.62, 0.55, 1.4], [2.71, 0.3, 2]], gain,
});

/** Een zacht belletje. */
const bell = (start: number, hz: number, gain: number, seconds = 0.3): Tone => ({ start, seconds, pitch: flat(hz), partials: [[1, 1], [2, 0.16, 1.6], [3, 0.05, 3]], gain });

/** Een plop, als een kurk: de toon schiet omhoog en is weg. */
const plop = (start: number, from: number, to: number, gain: number, seconds = 0.07): Tone => ({
  start, seconds, pitch: [[0, from], [0.7, to], [1, to]], partials: [[1, 1], [2, 0.12]], gain, loud: [[0, 0], [0.12, 1], [0.6, 0.6], [1, 0]],
});

/** Korreltjes ruis achter elkaar: schuiven, scheuren, ritselen. */
const grains = (random: Random, start: number, seconds: number, count: number, low: number, high: number, gain: number, size = 0.03): Puff[] =>
  Array.from({ length: count }, (_, i) => {
    const hz = between(random, low, high);
    return puff(start + ((i + 0.6 * random()) * seconds) / count, size * between(random, 0.7, 1.3), hz, hz * 0.8, gain * between(random, 0.5, 1), 0.3);
  });

/** Een speelgoedtoeter, en ook een orkestje van kippen met een kazoo. */
const HORN: readonly Resonance[] = [[620, 760, 2, 1], [1400, 1600, 3, 0.5], [2600, 2800, 3, 0.1]];
const horn = (start: number, seconds: number, hz: number, loud: number, more: Partial<Song> = {}): Song => ({
  start, seconds, pitch: [[0, hz * 0.94], [0.12, hz], [0.85, hz], [1, hz * 0.95]], loud: scale([[0, 0], [0.08, 1], [0.8, 0.85], [1, 0]], loud), throat: HORN, bright: 5, breath: 0.06, rough: 0.05, ...more,
});

// --- De recepten ---

const creak = (long: number) => mix((random) => {
  // Een scharnier plakt en schiet los: een piepje dat trilt en zijn eigen gang gaat. De tik is het deurtje dat op het dak valt, zie `Cage` in render/cages.ts.
  const [low, top] = [between(random, 430, 480), between(random, 640, 720)];
  return {
    songs: [
      { start: 0.09, seconds: 0.2 * long, pitch: [[0, low], [0.6, top], [1, top * 0.9]], loud: [[0, 0], [0.3, 0.5], [1, 0]], throat: [[900, 900, 2, 1], [1700, 1700, 3, 0.4]], bright: 3, roll: [between(random, 30, 38), 0.6, 0.1], breath: 0.15 },
      { start: 0.14 + 0.2 * long, seconds: 0.42 * long, pitch: [[0, top * 0.8], [0.3, top * 1.12], [1, low * 1.1]], loud: [[0, 0], [0.25, 0.7], [1, 0]], throat: [[900, 900, 2, 1], [1700, 1700, 3, 0.4]], bright: 3, roll: [between(random, 24, 30), 0.6, 0.1], breath: 0.15 },
    ],
    tones: [clink(0.9, 900, 0.5, 0.05), thud(0.9, 260, 0.6).tone],
  };
});

const shut = mix((random) => {
  const wood = thud(0, between(random, 165, 195), 1, 620);
  // Het gaas rammelt na, steeds sneller en zachter, zoals een munt die stil komt te liggen.
  const rattle: Tone[] = [];
  for (let i = 0, start = 0.035; i < 7; i++, start += 0.055 - i * 0.004) rattle.push(clink(start + between(random, 0, 0.008), between(random, 1250, 1900), 0.24 * 0.78 ** i, 0.07));
  return { tones: [wood.tone, { ...wood.tone, start: 0.085, gain: 0.3 }, ...rattle], puffs: [wood.puff] };
});

const cackle = (count: number, ends: number) => mix((random) => {
  const songs: Song[] = [];
  let start = 0;
  for (let i = 0; i < count; i++, start += between(random, 0.13, 0.17)) songs.push(tok(random, start, 0.55 + 0.09 * i, 1.02 + 0.05 * i));
  for (let i = 0; i < ends; i++, start += 0.42) songs.push(squawk(random, start, between(random, 0.27, 0.34), 1 - 0.15 * i, 1.75 - 0.12 * i));
  return { songs };
});

const fright = (after: number) => mix((random) => ({
  // Eerst een hoog "kwèk!", en dan nog wat napruttelen.
  songs: [squawk(random, 0, between(random, 0.17, 0.22), 1, 2.05), ...Array.from({ length: after }, (_, i) => tok(random, 0.27 + i * between(random, 0.11, 0.14), 0.6 - 0.12 * i, 1.35 - 0.12 * i))],
  puffs: [0, 1, 2, 3].map((i) => puff(0.03 + i * 0.1 + between(random, 0, 0.01), 0.07, 700, 1300, 0.2 - 0.03 * i, 0.4, 0.9)),
}));

/** Meetellen. De laatste is langer, en krijgt een belletje mee. */
const count = mix((random) => ({ songs: [tok(random, 0, 1, 1.1, { seconds: 0.13, rough: 0.05, bright: 4.5 })], tones: [bell(0, TOK * 1.1 * 2, 0.12, 0.12)] }));
const lastCount = mix((random) => ({
  songs: [squawk(random, 0, 0.32, 1, 1.55)],
  tones: [bell(0.01, TOK * 1.5 * 2, 0.3, 0.45), bell(0.01, TOK * 1.5 * 3, 0.12, 0.35)],
}));

const land = mix((random) => {
  const body = thud(0, between(random, 105, 130), 1, 340);
  return { tones: [body.tone], puffs: [body.puff, puff(0.01, 0.1, 420, 260, 0.5, 0.2), ...grains(random, 0.03, 0.12, 4, 1300, 2300, 0.13)] };
});

const curious = (asks: number) => mix((random) => {
  const songs: Song[] = [];
  let start = 0;
  for (let i = 0; i < asks; i++, start += 0.3) songs.push(hum(start, 0.27, scale([[0, 230], [0.4, 225], [1, 330 + 40 * i]], between(random, 0.95, 1.05)), 0.8));
  return { songs: [...songs, tok(random, start + 0.04, 0.7, between(random, 1.05, 1.2))] };
});

const peel = mix((random) => ({
  // De lijm laat los: krrr, en dan plop.
  puffs: grains(random, 0, 0.13, 7, 900, 1900, 0.35, 0.018),
  tones: [plop(0.15, between(random, 260, 310), between(random, 820, 980), 1)],
}));

const stick = mix((random) => {
  const hz = between(random, 380, 440);
  // Twee keer aandrukken, de tweede keer steviger.
  return { tones: [plop(0, hz, hz * 0.6, 0.6, 0.05), plop(0.13, hz * 1.1, hz * 0.55, 1, 0.07)], puffs: [puff(0, 0.04, 700, 400, 0.4), puff(0.13, 0.05, 800, 400, 0.6)] };
});

const nibble = (bites: number) => mix((random) => {
  const puffs: Puff[] = [];
  for (let i = 0, start = 0; i < bites; i++, start += between(random, 0.085, 0.12))
    puffs.push(puff(start, 0.035, between(random, 1500, 2300), 1200, 0.8 * between(random, 0.6, 1), 0.15, 1.6), puff(start + 0.012, 0.03, 2700, 2000, 0.3, 0.2), puff(start, 0.045, 480, 320, 0.7, 0.15, 1.6));
  return { puffs };
});

const purr = mix((random) => {
  const tune = between(random, 0.94, 1.06);
  const long = between(random, 0.75, 1);
  return {
    songs: [
      hum(0, long, scale([[0, 235], [0.4, 295], [1, 240]], tune), 1, { roll: [between(random, 19, 23), 0.75, 0.12] }),
      hum(long + 0.05, 0.3, scale([[0, 260], [0.4, 285], [1, 205]], tune), 0.55, { roll: [between(random, 15, 18), 0.5, 0.08] }),
    ],
  };
});

const mine = (again: boolean) => mix((random) => ({
  // Kort en beslist, en dan nog eentje erachteraan: "mijn. tok!"
  songs: [
    cry(0, between(random, 0.2, 0.25), [[0, 0.95], [0.3, 1.3], [1, 0.78]], [[0, 0], [0.1, 1], [0.6, 0.8], [1, 0]], { rough: 0.3, bright: 7 }),
    tok(random, 0.27, 0.85, 0.86, { rough: 0.3 }),
    ...(again ? [tok(random, 0.41, 0.7, 0.8, { rough: 0.3 })] : []),
  ],
}));

/** Karton laat alleen het lage deel door, en bromt zelf een beetje mee. */
const BOX: readonly Resonance[] = [[310, 390, 2.2, 1], [680, 760, 2, 0.16]];
const boxed = (times: number) => mix((random) => ({
  songs: Array.from({ length: times }, (_, i) => tok(random, i * between(random, 0.17, 0.24), 1 - 0.2 * i, between(random, 0.88, 1), { throat: BOX, bright: 3, breath: 0.05 })),
  tones: Array.from({ length: times }, (_, i) => ({ start: i * 0.2, seconds: 0.09, pitch: flat(172), partials: [[1, 1]] as const, gain: 0.12 })),
}));

const shove = (strokes: number) => mix((random) => ({
  puffs: Array.from({ length: strokes }, (_, i) => {
    const start = i * 0.24;
    const hz = between(random, 420, 560);
    return [puff(start, 0.2, hz, hz * 1.4, 0.8, 0.45, 0.8), ...grains(random, start, 0.17, 8, 600, 1500, 0.4, 0.022)];
  }).flat(),
}));

const boxDown = mix((random) => {
  const box = thud(0.05, between(random, 125, 150), 1, 420);
  return { tones: [box.tone], puffs: [puff(0, 0.07, 700, 350, 0.25, 0.8, 0.8), { ...box.puff, gain: 0.8 }, puff(0.1, 0.05, 900, 600, 0.35), ...grains(random, 0.14, 0.09, 3, 800, 1400, 0.2)] };
});

const jab = mix((random) => ({
  puffs: [puff(0, 0.1, 420, between(random, 1100, 1400), 0.6, 0.75, 0.9), puff(0.085, 0.03, 1000, 700, 0.8, 0.1, 1.6)],
  tones: [{ ...thud(0.085, between(random, 200, 230), 0.7).tone, seconds: 0.07 }],
}));

const wallop = mix((random) => {
  const glove = thud(0, between(random, 120, 145), 1, 800);
  return { tones: [glove.tone], puffs: [{ ...glove.puff, gain: 0.7 }, puff(0.004, 0.06, 1500, 700, 0.35, 0.1)], songs: [tok(random, 0.07, 0.4, 0.8, { breath: 0.4 })] };
});

const topple = mix((random) => {
  const [first, second] = [thud(0.5, 110, 1, 380), thud(0.66, 135, 0.4, 420)];
  // Ze zakt weg met een steeds lager "ooooh", en stuitert nog een keer na.
  return {
    songs: [cry(0, 0.47, scale([[0, 1.25], [0.15, 1.5], [1, 0.62]], between(random, 0.95, 1.06)), [[0, 0], [0.12, 0.7], [0.75, 0.5], [1, 0]], { roll: [9, 0.35, 0.1], bright: 3.5, rough: 0.06 })],
    tones: [first.tone, second.tone], puffs: [first.puff, second.puff, ...grains(random, 0.54, 0.16, 5, 1200, 2200, 0.12)],
  };
});

const stars = mix((random) => ({
  // Een rondje belletjes, op en neer, alsof ze om haar kop draaien.
  tones: [0, 4, 7, 9, 7, 4, 0].map((step, i) => bell(i * 0.13 + between(random, 0, 0.02), 660 * up(step), 0.8 - 0.07 * i, 0.26)),
  songs: [hum(0.05, 0.9, [[0, 270], [0.3, 310], [0.6, 260], [1, 285]], 0.4, { roll: [5, 0.5, 0.1] })],
}));

const foam = mix((random) => {
  const hz = between(random, 250, 300);
  return { tones: [{ start: 0.004, seconds: 0.12, pitch: [[0, hz], [0.4, hz * 1.5], [1, hz * 1.3]], partials: [[1, 1], [2, 0.18]], gain: 0.8, loud: [[0, 0], [0.1, 1], [0.4, 0.4], [1, 0]] }], puffs: [puff(0, 0.045, 520, 320, 0.9, 0.1, 1)] };
});

const pant = mix((random) => {
  const pace = between(random, 0.14, 0.17);
  return {
    puffs: [0, 1, 2, 3, 4, 5].map((i) => (i % 2 ? puff(i * pace, pace * 0.8, 1250, 850, 0.8 - 0.08 * i, 0.35, 1.3) : puff(i * pace, pace * 0.7, 800, 1300, 0.5 - 0.05 * i, 0.6, 1.3))),
    songs: [1, 3, 5].map((i) => cry(i * pace, pace * 0.6, [[0, 1.1], [1, 0.85]], [[0, 0], [0.3, 0.32], [1, 0]], { breath: 0.8, bright: 3 })),
  };
});

/** Het knopje van een stoplicht, en dan de kleur: groen gaat omhoog en rood omlaag. */
const signal = (first: number, second: number) => mix((random) => {
  const tune = between(random, 0.99, 1.01);
  return {
    tones: [clink(0, 1150, 0.5, 0.03), clink(0.035, 850, 0.7, 0.045), bell(0.08, first * tune, 0.7, 0.2), bell(0.19, second * tune, 0.8, 0.34)],
    puffs: [puff(0, 0.012, 1800, 1500, 0.4), puff(0.035, 0.014, 1300, 1000, 0.5)],
  };
});

/** Vier tellen: bonk, tsk, bonk-bonk, tsk, met een melodietje van toks eroverheen. In dezelfde maat als het dansen: 0,4 seconde per tel. */
const groove = (tune: readonly (number | null)[]) => mix((random) => {
  const beat = 0.2;
  const kick = (at: number, gain: number) => thud(at * beat, 92, gain, 260);
  const kicks = [kick(0, 1), kick(4, 0.9), kick(5, 0.5)];
  return {
    tones: kicks.map(({ tone }) => tone),
    puffs: [...kicks.map(({ puff: slap }) => slap), ...[2, 6].map((at) => puff(at * beat, 0.07, 1900, 1500, 0.6, 0.08, 1)), ...[1, 3, 5, 7].map((at) => puff(at * beat, 0.025, 3000, 2800, 0.12, 0.1, 1.4))],
    songs: tune.flatMap((step, i) => (step === null ? [] : [tok(random, i * beat, 0.7, up(step), { rough: 0.05, pitch: scale([[0, 1.04], [0.4, 1], [1, 0.9]], TOK * up(step)) })])),
  };
});

const honk = (notes: readonly (readonly [start: number, seconds: number])[]) => mix((random) => {
  const hz = between(random, 370, 400);
  return { songs: notes.flatMap(([start, seconds]) => [horn(start, seconds, hz, 0.8), horn(start, seconds, hz * 1.26, 0.55)]) };
});

const skid = mix((random) => {
  const hz = between(random, 620, 720);
  const long = between(random, 0.24, 0.34);
  return {
    tones: [{ start: 0, seconds: long, pitch: [[0, hz * 0.9], [0.2, hz * 1.12], [1, hz * 0.82]], partials: [[1, 1], [2.02, 0.3], [3.03, 0.08]], gain: 0.5, loud: [[0, 0], [0.12, 1], [0.6, 0.6], [1, 0]] }],
    puffs: [puff(0, long, 1100, 750, 0.5, 0.2, 1.4)],
  };
});

/** Drie piepjes, als een heel klein vrachtwagentje. */
const reverse = (halves: number) => mix(() => ({
  tones: [0, 1, 2].map((i) => ({ start: i * 0.3, seconds: 0.15, pitch: flat(587 * up(halves)), partials: [[1, 1], [3, 0.09]] as const, gain: 0.8, loud: [[0, 0], [0.08, 1], [0.85, 0.9], [1, 0]] as const })),
}));

const hop = mix((random) => ({
  songs: [cry(0, between(random, 0.12, 0.15), scale([[0, 0.85], [0.7, 1.5], [1, 1.55]], between(random, 0.95, 1.06)), [[0, 0], [0.15, 0.8], [0.7, 1], [1, 0]], { breath: 0.35 })],
  puffs: [puff(0.1, 0.05, 900, 1300, 0.25, 0.3)],
}));

const whoosh = mix((random) => {
  const top = between(random, 1250, 1600);
  const long = between(random, 0.36, 0.46);
  return {
    puffs: [{ start: 0, seconds: long, pitch: [[0, 380], [0.5, top], [1, 420]], sharpness: 1.3, gain: 1, attack: 0.5 }],
    tones: [{ start: 0.02, seconds: long * 0.9, pitch: [[0, 330], [0.5, 760], [1, 380]], partials: [[1, 1]], gain: 0.22, loud: [[0, 0], [0.5, 1], [1, 0]] }],
  };
});

const bonk = mix((random) => {
  const hz = between(random, 330, 390);
  // Een holle kokosnoot, en daarna een beduusde tok.
  return {
    tones: [{ start: 0, seconds: 0.13, pitch: [[0, hz * 1.15], [0.2, hz], [1, hz * 0.96]], partials: [[1, 1], [2.42, 0.4, 1.8], [4.1, 0.12, 3]], gain: 1 }],
    puffs: [puff(0, 0.018, 900, 700, 0.5)], songs: [tok(random, 0.3, 0.4, 0.82, { beak: flat(0.1) })],
  };
});

const fanfare = (chords: readonly (readonly number[])[]) => mix((random) => ({
  songs: chords.flatMap((chord, i) => chord.map((step) => {
    const isLast = i === chords.length - 1;
    // Elke kip zet net iets anders in, en net niet zuiver.
    return horn(i * 0.15 + between(random, 0, 0.018), isLast ? 0.6 : 0.12, 392 * up(step) * between(random, 0.994, 1.006), 0.6, { rough: 0.1, roll: isLast ? [6.5, 0.2, 0.03] : [6.5, 0, 0] });
  })),
}));

const party = mix((random) => ({
  tones: [plop(0, 170, 460, 1, 0.08), { ...thud(0, 130, 0.5).tone, seconds: 0.09 }],
  puffs: [puff(0, 0.07, 700, 1000, 0.6), ...grains(random, 0.1, 0.55, 11, 1500, 2700, 0.38, 0.05)],
}));

const cup = mix((random) => {
  const hz = between(random, 560, 620);
  const cling = (start: number, gain: number, tune = 1): Tone => ({ start, seconds: 1.1, pitch: flat(hz * tune), partials: [[1, 1], [1.003, 0.5], [2.74, 0.28, 1.5], [5.2, 0.06, 2.5]], gain });
  return { tones: [cling(0, 0.9), cling(0.17, 0.7, up(3))], puffs: [puff(0, 0.012, 1500, 1200, 0.25)] };
});

const lock = mix((random) => ({
  // Het schuifje schuurt opzij, en dan springt het slotje open.
  puffs: [...grains(random, 0, 0.07, 5, 1400, 2100, 0.35, 0.02), puff(0.09, 0.012, 1900, 1500, 0.5)],
  tones: [clink(0, 780, 0.25, 0.03), clink(0.09, between(random, 1050, 1250), 1, 0.07), clink(0.118, 760, 0.55, 0.06)],
}));

const few = mix((random) => ({ songs: [tok(random, 0)] }));
const pair = mix((random) => ({ songs: [tok(random, 0, 0.8), tok(random, between(random, 0.16, 0.24), 1, between(random, 0.92, 1.12))] }));
const longTok = mix((random) => ({ songs: [tok(random, 0, 0.6), drawl(random, 0.17, 0.8, between(random, 1.15, 1.35))] }));

const [brown, black] = [hen('brown'), hen('black')];

/** Van elk geluid een paar uitvoeringen. Wat hier twee keer staat, klinkt vaker. Pikken, fladderen en lopen doen ze zoals elke kip. */
export const HEN_RECIPES: Readonly<Record<HenTake, readonly Render[]>> = {
  'slot': [lock, lock, lock],
  'deur-open': [creak(1), creak(1.1), creak(0.9)],
  'deur-dicht': [shut, shut, shut],
  'fladder': [...brown.jump, ...black.jump, ...brown.jump],
  'tok': [few, pair, few, longTok, pair],
  'kakel': [cackle(3, 1), cackle(4, 1), cackle(3, 2)],
  'schrik': [fright(2), fright(3), fright(1)],
  // De laatste in de rij is voor de laatste tel, zie `play` in henSounds.ts.
  'tel': [count, count, count, lastCount],
  'pik': [...brown.eat, ...black.eat],
  'stap': [...brown.step, ...black.step],
  'plof': [land, land, land],
  'speur': [curious(1), curious(2), curious(1)],
  'snor-plop': [peel, peel, peel],
  'snor-plak': [stick, stick],
  'knabbel': [nibble(3), nibble(4), nibble(2)],
  'knuffel': [purr, purr, purr],
  'mijn': [mine(false), mine(true), mine(false)],
  'doos-tok': [boxed(1), boxed(2), boxed(1)],
  'doos-schuif': [shove(1), shove(2), shove(1)],
  'doos-plof': [boxDown, boxDown],
  'stoot': [jab, jab, jab, jab],
  'raak': [wallop, wallop, wallop],
  'omver': [topple, topple],
  'sterretjes': [stars, stars],
  'tik': [foam, foam, foam],
  'hijg': [pant, pant],
  'klik-groen': [signal(440, 587)],
  'klik-rood': [signal(440, 330)],
  'dans': [groove([0, null, 4, null, 7, 4, null, 0]), groove([7, null, 4, 4, 0, null, 2, null]), groove([0, 0, null, 5, null, 4, 2, null])],
  'toeter': [honk([[0, 0.11], [0.16, 0.2]]), honk([[0, 0.28]]), honk([[0, 0.09], [0.13, 0.09], [0.26, 0.2]])],
  'piep-band': [skid, skid, skid],
  'achteruit': [reverse(0), reverse(-1)],
  'hup': [hop, hop, hop],
  'zoef': [whoosh, whoosh, whoosh],
  'kop-bonk': [bonk, bonk],
  'tada': [fanfare([[0, 4, 7], [5, 9, 12]]), fanfare([[0, 4, 7], [0, 4, 7], [5, 9, 12]])],
  'confetti': [party, party],
  'beker': [cup, cup],
};

/** Neemt alles op, en geeft elk geluid af zodra het klaar is. Zo is het slotje er al terwijl de beker nog moet. */
export function recordHens(rate: number, random: Random, done: (sounds: HenRecording['sounds']) => void): void {
  for (const [name, renders] of Object.entries({ ...HEN_RECIPES, ...RATTLE_RECIPES })) done({ [name]: renders.map((render) => render(rate, random)) });
}
