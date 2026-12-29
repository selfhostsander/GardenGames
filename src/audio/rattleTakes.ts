// De recepten voor het rammelen langs de kooien: de spijlen, en voor elke kip een eigen gil. Alles in seconden en hertz.
import { CHOICES, type GameChoice } from '../sim/modes';
import { HEN_THROAT, flat, mix, scale, type Curve, type Resonance, type Song, type Tone } from './henSynth';
import { between } from './voices/synth';
import type { Random, Render } from './voices/voice';

/** `spijl` en `paal` zijn de tralies, `gil-...` is de kip van dat spel, en `natok` is die ene tok na de stilte. */
export type RattleSound = 'spijl' | 'paal' | 'natok' | `gil-${GameChoice}`;

/** De toon waar de rij op gestemd is, en hoeveel halve tonen elke kip daarboven zit. Van links naar rechts loopt het op, zonder valse stap. */
const ROOT = 345;
const TUNES: Readonly<Record<GameChoice, number>> = { impostor: -5, petryk: -3, hide: 0, ffa: 2, tag: 4, light: 7, race: 9, parkour: 12, tournament: 14 };
const up = (halves: number): number => 2 ** (halves / 12);

const TOK_LOUD: Curve = [[0, 0], [0.07, 1], [0.32, 0.7], [0.7, 0.2], [1, 0]];
const CRY_LOUD: Curve = [[0, 0], [0.08, 1], [0.6, 0.8], [1, 0]];

/** Eén tok op deze toon. */
const tok = (start: number, hz: number, loud = 1, more: Partial<Song> = {}): Song => ({
  start, seconds: 0.1, loud: scale(TOK_LOUD, loud), pitch: scale([[0, 1.08], [0.2, 1.05], [0.6, 0.97], [1, 0.78]], hz), beak: [[0, 0.6], [0.3, 0.5], [1, 0]], rough: 0.16, ...more,
});

/** Een kreet met open snavel. `bend` is keer de toon. */
const cry = (start: number, seconds: number, hz: number, bend: Curve, loud = 1, more: Partial<Song> = {}): Song => ({
  start, seconds, loud: scale(CRY_LOUD, loud), pitch: scale(bend, hz), beak: [[0, 0.4], [0.2, 1], [0.7, 0.8], [1, 0.1]], bright: 6, rough: 0.14, ...more,
});

const bell = (start: number, hz: number, gain: number, seconds = 0.28): Tone => ({ start, seconds, pitch: flat(hz), partials: [[1, 1], [2, 0.16, 1.6], [3, 0.05, 3]], gain });

/** Karton laat alleen het lage deel door. */
const BOX: readonly Resonance[] = [[330, 420, 2.2, 1], [700, 800, 2, 0.2]];
/** Een toeter. */
const HORN: readonly Resonance[] = [[620, 760, 2, 1], [1400, 1600, 3, 0.5], [2600, 2800, 3, 0.1]];

/** Elke gil begint meteen, want hij hoort bij het moment dat je langskomt. */
const CRIES: Readonly<Record<GameChoice, (hz: number, random: Random) => { songs: Song[]; tones?: Tone[] }>> = {
  // De speurneus: "tok? toooek?"
  impostor: (hz) => ({ songs: [tok(0, hz * 1.05, 0.8), cry(0.12, 0.24, hz, [[0, 0.95], [0.4, 1], [1, 1.5]], 1, { bright: 4.5 })] }),
  // De dame met de oorpluimen: een lange, rollende "toooook".
  petryk: (hz, random) => ({ songs: [cry(0, 0.4, hz, [[0, 1.1], [0.25, 1], [0.8, 1.22], [1, 0.95]], 1, { roll: [between(random, 15, 19), 0.5, 0.08], rough: 0.05 })] }),
  // Uit de doos, gedempt: "wok-wok". Er zit hier niemand.
  hide: (hz) => ({ songs: [tok(0, hz, 1, { throat: BOX, bright: 3.2, seconds: 0.13 }), tok(0.17, hz * 0.84, 0.8, { throat: BOX, bright: 3.2, seconds: 0.15 })] }),
  // Twee schorre stoten.
  ffa: (hz) => ({ songs: [cry(0, 0.11, hz, [[0, 1.3], [1, 0.85]], 0.9, { rough: 0.45, breath: 0.35 }), cry(0.14, 0.17, hz, [[0, 1.45], [0.3, 1.3], [1, 0.8]], 1, { rough: 0.45, breath: 0.35 })] }),
  // Tik-tik-tik-jij!
  tag: (hz, random) => ({ songs: [...[0, 1, 2].map((i) => tok(i * between(random, 0.07, 0.08), hz * (1 + 0.06 * i), 0.75, { seconds: 0.07 })), cry(0.24, 0.16, hz, [[0, 1.2], [0.3, 1.5], [1, 1.1]])] }),
  // Een tok met het belletje van een overweg.
  light: (hz) => ({ songs: [tok(0, hz, 1), tok(0.15, hz * up(-3), 0.9)], tones: [bell(0.005, hz * 2, 0.3), bell(0.155, hz * 2 * up(-3), 0.3)] }),
  // Tuut-tuut, aan de kant.
  race: (hz) => ({ songs: [[0, 0.09], [0.13, 0.19]].flatMap(([start, seconds]) => [1, 1.26].map((step) => cry(start!, seconds!, hz * step * 0.75, [[0, 0.94], [0.12, 1], [1, 0.96]], 0.7, { throat: HORN, bright: 5, breath: 0.06, rough: 0.05 }))) }),
  // Een salto: omhoog, over de kop en weer neer.
  parkour: (hz) => ({ songs: [cry(0, 0.3, hz, [[0, 0.7], [0.35, 1.3], [0.7, 0.85], [1, 1.1]], 1, { bright: 5, rough: 0.05 })] }),
  // De kampioen: "ta-táá!"
  tournament: (hz) => ({ songs: [tok(0, hz * up(-5), 0.8), ...[0, -5].map((step) => cry(0.11, 0.28, hz * up(step), [[0, 0.96], [0.15, 1], [0.85, 1], [1, 0.9]], 0.65, { roll: [7, 0.2, 0.03], rough: 0.06 }))] }),
};

const gil = (id: GameChoice): Render => mix((random) => CRIES[id](ROOT * up(TUNES[id]) * between(random, 0.985, 1.015), random));

/** Een vleugel of een poot die een draad laat springen: een kort, dof tikje. Er gaan er wel twintig per seconde voorbij. */
const rod = mix((random) => ({
  tones: [{ start: 0, seconds: 0.055, pitch: flat(between(random, 930, 1180)), partials: [[1, 1], [1.62, 0.5, 1.5], [2.71, 0.2, 2.4]], gain: 0.8 }],
  puffs: [{ start: 0, seconds: 0.02, pitch: flat(1500), sharpness: 1.2, gain: 0.4, attack: 0.1 }],
}));

/** De houten paal tussen twee kooien. Zo hoor je hoeveel kooien er voorbijgaan. */
const post = mix((random) => ({
  tones: [{ start: 0, seconds: 0.08, pitch: [[0, 400], [0.3, between(random, 300, 330)], [1, 280]], partials: [[1, 1], [2.3, 0.35, 1.8]], gain: 1 }],
  puffs: [{ start: 0, seconds: 0.03, pitch: [[0, 900], [1, 500]], sharpness: 1.1, gain: 0.5, attack: 0.08 }],
}));

/** Droog, klein en een beetje verongelijkt. */
const last = mix((random) => ({ songs: [tok(0, ROOT * between(random, 0.94, 1.02), 1, { seconds: 0.13, throat: HEN_THROAT, rough: 0.1 })] }));

/** Van elk geluid een paar uitvoeringen. */
export const RATTLE_RECIPES: Readonly<Record<RattleSound, readonly Render[]>> = {
  spijl: [rod, rod, rod, rod], paal: [post, post, post], natok: [last, last, last],
  ...(Object.fromEntries(CHOICES.map((id) => [`gil-${id}`, [gil(id), gil(id), gil(id)]])) as Record<`gil-${GameChoice}`, Render[]>),
};
