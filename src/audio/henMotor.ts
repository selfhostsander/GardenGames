import type { Heard } from './hearing';

/** Op deze snelheid, in meters per seconde, klinkt de motor op zijn hoogst. */
const TOP_SPEED = 2.4;
/** Zolang na de laatste aanroep blijft hij nog lopen. Daarna sterft hij vanzelf weg, ook als niemand hem uitzet. */
const HOLD = 0.25;
/** Vaker bijstellen hoor je niet. */
const STEP = 0.04;
/** Zo snel zwelt hij aan en af, en zo lang na het laatste geluid ruimt hij zichzelf op. */
const FADE = 0.07;
const TAIL = 0.6;
const LOUDNESS = 0.022;
/** Een motor die blijft zoemen, wordt in zoveel seconden een stuk zachter. Na even stilte is hij weer nieuw. */
const WEARY = 10;
const RECOVER = 25;
const WEARY_LEAST = 0.35;

interface Running {
  level: GainNode;
  panner: StereoPannerNode;
  filter: BiquadFilterNode;
  /** Elke toon met hoeveel keer de basis hij is. */
  voices: { node: OscillatorNode; ratio: number }[];
  /** Dan houdt hij op. */
  ends: number;
}

/**
 * Het speelgoedmotortje van de kip in haar auto. Net zo gemaakt als de RC-auto in sounds.ts, maar kleiner: hoger, zachter, en
 * met tandwieltjes die ratelen.
 */
export class HenMotor {
  private running: Running | null = null;
  private last = -Infinity;
  private worn = 0;

  constructor(private readonly context: AudioContext, private readonly output: AudioNode) {}

  /** Bij elk beeld, met de snelheid in meters per seconde. Null zet hem uit. */
  run(speed: number | null, { gain, pan }: Heard): void {
    if (speed === null || !(gain > 0)) return this.stop();
    const now = this.context.currentTime;
    if (this.running && now >= this.running.ends) this.running = null;
    const since = now - this.last;
    if (this.running && since < STEP) return;
    this.worn = since < HOLD ? this.worn + since : this.worn * Math.exp(-since / RECOVER);
    this.last = now;

    const { level, panner, filter, voices } = (this.running ??= this.build(pan));
    const share = Math.min(1, Math.abs(speed) / TOP_SPEED) || 0;
    const loudness = LOUDNESS * gain * (0.35 + 0.65 * share) * (WEARY_LEAST + (1 - WEARY_LEAST) * Math.exp(-this.worn / WEARY));
    for (const { node, ratio } of voices) {
      node.frequency.setTargetAtTime((115 + share * 150) * ratio, now, 0.06);
      node.stop(now + HOLD + TAIL);
    }
    this.running.ends = now + HOLD + TAIL;
    filter.frequency.setTargetAtTime(480 + share * 900, now, FADE);
    panner.pan.setTargetAtTime(pan, now, FADE);
    // De stilte staat steeds alvast klaar. Komt er een nieuw beeld, dan schuift ze op.
    level.gain.cancelScheduledValues(now);
    level.gain.setTargetAtTime(loudness, now, FADE);
    level.gain.setTargetAtTime(0, now + HOLD, FADE);
  }

  stop(): void {
    if (!this.running) return;
    const { level, voices } = this.running;
    const now = this.context.currentTime;
    level.gain.cancelScheduledValues(now);
    level.gain.setTargetAtTime(0, now, FADE);
    for (const { node } of voices) node.stop(now + TAIL);
    this.running = null;
  }

  private build(pan: number): Running {
    const { context } = this;
    const level = new GainNode(context, { gain: 0 });
    const panner = new StereoPannerNode(context, { pan });
    const filter = new BiquadFilterNode(context, { type: 'lowpass', frequency: 480, Q: 1 });
    // De tandwieltjes: een trage golf die de sterkte op en neer duwt.
    const teeth = new GainNode(context, { gain: 1 });
    const depth = new GainNode(context, { gain: 0.35 });
    const whine = new GainNode(context, { gain: 0.35 });
    const voice = (type: OscillatorType, ratio: number, to: AudioNode) => {
      const node = new OscillatorNode(context, { type, frequency: 115 * ratio });
      node.connect(to);
      node.start();
      return { node, ratio };
    };
    const voices = [voice('sawtooth', 1, filter), voice('triangle', 2.01, filter), voice('triangle', 5.03, whine), voice('triangle', 0.12, depth)];
    whine.connect(filter);
    depth.connect(teeth.gain);
    filter.connect(teeth).connect(level).connect(panner).connect(this.output);
    voices[0]!.node.onended = () => {
      for (const node of [...voices.map((one) => one.node), whine, depth, filter, teeth, level, panner]) node.disconnect();
    };
    return { level, panner, filter, voices, ends: 0 };
  }
}
