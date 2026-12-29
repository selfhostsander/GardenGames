import { TiltWheel } from './tilt';

/** Zoveel seconden wachten we op de eerste meting. */
const FIRST_WAIT = 1.5;
/** Zo lang mag de sensor daarna zwijgen. */
const SILENCE = 1.2;
/** Telt hooguit zoveel seconden per beeld. Hapert het spel, dan ligt dat niet aan de sensor. */
const MOST_PER_FRAME = 0.1;

/**
 * - `off`: er is geen race, of je stuurt liever met je duim
 * - `ask`: de telefoon wil eerst je toestemming, en die vraag mag alleen na een tik
 * - `waiting`: de sensor staat aan, maar zei nog niets
 * - `on`: kantelen werkt
 * - `refused`, `none`, `lost`: het mag niet, het kan niet, of het hield halverwege op
 */
export type TiltState = 'off' | 'ask' | 'waiting' | 'on' | 'refused' | 'none' | 'lost';

type Askable = { requestPermission?: () => Promise<string> };

/** Luistert naar hoe je je telefoon houdt, en alleen zolang dat nodig is. De metingen blijven hier. */
export class Motion {
  readonly wheel = new TiltWheel();
  private current: TiltState = 'off';
  private silence = 0;
  /** Of we al keken of het misschien al mag. */
  private checked = false;
  /** Toestemming geldt tot je de pagina sluit, dus daarna vragen we het niet nog eens. */
  private allowed = false;

  get state(): TiltState {
    return this.current;
  }

  start(): void {
    if (this.current !== 'off') return;
    this.checked = false;
    this.wheel.forget();
    if (typeof DeviceOrientationEvent === 'undefined') this.current = 'none';
    // Een oudere telefoon kent geen toestemming.
    else if (this.allowed || !asks()) this.listen();
    // Wie het al goed vond, krijgt de vraag niet nog eens. Dat blijkt bij het volgende beeld.
    else this.current = 'ask';
  }

  stop(): void {
    if (this.current === 'off') return;
    this.current = 'off';
    window.removeEventListener('deviceorientation', this.feel);
    window.removeEventListener('devicemotion', this.beat);
  }

  /** De speler wil kantelen. Moet rechtstreeks uit een tik komen, anders mag de vraag om toestemming niet in beeld. */
  ask(): void {
    if (this.current === 'none' || this.current === 'lost') {
      this.stop();
      this.start();
    } else if (this.current !== 'on' && this.current !== 'waiting' && !this.allowed && asks()) void this.request(true);
  }

  /** Bij elk beeld, met de seconden sinds het vorige. */
  frame(dt: number): void {
    // Zonder tik komt er nooit een vraag in beeld, en hoor je alleen of het al mocht. Vlak na een tik zou die er wel komen.
    if (this.current === 'ask' && !this.checked && !navigator.userActivation?.isActive) void this.request(false);
    if (this.current !== 'waiting' && this.current !== 'on') return;
    this.silence += Math.min(dt, MOST_PER_FRAME);
    if (this.current === 'waiting' && this.silence > FIRST_WAIT) this.current = 'none';
    else if (this.current === 'on' && this.silence > SILENCE) this.current = 'lost';
  }

  /** De race begint: zoals je je telefoon nu houdt, is rechtdoor. */
  center(): void {
    this.wheel.center();
  }

  private async request(tapped: boolean): Promise<void> {
    this.checked = true;
    let allowed = false;
    try {
      allowed = (await (DeviceOrientationEvent as Askable).requestPermission!()) === 'granted';
    } catch {
      // Zonder tik betekent dit alleen dat de vraag nog gesteld moet worden.
    }
    this.allowed ||= allowed;
    // Intussen kan de race voorbij zijn, of een andere vraag al beantwoord.
    if (this.current !== 'ask' && this.current !== 'refused') return;
    if (allowed) this.listen();
    else if (tapped) this.current = 'refused';
  }

  private listen(): void {
    this.current = 'waiting';
    this.silence = 0;
    window.addEventListener('deviceorientation', this.feel);
    window.addEventListener('devicemotion', this.beat);
  }

  private readonly feel = ({ beta, gamma, timeStamp }: DeviceOrientationEvent): void => {
    // Hield het halverwege op, dan blijft de stuurbalk staan tot de volgende race. Anders wisselt hij steeds onder je duim.
    if (this.current === 'lost') return;
    if (!this.wheel.feel(beta, gamma, turnedBy(), timeStamp / 1000)) return;
    this.current = 'on';
    this.silence = 0;
  };

  /** Android zwijgt over de stand als je telefoon doodstil ligt. Aan de beweging zie je dan dat de sensor het nog doet. */
  private readonly beat = ({ accelerationIncludingGravity: pull }: DeviceMotionEvent): void => {
    if (Number.isFinite(pull?.x)) this.silence = this.current === 'on' ? 0 : this.silence;
  };
}

const asks = () => typeof DeviceOrientationEvent !== 'undefined' && typeof (DeviceOrientationEvent as Askable).requestPermission === 'function';

/** Hoeveel graden het beeld gedraaid is. Een oudere iPhone kent alleen `window.orientation`. */
const turnedBy = (): number => (screen.orientation as ScreenOrientation | undefined)?.angle ?? (window as { orientation?: number }).orientation ?? 0;
