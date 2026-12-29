import { AnimalSounds } from './animalSounds';
import type { Heard } from './hearing';
import { HenSounds } from './henSounds';
import petrykUrl from './petryk.mp3?url';
import { WaterSounds } from './waterSounds';
import { WeatherSounds } from './weatherSounds';
import { CALL_LENGTH, CALL_START, callsWithin } from './petrykCall';

/** Boven deze sterkte in decibel drukt de begrenzer alles samen, zodat het bij drukte niet kraakt. Losse geluiden blijven eronder. */
const LIMIT = -6;
const LIMIT_RATIO = 20;
/** Een begrenzer in de browser maakt uit zichzelf alles harder. Dit haalt dat er weer af. */
const LIMIT_REPAIR = 10 ** ((0.6 * LIMIT * (1 - 1 / LIMIT_RATIO)) / 20);

/** Zo snel sterft de roep weg als iemand het kindje bereikt. */
const CALL_FADE = 0.3;
/** Zo hard klinkt de roep nog aan de andere kant van de tuin. Vlak bij het kindje is het 1. */
const CALL_FAR = 0.3;

/** Het deuntje dat het meisje neuriet: hoogte in halve tonen vanaf de grondtoon, en lengte in tellen. */
const HUM = [[0, 1], [4, 1], [7, 2], [9, 1], [7, 1], [4, 2], [2, 1], [5, 1], [9, 2], [7, 1], [2, 1], [0, 2]] as const;
const HUM_BEAT = 0.27;
const HUM_NOTE = 392;
/** Zo snel houdt ze op als ze omkijkt. */
const HUM_FADE = 0.12;

/** Alle geluiden worden in de browser gemaakt, behalve de roep van het kindje in Petryk. */
export class Sounds {
  private context: AudioContext | null = null;
  /** Hier komt alles samen, vóór de begrenzer en de volumeregelaar. */
  private output: AudioNode | null = null;
  private master: GainNode | null = null;
  private volume = 0.6;
  readonly animals = new AnimalSounds();
  readonly hens = new HenSounds();
  readonly water = new WaterSounds();
  readonly weather = new WeatherSounds();
  private readonly callFile: Promise<ArrayBuffer | null>;
  private callSound: AudioBuffer | null = null;
  private humming: GainNode | null = null;
  private motor: { gain: GainNode; filter: BiquadFilterNode; voices: OscillatorNode[] } | null = null;
  private calling: { gain: GainNode; sources: AudioBufferSourceNode[] } | null = null;

  constructor() {
    // Alvast ophalen. Lukt dat niet, dan blijft het kindje stil en gaat het spel gewoon door.
    this.callFile = fetch(petrykUrl).then((answer) => (answer.ok ? answer.arrayBuffer() : null)).catch(() => null);
    // Browsers laten pas geluid toe na een klik of toets.
    const unlock = () => {
      if (!this.context) {
        this.context = new AudioContext();
        this.output = new DynamicsCompressorNode(this.context, { threshold: LIMIT, ratio: LIMIT_RATIO, knee: 0, attack: 0.001, release: 0.15 });
        this.master = new GainNode(this.context, { gain: this.volume * LIMIT_REPAIR });
        this.output.connect(this.weather.start(this.context, this.output)).connect(this.master).connect(this.context.destination);
        this.animals.start(this.context, this.output);
        this.hens.start(this.context, this.output);
        this.water.start(this.context, this.output);
        void this.loadCall(this.context);
      }
      // Een iPhone zet het geluid ook stil na bijvoorbeeld een telefoontje, en noemt dat anders.
      if (this.context.state !== 'running') this.context.resume().catch(() => {});
    };
    window.addEventListener('pointerdown', unlock);
    // Aanraken telt pas als je vinger weer omhoog gaat.
    window.addEventListener('pointerup', unlock);
    window.addEventListener('touchend', unlock);
    window.addEventListener('keydown', unlock);
  }

  setVolume(volume: number): void {
    this.volume = volume;
    if (this.master) this.master.gain.value = volume * LIMIT_REPAIR;
  }

  /** Opwaaiende veren en stof. */
  transform(heard: Heard): void {
    const output = this.place(heard);
    this.noise(0.35, 500, 0.3, output);
    for (let i = 0; i < 6; i++) this.noise(0.08, 900 + Math.random() * 900, 0.12, output, 0.06 + i * 0.065);
    this.tone(260, 620, 0.3, 0.1, 'triangle', 0.1, output);
  }

  /**
   * Het kindje roept, en wacht daarna zoveel seconden. Zijn mond loopt gelijk met dezelfde `callsWithin`.
   */
  childCall(waiting: number, distance: number): void {
    this.stopChildCall();
    if (!this.context || !this.output || !this.callSound) return;
    // Er roept nooit meer dan één kindje.
    this.hens.mayCall = false;
    this.hens.hush();
    const gain = this.context.createGain();
    gain.connect(this.output);
    const sources: AudioBufferSourceNode[] = [];
    for (const at of callsWithin(waiting)) {
      const source = this.context.createBufferSource();
      source.buffer = this.callSound;
      source.connect(gain);
      source.start(this.context.currentTime + at, CALL_START, CALL_LENGTH);
      sources.push(source);
    }
    this.calling = { gain, sources };
    gain.gain.value = callLoudness(distance);
  }

  /** Hoe dichterbij het kindje, hoe harder. */
  setChildDistance(distance: number): void {
    if (this.calling && this.context) this.calling.gain.gain.setTargetAtTime(callLoudness(distance), this.context.currentTime, 0.1);
  }

  stopChildCall(): void {
    this.hens.mayCall = true;
    if (!this.calling || !this.context) return;
    const { gain, sources } = this.calling;
    const now = this.context.currentTime;
    gain.gain.setTargetAtTime(0, now, CALL_FADE / 4);
    for (const source of sources) source.stop(now + CALL_FADE);
    this.calling = null;
  }

  /** Bij groen licht neuriet het meisje een deuntje. Het gaat door tot `stopHum`, en verraadt niet hoelang het nog duurt. */
  hum(): void {
    this.stopHum();
    if (!this.context || !this.output) return;
    const voice = (this.humming = new GainNode(this.context, { gain: 1 }));
    voice.connect(this.output);
    let at = 0.05;
    for (const [step, beats] of HUM) {
      const [pitch, long] = [HUM_NOTE * 2 ** (step / 12), beats * HUM_BEAT];
      this.tone(pitch * 0.985, pitch, long * 0.95, 0.1, 'sine', at, voice);
      this.tone(pitch * 2, pitch * 2, long * 0.8, 0.018, 'triangle', at, voice);
      at += long;
    }
  }

  stopHum(): void {
    if (!this.humming || !this.context) return;
    this.humming.gain.setTargetAtTime(0, this.context.currentTime, HUM_FADE / 4);
    this.humming = null;
  }

  /** Rood licht: twee lage, harde tonen. */
  redLight(): void {
    this.tone(196, 185, 0.16, 0.2, 'square');
    this.tone(147, 139, 0.42, 0.22, 'square', 0.15);
  }

  /** Het slablaadje wisselt van eigenaar. */
  leaf(): void {
    for (let i = 0; i < 3; i++) this.noise(0.05, 3200 + i * 700, 0.22, this.output, i * 0.045);
    this.tone(480, 760, 0.12, 0.1, 'triangle', 0.05);
  }

  /** Extra punten bij het kindje. */
  reward(): void {
    [659, 784, 988, 1319].forEach((note, i) => this.tone(note, note, 0.16, 0.11, 'triangle', i * 0.08));
  }

  /** Een controlepunt van de parkourbaan. */
  checkpoint(): void {
    [587, 880].forEach((note, i) => this.tone(note, note, 0.14, 0.12, 'triangle', i * 0.09));
  }

  /** Van de parkourbaan gevallen: korter en zachter dan `fall`, want je gaat zo weer verder. */
  slip(): void {
    this.tone(420, 170, 0.24, 0.14, 'triangle');
  }

  /** Een aanval die raak is. */
  hit(): void {
    this.noise(0.07, 1100, 0.4);
    this.tone(210, 90, 0.12, 0.2, 'square');
  }

  /** Een dier dat boos wordt. */
  angry(): void {
    for (let i = 0; i < 3; i++) this.tone(420 + i * 60, 260, 0.09, 0.16, 'sawtooth', i * 0.1);
  }

  /** Een speler ligt eruit, of valt in de lobbytuin om. In een ronde zou de richting te veel verraden. */
  fall(heard?: Heard): void {
    const output = heard ? this.place(heard) : this.output;
    this.tone(480, 120, 0.55, 0.18, 'triangle', 0, output);
    this.noise(0.12, 260, 0.4, output, 0.48);
  }

  /** De confetti bij het podium: een zachte plof met wat geritsel. */
  confetti(): void {
    for (const pan of [-0.6, 0.6]) {
      const output = this.place({ gain: 1, pan });
      this.tone(320, 110, 0.12, 0.13, 'triangle', 0, output);
      this.noise(0.1, 900, 0.22, output);
      for (let i = 0; i < 6; i++) this.noise(0.07, 2600 + Math.random() * 1800, 0.05, output, 0.12 + i * 0.09);
    }
  }

  /** Een vuurpijl spat open: een doffe knal in de verte, en daarna zacht geknetter. */
  firework(pan: number, size: number): void {
    const output = this.place({ gain: 0.75, pan });
    this.tone(130 / size, 48, 0.34, 0.2, 'sine', 0, output);
    this.noise(0.26, 210, 0.42, output);
    for (let i = 0; i < 9; i++) this.noise(0.03, 2400 + Math.random() * 2600, 0.035 + Math.random() * 0.03, output, 0.35 + i * 0.1 + Math.random() * 0.08);
  }

  /** De schuurdeur gaat open. */
  door(): void {
    this.tone(150, 230, 0.5, 0.09, 'sawtooth');
    this.noise(0.25, 380, 0.2);
  }

  /** Een schot: de doffe plof van een leren bal. */
  ballKick(heard: Heard): void {
    const output = this.place(heard);
    this.tone(190, 62, 0.13, 0.34, 'sine', 0, output);
    this.noise(0.045, 1300, 0.2, output);
  }

  /** Twee wasknijpers die openspringen. */
  pegSnap(heard: Heard): void {
    const output = this.place(heard);
    for (const [delay, pitch] of [[0, 1900], [0.055, 2350]] as const) {
      this.tone(pitch, pitch * 0.7, 0.028, 0.13, 'triangle', delay, output);
      this.noise(0.022, 3200, 0.22, output, delay);
    }
  }

  /** Een lap stof die uitslaat, van 0 (zacht) tot 1. */
  clothFlap(heard: Heard, strength: number): void {
    const output = this.place(heard);
    for (const [delay, frequency, share] of [[0.03, 520, 1], [0.13, 380, 0.65], [0.24, 300, 0.35]] as const) this.noise(0.1, frequency, 0.42 * strength * share, output, delay);
  }

  /** De bal raakt iets, van 0 (zacht) tot 1. Een bloempot galmt een beetje na. */
  ballTap(heard: Heard, strength: number, isClay: boolean): void {
    const output = this.place(heard);
    this.tone(160, 75, 0.08, 0.05 + 0.16 * strength, 'sine', 0, output);
    this.noise(0.035, 700, 0.03 + 0.1 * strength, output);
    if (!isClay) return;
    this.tone(596, 590, 0.24, 0.02 + 0.07 * strength, 'sine', 0, output);
    this.tone(1487, 1480, 0.1, 0.01 + 0.03 * strength, 'sine', 0, output);
  }

  /** Een doelpunt: de pot klinkt als een klok, met een kort deuntje erachteraan. */
  ballGoal(heard: Heard): void {
    // Aan de andere kant van de tuin hoor je het ook nog.
    const output = this.place({ ...heard, gain: Math.max(0.35, heard.gain) });
    this.tone(440, 436, 0.5, 0.13, 'sine', 0, output);
    this.tone(1108, 1100, 0.22, 0.05, 'sine', 0, output);
    [523, 659, 784, 1047].forEach((note, i) => this.tone(note, note, i === 3 ? 0.3 : 0.1, 0.09, 'triangle', 0.12 + i * 0.085, output));
  }

  land(heard: Heard): void {
    this.noise(0.05, 420, 0.2, this.place(heard));
  }

  /** Het doek van de hangmat vangt een dier op en veert terug: een doffe plof, krakend touw en een veer. `height` is van hoe hoog het kwam, in meters. */
  trampoline(heard: Heard, height: number): void {
    const output = this.place(heard);
    const force = Math.min(1, 0.25 + height / 2.4);
    this.noise(0.13, 170, 0.5 * force, output);
    this.noise(0.09, 620, 0.12 * force, output, 0.01);
    for (let i = 0; i < 3; i++) this.tone(150 - i * 18, 118 - i * 12, 0.045, 0.035 * force, 'sawtooth', 0.03 + i * 0.05 + Math.random() * 0.015, output);
    this.tone(92, 150 + 130 * force, 0.26, 0.17 * force, 'triangle', 0.1, output);
    this.tone(188, 310 + 260 * force, 0.2, 0.05 * force, 'sine', 0.13, output);
  }

  /** Een kip schudt zich uit in het zand, of een konijn graaft erin: zacht geritsel. */
  sand(heard: Heard): void {
    const output = this.place(heard);
    for (let i = 0; i < 9; i++) this.noise(0.1, 2300 + Math.random() * 1800, 0.05 + Math.random() * 0.04, output, i * 0.14 + Math.random() * 0.05);
  }

  /**
   * De motor van je RC-auto: een zacht gezoem dat met je snelheid meegaat, van 0 tot 1. Null zet hem uit. Bij elk beeld
   * aanroepen.
   */
  engine(share: number | null, boosted = false): void {
    if (share === null) {
      if (!this.motor || !this.context) return;
      const { gain, voices } = this.motor;
      gain.gain.setTargetAtTime(0, this.context.currentTime, 0.06);
      for (const voice of voices) voice.stop(this.context.currentTime + 0.4);
      this.motor = null;
      return;
    }
    if (!this.context || !this.output) return;
    if (!this.motor) {
      const gain = new GainNode(this.context, { gain: 0 });
      const filter = new BiquadFilterNode(this.context, { type: 'lowpass', frequency: 500, Q: 1 });
      const voices = (['sawtooth', 'triangle'] as const).map((type) => new OscillatorNode(this.context!, { type, frequency: 90 }));
      for (const voice of voices) {
        voice.connect(filter);
        voice.start();
      }
      filter.connect(gain).connect(this.output);
      this.motor = { gain, filter, voices };
    }
    const { gain, filter, voices } = this.motor;
    const now = this.context.currentTime;
    const pitch = 85 + share * 150 + (boosted ? 55 : 0);
    voices.forEach((voice, i) => voice.frequency.setTargetAtTime(pitch * (i ? 2.01 : 1), now, 0.06));
    filter.frequency.setTargetAtTime(380 + share * 900, now, 0.08);
    gain.gain.setTargetAtTime(0.022 + share * 0.03, now, 0.08);
  }

  /** Een nestkastje gaat open. */
  nestBox(): void {
    this.noise(0.05, 900, 0.25);
    [587, 740, 932].forEach((note, i) => this.tone(note, note * 1.02, 0.1, 0.1, 'triangle', 0.04 + i * 0.06));
  }

  /** Een versneller: een zoef omhoog. */
  boost(): void {
    this.tone(180, 720, 0.38, 0.12, 'sawtooth');
    this.noise(0.4, 1500, 0.16);
  }

  /** Iets wordt over je heen of achter je neergezet. */
  drop(): void {
    this.tone(330, 190, 0.13, 0.15, 'triangle');
    this.noise(0.06, 500, 0.3, this.output, 0.08);
  }

  /** Je auto wordt geraakt. */
  crash(): void {
    this.noise(0.12, 700, 0.42);
    this.tone(300, 80, 0.32, 0.17, 'square');
    this.tone(700, 420, 0.1, 0.07, 'triangle', 0.1);
  }

  /** Er komt van achteren een mol aan. */
  mole(): void {
    for (let i = 0; i < 3; i++) this.tone(740, 700, 0.07, 0.12, 'square', i * 0.13);
  }

  ready(on: boolean): void {
    this.tone(on ? 520 : 440, on ? 780 : 300, 0.14, 0.14, 'triangle');
  }

  tick(): void {
    this.tone(620, 600, 0.09, 0.14, 'square');
  }

  start(): void {
    [523, 659, 784].forEach((note, i) => this.tone(note, note, 0.22, 0.12, 'triangle', i * 0.1));
  }

  private async loadCall(context: AudioContext): Promise<void> {
    const file = await this.callFile;
    if (!file) return;
    try {
      this.callSound = await context.decodeAudioData(file);
      this.hens.record(this.callSound, CALL_START, CALL_LENGTH);
    } catch {
      // Kapot of onbekend bestand: het kindje blijft stil.
    }
  }

  /** Een plek in de tuin waar een geluid vandaan komt. */
  private place({ gain, pan }: Heard): AudioNode | null {
    if (!this.context || !this.output) return null;
    const place = new GainNode(this.context, { gain });
    place.connect(new StereoPannerNode(this.context, { pan })).connect(this.output);
    return place;
  }

  private tone(from: number, to: number, seconds: number, loudness: number, shape: OscillatorType, delay = 0, output: AudioNode | null = this.output): void {
    if (!this.context || !output) return;
    const start = this.context.currentTime + delay;
    const oscillator = this.context.createOscillator();
    oscillator.type = shape;
    oscillator.frequency.setValueAtTime(from, start);
    oscillator.frequency.exponentialRampToValueAtTime(to, start + seconds);
    oscillator.connect(this.envelope(start, seconds, loudness, output));
    oscillator.start(start);
    oscillator.stop(start + seconds + 0.02);
  }

  private noise(seconds: number, frequency: number, loudness: number, output: AudioNode | null = this.output, delay = 0): void {
    if (!this.context || !output) return;
    const length = Math.ceil(this.context.sampleRate * seconds);
    const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) samples[i] = Math.random() * 2 - 1;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    const filter = this.context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    const start = this.context.currentTime + delay;
    source.connect(filter).connect(this.envelope(start, seconds, loudness, output));
    source.start(start);
  }

  private envelope(start: number, seconds: number, loudness: number, output: AudioNode): GainNode {
    const gain = this.context!.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(loudness, start + Math.min(0.02, seconds / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    gain.connect(output);
    return gain;
  }
}

const callLoudness = (distance: number) => CALL_FAR + (1 - CALL_FAR) * Math.exp(-distance / 5);
