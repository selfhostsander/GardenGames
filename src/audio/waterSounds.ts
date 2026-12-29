import type { Heard } from './hearing';

/** Hoe het water nu klinkt: de druk van 0 tot 1, en hoe je de slang en de plek waar het neerkomt hoort. */
export interface Flow {
  power: number;
  hose: Heard;
  landing: Heard;
  /** Op gras ruist het, tegen een ding klettert het. */
  onGrass: boolean;
}

/** Een ruis die doorloopt, met een eigen filter en richting. */
interface Voice { gain: GainNode; filter: BiquadFilterNode; pan: StereoPannerNode; source: AudioBufferSourceNode }

/** De kraan, de slang en alles wat nat wordt. Allemaal in de browser gemaakt. */
export class WaterSounds {
  private context: AudioContext | null = null;
  private output: AudioNode | null = null;
  /** Twee seconden ruis, waar elk kort geluidje een stukje uit pakt. Die deelt hij met `Sounds`. */
  noise: AudioBuffer | null = null;
  private voices: { hiss: Voice; splash: Voice } | null = null;

  start(context: AudioContext, output: AudioNode): void {
    [this.context, this.output] = [context, output];
    this.noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  }

  /** Het sissen van de slang en het kletteren op het gras. Bij elk beeld aanroepen; null zet het uit. */
  flow(flow: Flow | null): void {
    if (!this.context) return;
    const now = this.context.currentTime;
    if (!flow) {
      if (!this.voices) return;
      for (const { gain, source } of Object.values(this.voices)) {
        gain.gain.setTargetAtTime(0, now, 0.08);
        source.stop(now + 0.6);
      }
      this.voices = null;
      return;
    }
    this.voices ??= { hiss: this.voice('bandpass', 4200, 0.8), splash: this.voice('lowpass', 1700, 0.4) };
    const { hiss, splash } = this.voices;
    const { power, hose, landing, onGrass } = flow;
    // Een slang die zwiept, klinkt nooit twee tellen gelijk.
    const flutter = 0.8 + 0.2 * Math.sin(now * 31) * Math.sin(now * 13.7);
    hiss.gain.gain.setTargetAtTime(0.085 * power * hose.gain * flutter, now, 0.03);
    hiss.filter.frequency.setTargetAtTime(2600 + 2100 * power, now, 0.05);
    hiss.pan.pan.setTargetAtTime(hose.pan, now, 0.05);
    splash.gain.gain.setTargetAtTime((onGrass ? 0.1 : 0.17) * power * landing.gain * flutter, now, 0.04);
    splash.filter.frequency.setTargetAtTime(onGrass ? 1500 : 3000, now, 0.04);
    splash.pan.pan.setTargetAtTime(landing.pan, now, 0.05);
  }

  /** Een kraan die piept als je eraan draait. */
  squeak(heard: Heard): void {
    for (const [at, from, to, long] of [[0, 780, 1240, 0.13], [0.16, 860, 1420, 0.11]] as const) this.tone(from, to, long, 0.045, 'square', at, heard, 2300);
  }

  /** Een dier krijgt de straal vol op zich. */
  splat(heard: Heard): void {
    this.burst(0.22, 1300, 0.4, 0, heard);
    this.burst(0.34, 3300, 0.16, 0.03, heard);
    this.tone(330, 120, 0.16, 0.1, 'sine', 0, heard);
  }

  drip(heard: Heard): void {
    const pitch = 900 + Math.random() * 900;
    this.tone(pitch, pitch * 1.7, 0.045, 0.028, 'sine', 0, heard);
  }

  /** Een nat dier schudt zich droog. */
  shake(heard: Heard): void {
    for (let i = 0; i < 9; i++) this.burst(0.09, 1900 + (i % 2) * 900, 0.13 * Math.sin(((i + 0.5) / 9) * Math.PI), i * 0.115, heard);
  }

  private voice(type: BiquadFilterType, frequency: number, Q: number): Voice {
    const context = this.context!;
    const source = new AudioBufferSourceNode(context, { buffer: this.noise, loop: true });
    const [filter, gain, pan] = [new BiquadFilterNode(context, { type, frequency, Q }), new GainNode(context, { gain: 0 }), new StereoPannerNode(context)];
    source.connect(filter).connect(gain).connect(pan).connect(this.output!);
    source.start(context.currentTime, Math.random());
    return { gain, filter, pan, source };
  }

  private place({ gain, pan }: Heard, loudness: number, start: number, seconds: number): AudioNode {
    const context = this.context!;
    const node = new GainNode(context, { gain: 0.0001 });
    node.gain.setValueAtTime(0.0001, start);
    node.gain.exponentialRampToValueAtTime(Math.max(0.0002, loudness * gain), start + Math.min(0.015, seconds / 4));
    node.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    node.connect(new StereoPannerNode(context, { pan })).connect(this.output!);
    return node;
  }

  private burst(seconds: number, frequency: number, loudness: number, delay: number, heard: Heard): void {
    if (!this.context || heard.gain <= 0) return;
    const start = this.context.currentTime + delay;
    const source = new AudioBufferSourceNode(this.context, { buffer: this.noise });
    source.connect(new BiquadFilterNode(this.context, { type: 'bandpass', frequency, Q: 0.7 })).connect(this.place(heard, loudness, start, seconds));
    source.start(start, Math.random(), seconds + 0.02);
  }

  private tone(from: number, to: number, seconds: number, loudness: number, type: OscillatorType, delay: number, heard: Heard, dull = 8000): void {
    if (!this.context || heard.gain <= 0) return;
    const start = this.context.currentTime + delay;
    const oscillator = new OscillatorNode(this.context, { type, frequency: from });
    oscillator.frequency.setValueAtTime(from, start);
    oscillator.frequency.exponentialRampToValueAtTime(to, start + seconds);
    oscillator.connect(new BiquadFilterNode(this.context, { type: 'lowpass', frequency: dull })).connect(this.place(heard, loudness, start, seconds));
    oscillator.start(start);
    oscillator.stop(start + seconds + 0.02);
  }
}
