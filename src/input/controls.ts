import { DRIVE_SHARE } from '../sim/raceCar';
import { Look } from './look';
import { Motion, type TiltState } from './motion';
import { Pedals, type Pedal } from './pedals';
import { withHelp } from './roadHelp';
import { FEELS, type SteerFeel } from './tilt';
import { TouchPad } from './touchPad';

const FORWARD = ['KeyW', 'ArrowUp'];
const BACK = ['KeyS', 'ArrowDown'];
const LEFT = ['KeyA', 'ArrowLeft'];
const RIGHT = ['KeyD', 'ArrowRight'];
const SPRINT = ['ShiftLeft', 'ShiftRight'];
const MOVEMENT = new Set([...FORWARD, ...BACK, ...LEFT, ...RIGHT, ...SPRINT]);
const PLAY_KEYS = new Set([...MOVEMENT, 'KeyE', 'KeyQ', 'KeyF', 'Space', 'Escape']);

const LEFT_BUTTON = 0;
/** Eén druk op Esc komt soms twee keer aan: als toets en als losgelaten muis. Zoveel milliseconden hoort dat bij elkaar. */
const ESCAPE_ECHO = 300;
const BASE_SENSITIVITY = 0.0024;
/** Vegen draait sneller dan de muis, want je duim komt minder ver. Een half scherm is ongeveer een halve draai. */
const TOUCH_SENSITIVITY = 0.0065;

/** De knoppen op een touchscherm. */
export type TouchButton = 'peck' | 'jump' | 'emote';

/** Waarmee je op een touchscherm stuurt in de race: door te kantelen, of met je duim op de stuurbalk. */
export type SteerWith = 'tilt' | 'thumb';

/** Wat je aan het stuur en de pedalen doet, om te tekenen. */
export interface Dashboard {
  tilt: TiltState;
  /** -1 is helemaal links en 1 helemaal rechts. */
  steer: number;
  /** Waar je duim op de stuurbalk is, van -1 tot 1. */
  thumb: number;
  gas: boolean;
  brake: boolean;
}

/** Een rond menu dat over het spel heen ligt terwijl je dier door kan lopen. */
export interface WheelMenu {
  readonly isOpen: boolean;
  move(dx: number, dy: number): void;
  confirm(): void;
  /** Kiest een taartpunt met zijn nummer, vanaf 1. */
  pick(slice: number): void;
  close(): void;
}

/**
 * Toetsenbord, muis en touchscherm. De muis draait de camera, en je dier kijkt mee. Op een
 * touchscherm loop je met je linkerduim en stuur je met je rechter. In een race zitten daar pedalen, en stuur je door te kantelen. Staat stil zolang er een menu open is.
 */
export class Controls {
  readonly look = new Look();
  readonly pad = new TouchPad();
  readonly motion = new Motion();
  private readonly pedals = new Pedals();
  sensitivity = 1;
  onPeck: () => void = () => {};
  onJump: () => void = () => {};
  /** De speler wil het menu met emotes openen. Is het open, dan gaan muis, klikken en cijfers daarheen. */
  onEmote: () => void = () => {};
  wheel: WheelMenu | null = null;
  onSwitchShoulder: () => void = () => {};
  onMenu: () => void = () => {};
  /** De speler drukte op Esc terwijl de muis vastzat. */
  onUnlock: () => void = () => {};
  /** De speler ging over op aanraken, of juist terug naar muis en toetsenbord. */
  onTouchChange: () => void = () => {};

  private readonly held = new Set<string>();
  private active = true;
  /** Je zit in een auto: dan zijn er pedalen in plaats van een joystick. */
  private inCar = false;
  /** Hoeveel de auto op een telefoon zelf de weg volgt, van 0 tot 1. */
  private help = FEELS.normal.help;
  private dragging = false;
  private releasing = false;
  /** Wanneer Esc het ronde menu sloot. Het gewone menu blijft dan dicht. */
  private wheelEscaped = -Infinity;
  /** Een telefoon of tablet begint met aanraken. Verder beslist wat je het laatst gebruikte. */
  private touching = matchMedia('(pointer: coarse)').matches;

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (event) => this.keyDown(event));
    window.addEventListener('keyup', (event) => this.held.delete(event.code));
    window.addEventListener('blur', () => this.release());
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener('mousedown', (event) => {
      // Alleen de linkermuisknop doet iets. Op een Mac is Ctrl met een klik hetzelfde als de rechter.
      if (!this.active || this.touching || event.button !== LEFT_BUTTON || event.ctrlKey) return;
      if (this.wheel?.isOpen) {
        // Met een losse muis klik je op een taartpunt zelf. Ernaast klikken sluit het menu.
        if (this.locked) this.wheel.confirm();
        else this.wheel.close();
        return;
      }
      this.dragging = true;
      // De eerste klik pakt alleen de muis vast.
      if (!this.locked) this.lock();
      else this.onPeck();
    });
    window.addEventListener('mouseup', (event) => {
      if (event.button === LEFT_BUTTON) this.dragging = false;
    });
    window.addEventListener('mousemove', (event) => {
      if (this.wheel?.isOpen) {
        if (this.locked) this.wheel.move(event.movementX, event.movementY);
        return;
      }
      if (!this.active || !(this.locked || this.dragging)) return;
      const scale = BASE_SENSITIVITY * this.sensitivity;
      this.look.turn(-event.movementX * scale, event.movementY * scale);
    });
    document.addEventListener('pointerlockchange', () => {
      if (this.locked) return;
      this.dragging = false;
      // Esc laat van de browser altijd de muis los. Met het ronde menu open sluit dat alleen dat menu.
      if (this.wheel?.isOpen) this.escapeWheel(this.wheel);
      else if (!this.releasing && !this.escapedWheel) this.onUnlock();
      this.releasing = false;
    });
    this.listenToTouch();
  }

  /** Of de speler nu met een touchscherm speelt. */
  get usesTouch(): boolean {
    return this.touching;
  }

  /** Een knop werkt zodra je hem aanraakt. Schuif je door, dan stuur je met dezelfde duim. */
  addButton(element: HTMLElement, button: TouchButton): void {
    element.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      if (!this.active) return;
      this.setTouching(event.pointerType !== 'mouse');
      this.pad.press(event.pointerId, event.clientX, event.clientY, 'steer', event.timeStamp / 1000);
      if (button === 'peck') this.tap();
      else if (button === 'jump') this.onJump();
      else if (this.wheel?.isOpen) this.wheel.close();
      else this.onEmote();
    });
    keepTouch(element);
  }

  /** Een pedaal onder je duim. Schuif je eraf, dan houd je hem toch ingedrukt. */
  addPedal(element: HTMLElement, pedal: Pedal): void {
    this.onTouch(element, ({ pointerId }) => this.pedals.press(pointerId, pedal));
  }

  /** De stuurbalk, voor als kantelen niet kan. Waar je hem aanraakt, stuur je meteen heen. */
  addSlide(element: HTMLElement): void {
    const share = ({ clientX }: PointerEvent) => {
      const { left, width } = element.getBoundingClientRect();
      return width > 0 ? ((clientX - left) / width) * 2 - 1 : 0;
    };
    this.onTouch(element, (event) => this.pedals.hold(event.pointerId, share(event)));
    window.addEventListener('pointermove', (event) => this.pedals.move(event.pointerId, share(event)));
  }

  /** Zet je stuur recht zoals je je telefoon nu houdt. */
  addCenter(element: HTMLElement): void {
    this.onTouch(element, () => this.motion.center());
  }

  private onTouch(element: HTMLElement, press: (event: PointerEvent) => void): void {
    element.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      if (!this.active) return;
      this.setTouching(event.pointerType !== 'mouse');
      press(event);
    });
    keepTouch(element);
  }

  /** Of je nu in een auto zit, en waarmee je die stuurt. De sensor staat alleen aan zolang dat zo is. */
  setCar(inCar: boolean, steerWith: SteerWith, feel: SteerFeel = 'normal'): void {
    this.motion.wheel.fullLock = FEELS[feel].fullLock;
    this.help = FEELS[feel].help;
    if (inCar !== this.inCar) this.release();
    this.inCar = inCar;
    // Een laptop met een touchscherm kun je niet kantelen, ook al heeft hij soms wel een sensor.
    if (inCar && this.touching && steerWith === 'tilt' && isHandheld()) this.motion.start();
    else this.motion.stop();
  }

  get dashboard(): Dashboard {
    const { motion, pedals } = this;
    return { tilt: motion.state, steer: this.steer, thumb: pedals.thumb, gas: pedals.isPressed('gas'), brake: pedals.isPressed('brake') };
  }

  private get steer(): number {
    return this.motion.state === 'on' ? this.motion.wheel.steer : this.pedals.steer;
  }

  private listenToTouch(): void {
    const { canvas, pad } = this;
    keepTouch(canvas);
    canvas.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse') return;
      event.preventDefault();
      this.setTouching(true);
      if (!this.active) return;
      const [x, y, now] = [event.clientX, event.clientY, event.timeStamp / 1000];
      // Naast een pedaal tikken gebruikt niet per ongeluk je item.
      if (this.inCar) pad.press(event.pointerId, x, y, 'steer', now);
      else pad.touch(event.pointerId, x, y, canvas.clientWidth, now);
    });
    window.addEventListener('pointerdown', (event) => this.setTouching(event.pointerType !== 'mouse'));
    window.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'mouse') {
        // Een browser meldt soms een muis die niet bewogen heeft.
        if (event.movementX || event.movementY) this.setTouching(false);
        return;
      }
      const swipe = pad.move(event.pointerId, event.clientX, event.clientY);
      const scale = TOUCH_SENSITIVITY * this.sensitivity;
      if (swipe && !this.wheel?.isOpen) this.look.turn(-swipe.dx * scale, swipe.dy * scale);
    });
    window.addEventListener('pointerup', (event) => {
      this.pedals.lift(event.pointerId);
      if (pad.lift(event.pointerId, event.timeStamp / 1000)) this.tap();
    });
    window.addEventListener('pointercancel', (event) => {
      this.pedals.lift(event.pointerId);
      pad.drop(event.pointerId);
    });
    // Een andere app of een vergrendeld scherm meldt niet altijd dat je vingers weg zijn.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.release();
    });
  }

  /** Pikken op een touchscherm. Ligt het ronde menu open, dan sluit een tik ernaast alleen dat menu. */
  private tap(): void {
    if (this.wheel?.isOpen) this.wheel.close();
    else this.onPeck();
  }

  private setTouching(touching: boolean): void {
    if (touching === this.touching) return;
    this.touching = touching;
    this.release();
    if (touching && this.locked) this.unlock();
    this.onTouchChange();
  }

  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** Zet de besturing uit zolang een menu open is. */
  setActive(active: boolean): void {
    this.active = active;
    this.release();
    if (!active && this.locked) this.unlock();
  }

  private unlock(): void {
    this.releasing = true;
    document.exitPointerLock();
  }

  /** Mag mislukken, bijvoorbeeld vlak na Esc. Slepen met de muis werkt dan nog. */
  lock(): void {
    if (this.touching) return;
    try {
      const result = this.canvas.requestPointerLock() as Promise<void> | undefined;
      result?.catch(() => {});
    } catch {
      // Niet ondersteund: slepen blijft werken.
    }
  }

  private release(): void {
    this.held.clear();
    this.pad.clear();
    this.pedals.clear();
    this.dragging = false;
  }

  /** Looprichting in de wereld, gezien vanuit de duif, en of hij rent. */
  movement(): { moveX: number; moveZ: number; sprint: boolean } {
    if (!this.active) return { moveX: 0, moveZ: 0, sprint: false };
    const axis = (plus: string[], minus: string[]) =>
      Number(plus.some((k) => this.held.has(k))) - Number(minus.some((k) => this.held.has(k)));
    const { walk } = this.pad;
    const forward = walk?.forward ?? axis(FORWARD, BACK);
    const right = walk?.right ?? axis(RIGHT, LEFT);
    // Twee toetsen samen is niet sneller, maar een half ingedrukte joystick mag wel langzamer.
    const length = Math.max(1, Math.hypot(forward, right));
    const sin = Math.sin(this.look.heading);
    const cos = Math.cos(this.look.heading);
    // Door afronding kan er net iets meer dan 1 uitkomen, en dat weigert de host.
    const limit = (move: number) => Math.min(1, Math.max(-1, move));
    return {
      moveX: limit((-sin * forward + cos * right) / length),
      moveZ: limit((-cos * forward - sin * right) / length),
      sprint: walk?.sprint ?? SPRINT.some((k) => this.held.has(k)),
    };
  }

  /**
   * Gas en stuur in een race, los van waar de camera heen kijkt: met de toetsen, of met de pedalen en je telefoon. `road` is hoe je
   * de weg zou volgen (`roadSteer`). Alleen op een telefoon helpt dat mee, want daar stuur je minder precies.
   */
  driving(road = 0): { moveX: number; moveZ: number; sprint: boolean } {
    if (!this.active) return { moveX: 0, moveZ: 0, sprint: false };
    const pressed = (keys: string[]) => Number(keys.some((k) => this.held.has(k)));
    const gas = this.touching ? this.pedals.gas : pressed(FORWARD) - pressed(BACK);
    const right = this.touching ? withHelp(this.steer, road, this.help) : pressed(RIGHT) - pressed(LEFT);
    // Samen nooit meer dan 1, want dat weigert de host. De auto rekent dit weer terug.
    return { moveX: right / DRIVE_SHARE, moveZ: -gas / DRIVE_SHARE, sprint: false };
  }

  private keyDown(event: KeyboardEvent): void {
    if (!this.active || event.metaKey || event.ctrlKey || event.altKey) return;
    if (PLAY_KEYS.has(event.code)) this.setTouching(false);
    if (MOVEMENT.has(event.code)) {
      this.held.add(event.code);
      event.preventDefault();
    } else if (event.repeat) {
      return;
    } else if (this.wheel?.isOpen && this.wheelKey(this.wheel, event.code)) {
      event.preventDefault();
    } else if (event.code === 'KeyF') {
      event.preventDefault();
      this.onEmote();
    } else if (event.code === 'KeyE') {
      event.preventDefault();
      this.onPeck();
    } else if (event.code === 'Space') {
      event.preventDefault();
      this.onJump();
    } else if (event.code === 'KeyQ') {
      event.preventDefault();
      this.onSwitchShoulder();
    } else if (event.code === 'Escape') {
      event.preventDefault();
      if (!this.escapedWheel) this.onMenu();
    }
  }

  private escapeWheel(wheel: WheelMenu): void {
    this.wheelEscaped = performance.now();
    wheel.close();
  }

  private get escapedWheel(): boolean {
    return performance.now() - this.wheelEscaped < ESCAPE_ECHO;
  }

  /** Geeft terug of het ronde menu deze toets gebruikt. Springen kan gewoon door. */
  private wheelKey(wheel: WheelMenu, code: string): boolean {
    const digit = /^(?:Digit|Numpad)([1-5])$/.exec(code)?.[1];
    if (digit) wheel.pick(Number(digit));
    else if (code === 'KeyF') wheel.confirm();
    else if (code === 'Escape') this.escapeWheel(wheel);
    // Pikken wacht tot het menu dicht is.
    else return code === 'KeyE';
    return true;
  }
}

/** Een telefoon of tablet, dus geen laptop die toevallig ook een touchscherm heeft. */
export const isHandheld = (): boolean => matchMedia('(pointer: coarse)').matches || /Android/.test(navigator.userAgent);

/** Voorkomt dat de browser zelf iets met de vinger doet: scrollen, zoomen, tekst kiezen of er alsnog een muisklik van maken. */
function keepTouch(element: HTMLElement): void {
  for (const type of ['touchstart', 'touchmove', 'touchend'] as const) {
    element.addEventListener(type, (event) => event.cancelable && event.preventDefault(), { passive: false });
  }
}
