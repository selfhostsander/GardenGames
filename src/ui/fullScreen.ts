import { isHandheld } from '../input/controls';

const KEY = 'garden-games-screen';

/** Wat er van een vorig bezoek onthouden wordt. */
interface Memory {
  /** De speler zette het in het menu zelf uit. */
  off?: boolean;
  /** De uitleg over het beginscherm is al een keer getoond. */
  explained?: boolean;
}

/**
 * Laat het spel op een telefoon of tablet het hele scherm vullen, zonder de balken van de browser.
 * Op een iPhone of iPad kan dat alleen als je het spel vanaf je beginscherm opent: een iPhone kent het niet,
 * en een iPad stopt ermee zodra je omlaag veegt, dus ook bij achteruitlopen. Op een computer gebeurt er niets.
 */
export class FullScreen {
  private readonly memory = load();
  /** Zelf weggegaan, of het mocht niet. Dan dringen we het niet nog eens op. */
  private gaveUp = false;
  private entering = false;
  /** Tijdens een race kantel je je telefoon om te sturen. Dan mag het beeld niet meedraaien. */
  private still = false;

  constructor() {
    document.addEventListener('fullscreenchange', () => {
      // Wie even naar een andere app gaat, kiest daar niet voor.
      if (!this.isOn && !document.hidden) this.gaveUp = true;
    });
  }

  get isOn(): boolean {
    return Boolean(document.fullscreenElement);
  }

  /** Vanaf het beginscherm is het scherm al vol. */
  get isPossible(): boolean {
    return document.fullscreenEnabled === true && openedFromHome() === undefined && !matchMedia('(display-mode: standalone)').matches
      && (this.isOn || !matchMedia('(display-mode: fullscreen)').matches);
  }

  get needsHomeScreen(): boolean {
    return openedFromHome() === false && isHandheld();
  }

  /** De uitleg komt maar één keer vanzelf. Daarna staat hij in het menu. */
  get shouldExplain(): boolean {
    return this.needsHomeScreen && !this.memory.explained;
  }

  explained(): void {
    this.remember({ explained: true });
  }

  /** Voor een tik waarmee je begint te spelen, want zonder tik mag het niet van de browser. */
  fill(): void {
    if (this.isOn || this.entering || this.gaveUp || this.memory.off || !this.isPossible || !isHandheld()) return;
    if (navigator.userActivation?.isActive === false) return;
    void this.enter();
  }

  /** De knop in het menu. Die keuze geldt ook de volgende keer. */
  async toggle(): Promise<void> {
    this.remember({ off: this.isOn });
    if (!this.isOn) return this.enter();
    try {
      await document.exitFullscreen();
    } catch {
      // Dan was het al uit.
    }
  }

  private async enter(): Promise<void> {
    this.entering = true;
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      this.gaveUp = false;
    } catch {
      this.gaveUp = true;
      return;
    } finally {
      this.entering = false;
    }
    this.turn();
  }

  /** Zet het beeld vast zoals het nu staat, of laat het weer meedraaien. Een iPhone kan dit niet. */
  holdStill(still: boolean): void {
    if (still === this.still) return;
    this.still = still;
    this.turn();
  }

  private turn(): void {
    // TypeScript kent dit niet overal.
    const orientation = screen.orientation as (ScreenOrientation & { lock?: (to: string) => Promise<void> }) | undefined;
    try {
      // Verder niet vastzetten op liggend: dan klapt het beeld om bij wie staand speelt. Met `any` draait het beeld met de
      // telefoon mee, ook als draaien in Android uit staat. Buiten volledig scherm beslist de telefoon.
      if (this.still || this.isOn) orientation?.lock?.(this.still ? orientation.type : 'any').catch(() => {});
      else orientation?.unlock?.();
    } catch {
      // Kan niet op elk apparaat. Dan bepaalt de telefoon zelf of het beeld draait.
    }
  }

  private remember(change: Memory): void {
    Object.assign(this.memory, change);
    try {
      localStorage.setItem(KEY, JSON.stringify(this.memory));
    } catch {
      // Privévenster zonder opslag: dan geldt het alleen nu.
    }
  }
}

/** Alleen een iPhone en iPad vertellen dit. Op andere apparaten is het `undefined`. */
const openedFromHome = () => (navigator as { standalone?: boolean }).standalone;

function load(): Memory {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (typeof saved !== 'object' || saved === null) return {};
    const { off, explained } = saved as Memory;
    return { off: off === true, explained: explained === true };
  } catch {
    // Kapotte of geblokkeerde opslag: begin opnieuw.
    return {};
  }
}
