import { COUNTDOWN_SECONDS } from '../sim/lobby';
import { nextTake, type Heard } from './hearing';
import { HenMotor } from './henMotor';
import { PEAK } from './henSynth';
import { RattleSounds, isRattle } from './rattleSounds';
import type { RattleSound } from './rattleTakes';
import type { Samples } from './voices/voice';

/**
 * Alle geluiden van de kooien en hun kippen. De kippen roepen alleen een naam; hoe het klinkt staat in henTakes.ts, en hoe
 * hard en hoe vaak het mag, staat hier.
 */
export const HEN_SOUNDS = [
  // Voor elke kip
  'slot', 'deur-open', 'deur-dicht', 'fladder', 'tok', 'kakel', 'schrik', 'tel', 'pik', 'stap', 'plof',
  // 1 tot 3: speurneus, sla en doos
  'speur', 'snor-plop', 'snor-plak', 'knabbel', 'knuffel', 'mijn', 'doos-tok', 'doos-schuif', 'doos-plof',
  // 4 tot 6: boksen, tikken en stoplicht
  'stoot', 'raak', 'omver', 'sterretjes', 'tik', 'hijg', 'klik-groen', 'klik-rood', 'dans',
  // 7 tot 9: auto, salto en toernooi
  'toeter', 'piep-band', 'achteruit', 'hup', 'zoef', 'kop-bonk', 'tada', 'confetti', 'beker',
] as const;

/** Wat de computer zelf maakt. */
export type HenTake = (typeof HEN_SOUNDS)[number];
/**
 * `roep` is geen kip maar het kindje dat achter de Petryk-kip aan loopt, met de opname uit `petryk.mp3`. Zie `HenSounds.call`.
 * Het geratel langs de tralies staat in rattleSounds.ts, en bij `stilte` houdt elke kip meteen haar snavel.
 */
export type HenSound = HenTake | 'roep' | RattleSound | 'stilte';

/** Wat de worker terugstuurt: een of meer geluiden, elk in een paar uitvoeringen. */
export interface HenRecording {
  sounds: Readonly<Partial<Record<HenTake | RattleSound, Samples[]>>>;
}

interface Rule {
  /** Hoogste uitslag vlak bij je oor. De roep van het dier van een andere speler komt tot ongeveer 0,22, en die van je eigen dier tot 0,14. */
  loud: number;
  /** Minstens zoveel seconden tussen twee keer. */
  gap: number;
  /** Zo vaak binnen anderhalve minuut klinkt het nog als nieuw. Daarna wordt het zachter en zeldzamer. */
  fresh: number;
  /** Volgt op wat een speler doet. Dat hoor je altijd, hoe vaak het ook gebeurt. */
  always?: true;
}

export const RULES: Readonly<Record<HenTake, Rule>> = {
  'slot': { loud: 0.16, gap: 0.12, fresh: 6, always: true },
  'deur-open': { loud: 0.18, gap: 0.12, fresh: 6, always: true },
  'deur-dicht': { loud: 0.22, gap: 0.12, fresh: 6, always: true },
  'kakel': { loud: 0.11, gap: 0.3, fresh: 6, always: true },
  'schrik': { loud: 0.115, gap: 0.25, fresh: 6, always: true },
  'tel': { loud: 0.12, gap: 0.4, fresh: 15, always: true },

  'fladder': { loud: 0.09, gap: 0.25, fresh: 4 },
  'tok': { loud: 0.09, gap: 0.35, fresh: 3 },
  'pik': { loud: 0.12, gap: 0.12, fresh: 6 },
  'stap': { loud: 0.05, gap: 0.07, fresh: 30 },
  'plof': { loud: 0.12, gap: 0.15, fresh: 5 },

  'speur': { loud: 0.095, gap: 1.2, fresh: 2 },
  'snor-plop': { loud: 0.07, gap: 0.5, fresh: 2 },
  'snor-plak': { loud: 0.075, gap: 0.5, fresh: 2 },
  'knabbel': { loud: 0.085, gap: 0.35, fresh: 5 },
  'knuffel': { loud: 0.15, gap: 1.5, fresh: 2 },
  'mijn': { loud: 0.08, gap: 0.8, fresh: 2 },
  'doos-tok': { loud: 0.11, gap: 0.5, fresh: 3 },
  'doos-schuif': { loud: 0.06, gap: 0.3, fresh: 5 },
  'doos-plof': { loud: 0.2, gap: 0.3, fresh: 3 },

  'stoot': { loud: 0.1, gap: 0.12, fresh: 9 },
  'raak': { loud: 0.21, gap: 0.2, fresh: 4 },
  'omver': { loud: 0.105, gap: 1, fresh: 2 },
  'sterretjes': { loud: 0.05, gap: 1, fresh: 2 },
  'tik': { loud: 0.09, gap: 0.25, fresh: 4 },
  'hijg': { loud: 0.05, gap: 1, fresh: 3 },
  'klik-groen': { loud: 0.065, gap: 0.6, fresh: 3 },
  'klik-rood': { loud: 0.1, gap: 0.6, fresh: 3 },
  'dans': { loud: 0.11, gap: 1.4, fresh: 4 },

  'toeter': { loud: 0.11, gap: 0.8, fresh: 2 },
  'piep-band': { loud: 0.055, gap: 0.4, fresh: 3 },
  'achteruit': { loud: 0.028, gap: 1, fresh: 2 },
  'hup': { loud: 0.07, gap: 0.4, fresh: 3 },
  'zoef': { loud: 0.055, gap: 0.4, fresh: 3 },
  'kop-bonk': { loud: 0.17, gap: 0.5, fresh: 3 },
  'tada': { loud: 0.11, gap: 1.5, fresh: 2 },
  'confetti': { loud: 0.13, gap: 0.8, fresh: 2 },
  'beker': { loud: 0.05, gap: 0.8, fresh: 2 },
};

/** Meer kippengeluiden tegelijk wordt een brij. Wat het zachtst aankomt, valt af. */
const MOST = 6;
/** Zachter dan dit hoor je toch niet. */
const SILENT = 0.0012;
/** In zoveel seconden is een geluid voor een groot deel vergeten, en dus weer nieuw. */
const FORGET = 90;
/** Zo zacht wordt een geluid dat altijd te horen moet zijn hooguit. */
const ALWAYS_LEAST = 0.65;
/** Bij het aftellen gaat elke tok zoveel halve tonen omhoog. Zit er meer tijd tussen dan dit, dan begint er een nieuwe reeks. */
const COUNT_RISE = 1.5;
const COUNT_PAUSE = 1.7;

/** Zo hard is het kindje op zijn hoogst: harder dan een tok, en zachter dan het dier van een andere speler. */
const CALL_LOUD = 0.17;
/** Vraagt niemand meer om de roep, dan sterft hij na zoveel seconden vanzelf weg. En zo snel gaat dat. */
const CALL_HOLD = 0.15;
const CALL_FADE = 0.07;
const CALL_TAIL = 0.5;

/** Het stuk van een opname waarin geroepen wordt, in seconden, en hoe hard het daar op zijn hoogst is. */
interface Call { buffer: AudioBuffer; from: number; length: number; peak: number }
interface Calling { source: AudioBufferSourceNode; gain: GainNode; panner: StereoPannerNode }

interface Playing {
  loudness: number;
  always: boolean;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

/** Hoe vaak een geluid de laatste tijd klonk, en wanneer voor het laatst. */
interface Memory {
  count: number;
  at: number;
  take?: number;
}

/** Laat de kippen horen. Werkt pas nadat er geklikt is, net als alle andere geluiden. */
export class HenSounds {
  private context: AudioContext | null = null;
  private output: AudioNode | null = null;
  private readonly takes = new Map<string, AudioBuffer[]>();
  private readonly memory = new Map<HenTake, Memory>();
  private playing: Playing[] = [];
  private engine: HenMotor | null = null;
  private readonly rattle = new RattleSounds();
  /** De hoeveelste tel de laatste was. */
  private counted = 0;
  private recorded: Call | null = null;
  private calling: Calling | null = null;
  /** Staat uit zolang het kindje in een ronde roept. */
  mayCall = true;
  private asked = -Infinity;

  start(context: AudioContext, output: AudioNode): void {
    this.context = context;
    this.output = output;
    this.engine = new HenMotor(context, output);
    this.rattle.start(context, output);
    const worker = new Worker(new URL('./henWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<HenRecording>) => this.keep(data);
    worker.postMessage({ rate: context.sampleRate });
  }

  /** De opname van het kindje, die `Sounds` al uitgepakt heeft. */
  record(buffer: AudioBuffer, from: number, length: number): void {
    const samples = buffer.getChannelData(0);
    let peak = 0;
    for (let i = Math.floor(from * buffer.sampleRate); i < Math.min(samples.length, (from + length) * buffer.sampleRate); i++) peak = Math.max(peak, Math.abs(samples[i]!));
    if (peak > 0) this.recorded = { buffer, from, length, peak };
  }

  /**
   * De roep van het kindje. Vraag er elk beeld om zolang hij roept: dan klinkt hij van de plek waar hij nu loopt, en is hij
   * vanzelf stil zodra hij uit beeld is. Er is er nooit meer dan één tegelijk.
   */
  private call({ gain: near, pan }: Heard, strength: number): void {
    const { context, recorded } = this;
    if (!context || !recorded || !this.mayCall) return;
    const now = context.currentTime;
    const isNew = now - this.asked > CALL_HOLD * 2;
    this.asked = now;
    const level = CALL_LOUD * near * Math.min(1, strength);
    if (isNew) {
      this.hush();
      if (!(level > SILENT)) return;
      const source = new AudioBufferSourceNode(context, { buffer: recorded.buffer });
      const gain = new GainNode(context, { gain: level / recorded.peak });
      const panner = new StereoPannerNode(context, { pan });
      source.connect(gain).connect(panner).connect(this.output!);
      source.start(now, recorded.from, recorded.length);
      const calling: Calling = (this.calling = { source, gain, panner });
      source.onended = () => {
        for (const node of [source, gain, panner]) node.disconnect();
        if (this.calling === calling) this.calling = null;
      };
    }
    if (!this.calling) return;
    const { source, gain, panner } = this.calling;
    panner.pan.setTargetAtTime(pan, now, CALL_FADE);
    // De stilte staat steeds alvast klaar. Komt er een nieuw beeld, dan schuift ze op.
    gain.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime((level || 0) / recorded.peak, now, CALL_FADE);
    gain.gain.setTargetAtTime(0, now + CALL_HOLD, CALL_FADE);
    source.stop(now + CALL_HOLD + CALL_TAIL);
  }

  /** Laat het kindje snel zwijgen, zonder tik. */
  hush(): void {
    if (!this.calling) return;
    const { source, gain } = this.calling;
    const now = this.context!.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime(0, now, CALL_FADE);
    source.stop(now + CALL_TAIL);
    this.calling = null;
  }

  /** `strength` van 0 tot 1: hoe hard ze het doet, bijvoorbeeld hoe hard ze valt. `later` geldt alleen voor het geratel. */
  play(name: HenSound, heard: Heard, strength = 1, later = 0): void {
    if (name === 'roep') return this.call(heard, strength);
    if (name === 'stilte') return this.silence();
    if (isRattle(name)) return this.rattle.play(name, this.takes.get(name), heard, strength, later);
    const { context } = this;
    const buffers = this.takes.get(name);
    if (!context || !buffers?.length) return;
    const { loud, gap, fresh, always = false } = RULES[name];
    const now = context.currentTime;
    const before = this.memory.get(name);
    const quiet = before ? now - before.at : Infinity;
    const count = before ? before.count * Math.exp(-quiet / FORGET) : 0;
    // Zolang iets nieuw is, is dit nul. Bij twee keer zo vaak is het één.
    const tired = Math.max(0, count / fresh - 1);
    if (quiet < gap * (always ? 1 : (1 + 3 * tired) ** 2)) return;
    const softer = Math.max(always ? ALWAYS_LEAST : 0, 1 / (1 + 2 * tired));
    const loudness = loud * heard.gain * softer * Math.min(1, 0.3 + 0.7 * strength) * (0.88 + 0.24 * Math.random());
    // Andersom gevraagd, zodat ook een onmogelijke sterkte stil blijft.
    if (!(strength > 0 && loudness > SILENT) || !this.makeRoom(loudness, always)) return;
    let take = nextTake(buffers.length, before?.take, Math.random);
    let speed = 0.95 + 0.11 * Math.random();
    if (name === 'tel') {
      this.counted = quiet < COUNT_PAUSE ? (this.counted + 1) % COUNTDOWN_SECONDS : 0;
      const last = this.counted === COUNTDOWN_SECONDS - 1;
      take = last ? buffers.length - 1 : this.counted % (buffers.length - 1);
      speed = last ? 1 : 2 ** ((this.counted * COUNT_RISE) / 12);
    }
    this.memory.set(name, { count: count + 1, at: now, take });

    const source = new AudioBufferSourceNode(context, { buffer: buffers[take]!, playbackRate: speed });
    const gain = new GainNode(context, { gain: loudness / PEAK });
    const panner = new StereoPannerNode(context, { pan: heard.pan });
    source.connect(gain).connect(panner).connect(this.output!);
    source.start();
    const playing: Playing = { loudness, always, source, gain };
    this.playing.push(playing);
    source.onended = () => {
      this.playing = this.playing.filter((other) => other !== playing);
      for (const node of [source, gain, panner]) node.disconnect();
    };
  }

  /** De motor van de RC-kip, bij elk beeld. `speed` in meters per seconde, of null als hij uit is. */
  motor(speed: number | null, heard: Heard): void {
    this.engine?.run(speed, heard);
  }

  /** Na het kabaal is het ineens stil. Wat op een speler volgt, zoals een deurtje, gaat gewoon door. */
  private silence(): void {
    this.rattle.hush();
    for (const playing of this.playing) if (!playing.always) this.stop(playing);
  }

  /** Stil, bijvoorbeeld bij een andere tuin. */
  clear(): void {
    this.rattle.clear();
    for (const playing of this.playing) this.stop(playing);
    this.engine?.stop();
    this.hush();
  }

  private keep({ sounds }: HenRecording): void {
    const context = this.context!;
    for (const [name, list] of Object.entries(sounds)) {
      this.takes.set(name, list.map((samples) => {
        const buffer = context.createBuffer(1, samples.length, context.sampleRate);
        buffer.copyToChannel(samples, 0);
        return buffer;
      }));
    }
  }

  /** Of er plaats is. Zo niet, dan maakt het zachtste geluid plaats, en nooit iets wat op een speler volgt voor iets wat vanzelf klinkt. */
  private makeRoom(loudness: number, always: boolean): boolean {
    if (this.playing.length < MOST) return true;
    const rank = (one: Pick<Playing, 'loudness' | 'always'>) => one.loudness + Number(one.always);
    const softest = this.playing.reduce((least, other) => (rank(other) < rank(least) ? other : least));
    if (!always && rank(softest) >= rank({ loudness, always })) return false;
    this.stop(softest);
    return true;
  }

  /** Snel stil, maar zonder tik. */
  private stop(playing: Playing): void {
    const now = this.context!.currentTime;
    playing.gain.gain.setTargetAtTime(0, now, 0.015);
    playing.source.stop(now + 0.1);
    this.playing = this.playing.filter((other) => other !== playing);
  }
}
