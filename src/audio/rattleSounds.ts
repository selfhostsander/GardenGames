import { nextTake, type Heard } from './hearing';
import { PEAK } from './henSynth';
import type { RattleSound } from './rattleTakes';

/** Hoogste uitslag vlak bij je oor. De roep van je eigen dier komt tot 0,14. */
export const RATTLE_LOUD = { spijl: 0.035, paal: 0.07, natok: 0.17, gil: 0.15 } as const;
/** Zoveel gillen en zoveel tikken klinken er hooguit tegelijk. Meer hoor je niet, het wordt alleen harder. */
export const MOST = { gil: 7, tik: 5 } as const;
/** Elke gil die er al klinkt, maakt de volgende zoveel zachter. Zo is een hele rij druk, en niet acht keer zo hard. */
const CROWD = 0.05;
const SILENT = 0.0012;
/** De tok na de stilte is de clou. Die hoor je overal in de tuin nog minstens zo goed als van halverwege. */
const PUNCHLINE = 0.55;
/** Zo snel zwijgt iedereen: meteen, maar zonder tik. */
const CUT = 0.018;

interface Voice { source: AudioBufferSourceNode; gain: GainNode; loudness: number; ticks: boolean }

export const isRattle = (name: string): name is RattleSound => name === 'spijl' || name === 'paal' || name === 'natok' || name.startsWith('gil-');

/**
 * Het geratel langs de tralies en het gekrijs dat erop volgt. Dit heeft een eigen plafond, los van de gewone kippengeluiden: die
 * worden er dus niet door weggedrukt.
 */
export class RattleSounds {
  private context: AudioContext | null = null;
  private output: AudioNode | null = null;
  private voices: Voice[] = [];
  private readonly last = new Map<RattleSound, number>();

  start(context: AudioContext, output: AudioNode): void {
    [this.context, this.output] = [context, output];
  }

  /** `later` is over hoeveel seconden het moet klinken. Zo tikken de spijlen gelijkmatig, hoe grof de beelden ook zijn. */
  play(name: RattleSound, buffers: readonly AudioBuffer[] | undefined, { gain: near, pan }: Heard, strength: number, later = 0): void {
    const { context } = this;
    if (!context || !buffers?.length) return;
    const ticks = name === 'spijl' || name === 'paal';
    const same = this.voices.filter((voice) => voice.ticks === ticks);
    const loud = RATTLE_LOUD[name.startsWith('gil-') ? 'gil' : (name as 'spijl' | 'paal' | 'natok')];
    const loudness = (loud * (name === 'natok' ? Math.max(PUNCHLINE, near) : near) * Math.min(1, strength) * (0.88 + 0.24 * Math.random())) / (1 + CROWD * (ticks ? 0 : same.length));
    if (!(strength > 0 && loudness > SILENT)) return;
    if (same.length >= MOST[ticks ? 'tik' : 'gil']) {
      // Van de tikken gaat de oudste weg, van de gillen de zachtste. Is dat deze, dan blijft hij stil.
      const least = ticks ? same[0]! : same.reduce((soft, voice) => (voice.loudness < soft.loudness ? voice : soft));
      if (!ticks && least.loudness >= loudness) return;
      this.stop(least);
    }
    const take = nextTake(buffers.length, this.last.get(name), Math.random);
    this.last.set(name, take);
    const source = new AudioBufferSourceNode(context, { buffer: buffers[take]!, playbackRate: 0.97 + 0.06 * Math.random() });
    const gain = new GainNode(context, { gain: loudness / PEAK });
    const panner = new StereoPannerNode(context, { pan });
    source.connect(gain).connect(panner).connect(this.output!);
    source.start(context.currentTime + Math.max(0, later));
    const voice: Voice = { source, gain, loudness, ticks };
    this.voices.push(voice);
    source.onended = () => {
      this.voices = this.voices.filter((other) => other !== voice);
      for (const node of [source, gain, panner]) node.disconnect();
    };
  }

  /** De kippen vallen stil. De spijlen niet: die zijn van de speler. */
  hush(): void {
    for (const voice of this.voices) if (!voice.ticks) this.stop(voice);
  }

  clear(): void {
    for (const voice of this.voices) this.stop(voice);
  }

  private stop(voice: Voice): void {
    const now = this.context!.currentTime;
    voice.gain.gain.setTargetAtTime(0, now, CUT);
    voice.source.stop(now + 0.1);
    this.voices = this.voices.filter((other) => other !== voice);
  }
}
