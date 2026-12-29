import { TUNE_STEP } from './hearing';

/** Hoe het weer nu klinkt. Alles loopt van 0 tot 1. */
export interface WeatherHeard {
  rain: number;
  wind: number;
  /** Krekels. */
  night: number;
  mist: number;
  /** Je staat onder een dak: dan klinkt alles van buiten dof. */
  isInside: boolean;
}

/** Zoveel seconden duurt een stukje geluid voor het zich herhaalt. */
const LOOP = 5;
/** Zo hard is alles op zijn hardst. Een signaal van het spel moet er altijd bovenuit komen. */
const LOUD = { rain: 0.075, wind: 0.09, night: 0.014, thunder: 0.5 };
/** Zoveel hoge tonen laat de lucht door, buiten en onder een dak. */
const [OPEN, DULL] = [12000, 720];

type Fill = (samples: Float32Array, rate: number) => void;

/** Geruis met heel veel losse tikjes erin: druppels op blad en gras. */
const patter: Fill = (samples, rate) => {
  let low = 0;
  for (let i = 0; i < samples.length; i++) samples[i] = (low += 0.35 * (Math.random() * 2 - 1 - low)) * 0.55;
  for (let k = 0; k < LOOP * 260; k++) {
    const [at, loud, tone] = [Math.floor(Math.random() * samples.length), Math.random() ** 3 * 0.8, 1800 + Math.random() * 4200];
    for (let i = 0; i < rate * 0.006; i++) {
      const j = (at + i) % samples.length;
      samples[j] = samples[j]! + loud * Math.exp((-i / rate) * 900) * Math.sin((i / rate) * tone * Math.PI * 2);
    }
  }
};
const hiss: Fill = (samples) => {
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
};
/** Twee krekels, die elk hun eigen tempo hebben. */
const crickets: Fill = (samples, rate) => {
  for (const [count, tone, loud] of [[7, 4300, 1], [5, 3800, 0.45]] as const) {
    for (let c = 0; c < count; c++) for (let pulse = 0; pulse < 4; pulse++) {
      const from = Math.floor(((c + 0.2) / count) * samples.length + pulse * 0.042 * rate);
      for (let i = 0; i < rate * 0.03; i++) samples[from + i] = samples[from + i]! + loud * Math.sin((i / (rate * 0.03)) * Math.PI) * Math.sin((i / rate) * tone * Math.PI * 2);
    }
  }
};

interface Voice { gain: GainNode; tone: BiquadFilterNode; source: AudioBufferSourceNode }

/** Regen, wind, donder en krekels. Allemaal in de browser gemaakt, en alleen als het er is. */
export class WeatherSounds {
  private context: AudioContext | null = null;
  private outside: BiquadFilterNode | null = null;
  private air: BiquadFilterNode | null = null;
  private readonly voices = new Map<'rain' | 'wind' | 'night', Voice>();
  private readonly buffers = new Map<Fill, AudioBuffer>();
  private tuned = -Infinity;

  /** Geeft terug waar al het andere geluid doorheen moet: mist dempt de hoge tonen, ook van wie er loopt. */
  start(context: AudioContext, output: AudioNode): AudioNode {
    this.context = context;
    this.outside = new BiquadFilterNode(context, { type: 'lowpass', frequency: OPEN, Q: 0.3 });
    this.outside.connect(output);
    this.air = new BiquadFilterNode(context, { type: 'highshelf', frequency: 2600, gain: 0 });
    return this.air;
  }

  /** Bij elk beeld aanroepen. */
  update({ rain, wind, night, mist, isInside }: WeatherHeard): void {
    const { context, outside, air } = this;
    if (!context || !outside || !air) return;
    const now = context.currentTime;
    // Moet er iets stil worden, dan meteen: op de achtergrond komt er geen volgend beeld meer.
    const hushes = rain + wind + night === 0 && this.voices.size > 0;
    if (now - this.tuned < TUNE_STEP && !hushes) return;
    this.tuned = now;
    outside.frequency.setTargetAtTime(isInside ? DULL : OPEN, now, 0.18);
    air.gain.setTargetAtTime(-11 * mist, now, 0.3);
    // Wind komt in vlagen.
    const gust = 0.62 + 0.25 * Math.sin(now * 0.53) + 0.13 * Math.sin(now * 1.37 + 2);
    this.play('rain', patter, 'lowpass', 5200 + 2600 * rain, rain * LOUD.rain * (isInside ? 1.5 : 1));
    this.play('wind', hiss, 'bandpass', 190 + 330 * gust * wind, wind * gust * LOUD.wind);
    this.play('night', crickets, 'bandpass', 4100, night * LOUD.night);
  }

  /** De donder. `far` is hoe ver weg het insloeg, in meters: verder weg is het zachter, doffer en langer. */
  thunder(far: number): void {
    const { context, outside } = this;
    if (!context || !outside) return;
    const near = Math.max(0.25, 1 - far / 2600);
    const start = context.currentTime;
    const source = new AudioBufferSourceNode(context, { buffer: this.buffer(hiss), loop: true });
    const tone = new BiquadFilterNode(context, { type: 'lowpass', frequency: 150 + 500 * near ** 2, Q: 0.6 });
    const gain = new GainNode(context, { gain: 0.0001 });
    gain.gain.setValueAtTime(0.0001, start);
    // Een klap, en daarna rollend gerommel.
    let at = start;
    for (let i = 0; i < 6; i++) {
      const loud = LOUD.thunder * near * (i === 0 ? 1 : (0.35 + Math.random() * 0.5) * (1 - i / 7));
      gain.gain.exponentialRampToValueAtTime(loud, (at += i === 0 ? 0.05 + 0.3 * (1 - near) : 0.16 + Math.random() * 0.25));
      gain.gain.exponentialRampToValueAtTime(loud * 0.4, (at += 0.2 + Math.random() * 0.35));
    }
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 1.4);
    tone.frequency.setValueAtTime(150 + 500 * near ** 2, start);
    tone.frequency.exponentialRampToValueAtTime(90, at + 1);
    source.connect(tone).connect(gain).connect(outside);
    source.start(start, Math.random() * LOOP);
    source.stop(at + 1.5);
  }

  private play(name: 'rain' | 'wind' | 'night', fill: Fill, type: BiquadFilterType, frequency: number, loud: number): void {
    const context = this.context!;
    const now = context.currentTime;
    let voice = this.voices.get(name);
    if (loud <= 0.0005) {
      if (!voice) return;
      voice.gain.gain.setTargetAtTime(0, now, 0.2);
      voice.source.stop(now + 1.5);
      this.voices.delete(name);
      return;
    }
    if (!voice) {
      const source = new AudioBufferSourceNode(context, { buffer: this.buffer(fill), loop: true });
      voice = { source, tone: new BiquadFilterNode(context, { type, frequency, Q: 0.5 }), gain: new GainNode(context, { gain: 0 }) };
      source.connect(voice.tone).connect(voice.gain).connect(this.outside!);
      source.start(now, Math.random() * LOOP);
      this.voices.set(name, voice);
    }
    voice.gain.gain.setTargetAtTime(loud, now, 0.25);
    voice.tone.frequency.setTargetAtTime(frequency, now, 0.3);
  }

  private buffer(fill: Fill): AudioBuffer {
    const known = this.buffers.get(fill);
    if (known) return known;
    const { sampleRate } = this.context!;
    const made = this.context!.createBuffer(1, sampleRate * LOOP, sampleRate);
    fill(made.getChannelData(0), sampleRate);
    this.buffers.set(fill, made);
    return made;
  }
}
