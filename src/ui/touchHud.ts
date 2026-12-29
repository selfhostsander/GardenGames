import { raceItemName, type RaceItem } from '../sim/raceItems';
import type { Dashboard, TouchButton } from '../input/controls';
import { STICK_RADIUS, type Stick } from '../input/touchPad';
import { browserStore } from '../storage';
import { ButtonWords } from './buttonWords';
import { el } from './dom';
import { icon, type IconName } from './icons';

/** Wat de knoppen in een race doen: een auto kiezen, of rijden. */
export type RaceButtons = 'choosing' | 'driving' | null;

/** De knoppen en de joystick op een touchscherm. */
export class TouchHud {
  private readonly words = new ButtonWords(browserStore('localStorage'));
  readonly menu = this.button('touch-menu', 'menu', 'Menu');
  readonly buttons: ReadonlyMap<TouchButton, HTMLElement>;
  readonly root: HTMLElement;
  private readonly peck = this.button('thumb peck', 'peck', 'Pik');
  private readonly jump = this.button('thumb jump', 'jump', 'Spring');
  private readonly emote = this.button('thumb emote', 'emote', 'Emote');
  /** In een race: de pedalen, de stuurbalk voor als kantelen niet kan, en het stuur dat je met een tik recht zet. */
  readonly gas = this.button('pedal gas', 'gas', 'Gas');
  readonly brake = this.button('pedal brake', 'brake', 'Rem');
  readonly wheel = this.button('thumb wheel', 'wheel', 'Recht');
  private readonly slideKnob = el('i', {}, icon('wheel'));
  readonly slide = el('div', { className: 'slide' }, this.slideKnob);
  private watches = false;
  private race: RaceButtons = null;
  private item: RaceItem | null = null;
  private readonly knob = el('i');
  private readonly stick = el('div', { className: 'stick', hidden: true }, this.knob);

  constructor(openMenu: () => void) {
    this.menu.onclick = openMenu;
    this.buttons = new Map([['peck', this.peck], ['jump', this.jump], ['emote', this.emote]]);
    this.stick.style.setProperty('--radius', `${STICK_RADIUS}px`);
    this.root = el('div', { className: 'touch-hud' }, this.stick, 
      el('div', { className: 'thumb-buttons' }, this.brake, this.slide, this.wheel, this.gas, this.jump, this.peck, this.emote), this.menu);
    this.slide.setAttribute('role', 'img');
    this.slide.setAttribute('aria-label', 'Stuurbalk: schuif je duim naar links of rechts');
  }

  /** `steers` is onwaar als je dier vanzelf loopt, `watches` is waar als je eruit ligt en meekijkt. */
  update(steers: boolean, watches: boolean, race: RaceButtons): void {
    this.root.classList.toggle('waiting', !steers);
    this.jump.hidden = watches || race === 'choosing';
    this.emote.hidden = watches || race !== null;
    this.root.classList.toggle('in-car', race !== null && !watches);
    Object.assign(this, { watches, race });
    this.dress();
  }

  /** In een race staat je item op de grote knop. */
  setItem(item: RaceItem | null): void {
    if (item === this.item) return;
    this.item = item;
    this.dress();
  }

  /** Laat zien wat je aan de pedalen en het stuur doet. De stuurbalk is er alleen als kantelen niet werkt. */
  showDashboard({ tilt, steer, thumb, gas, brake }: Dashboard): void {
    const tilts = tilt === 'on';
    const slides = this.race === 'driving' && !tilts;
    this.root.classList.toggle('slides', slides);
    this.slide.hidden = !slides;
    this.wheel.hidden = this.race !== 'driving' || !tilts;
    this.gas.classList.toggle('pressed', gas);
    this.brake.classList.toggle('pressed', brake);
    this.wheel.style.setProperty('--turn', `${(steer * 90).toFixed(1)}deg`);
    this.slideKnob.style.setProperty('--turn', `${(steer * 90).toFixed(1)}deg`);
    this.slideKnob.style.setProperty('--slide', thumb.toFixed(3));
  }

  /** Geeft de knoppen het teken dat nu klopt. */
  private dress(): void {
    const { watches, race, item } = this;
    const wear = (button: HTMLButtonElement, sign: IconName, text: string) => button.dataset.sign !== sign && this.show(button, sign, text);
    if (watches) wear(this.peck, 'next', 'Volgend dier');
    else if (race === 'choosing') wear(this.peck, 'car', 'Andere auto');
    else if (race) wear(this.peck, item ?? 'box', item ? raceItemName(item) : 'Geen item');
    else wear(this.peck, 'peck', 'Pik');
    this.peck.classList.toggle('empty', race === 'driving' && !item && !watches);
    if (race) wear(this.jump, 'turn', 'Terug');
    else wear(this.jump, 'jump', 'Spring');
  }

  showStick(stick: Stick | null): void {
    this.stick.hidden = stick === null;
    if (!stick) return;
    this.stick.style.transform = `translate(${stick.x}px, ${stick.y}px)`;
    this.stick.classList.toggle('running', stick.running);
    this.knob.style.transform = `translate(${stick.dx}px, ${stick.dy}px)`;
  }

  private button(className: string, sign: IconName, text: string): HTMLButtonElement {
    const button = el('button', { type: 'button', className });
    this.show(button, sign, text);
    button.addEventListener('pointerdown', () => {
      const { sign: used } = button.dataset;
      this.words.used(used!);
      button.classList.toggle('worded', this.words.shows(used!));
    });
    return button;
  }

  /** Een teken, met de eerste keren het woord eronder. De naam voor een schermlezer blijft altijd. */
  private show(button: HTMLButtonElement, sign: IconName, text: string): void {
    button.dataset.sign = sign;
    button.setAttribute('aria-label', text);
    button.classList.toggle('worded', this.words.shows(sign));
    button.replaceChildren(icon(sign), el('span', { className: 'word' }, text));
  }
}


/** In een menu mag je inzoomen om te lezen. Terug in het spel zou je dan vastzitten, dus dat zet dit recht. */
export function resetZoom(): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!meta || (visualViewport?.scale ?? 1) <= 1.01) return;
  const { content } = meta;
  meta.content = `${content}, maximum-scale=1`;
  setTimeout(() => (meta.content = content), 300);
}

/** Houdt een venster boven het schermtoetsenbord, met het tekstvak waarin je typt in beeld. */
export function keepAboveKeyboard(dialog: HTMLElement): void {
  const screen = visualViewport;
  if (!screen) return;
  const place = () => {
    const typing = document.activeElement;
    // Zonder inzoomen is er alleen minder hoogte als er een toetsenbord staat.
    const keyboard = typing instanceof HTMLInputElement && dialog.contains(typing) && screen.scale < 1.01
      && document.documentElement.clientHeight - screen.height > 100;
    dialog.classList.toggle('typing', keyboard);
    if (!keyboard) return;
    dialog.style.setProperty('--typing-top', `${screen.offsetTop}px`);
    dialog.style.setProperty('--typing-height', `${screen.height}px`);
    typing.scrollIntoView({ block: 'center' });
  };
  screen.addEventListener('resize', place);
  // Een iPhone schuift de pagina soms pas daarna omhoog.
  screen.addEventListener('scroll', place);
  // Terug op zijn plek gaat het pas als het toetsenbord weg is. Anders verspringt een knop net als je erop tikt.
  dialog.addEventListener('focusin', (event) => event.target instanceof HTMLInputElement && place());
}
