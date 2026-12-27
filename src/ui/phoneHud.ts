import type { LobbyState } from '../sim/lobby';
import type { RoundInfo } from '../sim/modes';
import type { Stamina } from '../sim/stamina';
import { el, setText } from './dom';
import { heartsText } from './freeForAllHud';
import { icon } from './icons';
import { arrow, clock, turn, type Directions } from './petrykHud';
import { heartsLabel, phoneChip, phoneRound, type Sign } from './phoneRound';
import { StaminaBar } from './staminaBar';

/** Een plek voor een teken met tekst. Het teken wordt alleen vervangen als het echt anders is. */
class SignView {
  private readonly text = el('b');
  private shown = '';

  constructor(readonly root: HTMLElement, ...after: HTMLElement[]) {
    root.append(this.text, ...after);
  }

  show(sign: Sign | null): void {
    this.root.hidden = sign === null;
    if (!sign) return;
    if (sign.icon !== this.shown) {
      this.root.querySelector('svg')?.remove();
      this.root.prepend(icon(sign.icon));
      this.shown = sign.icon;
    }
    setText(this.text, sign.text);
    this.root.dataset.look = sign.look ?? '';
    if (this.root.getAttribute('aria-label') !== sign.label) this.root.setAttribute('aria-label', sign.label);
  }
}

/**
 * De bovenrand op een telefoon: links een knopje met de spelers en in het midden één balkje voor elke gamemode. Achter het
 * knopje zit het vak met de spelers dat een computer altijd toont.
 */
export class PhoneHud {
  readonly chip = el('button', { type: 'button', className: 'crowd' });
  readonly top = el('div', { className: 'phone-top' });
  private readonly people = new SignView(this.chip, el('i', { className: 'door', hidden: true }));
  private readonly door = this.chip.querySelector<HTMLElement>('.door')!;
  private readonly bar = el('section', { className: 'phone-bar', hidden: true });
  private readonly line = el('p');
  private readonly time = el('strong');
  private readonly hearts = el('span', { className: 'hearts' });
  private readonly leafArrow = arrow();
  private readonly sign = new SignView(el('span', { className: 'sign' }), this.leafArrow);
  private readonly enemyArrow = arrow();
  private readonly hunt = el('span', { className: 'hunt', hidden: true }, this.enemyArrow);
  private readonly eye = el('span', { className: 'eye' }, icon('eye'));
  private readonly childArrow = arrow();
  private readonly call = new SignView(el('p', { className: 'phone-call' }), this.childArrow);
  private readonly stamina = new StaminaBar();
  private mode: RoundInfo['mode'] | null = null;

  constructor(private readonly corner: HTMLElement) {
    this.time.setAttribute('role', 'timer');
    this.time.setAttribute('aria-label', 'Resterende tijd');
    for (const element of [this.hearts, this.sign.root, this.hunt, this.eye]) element.setAttribute('role', 'img');
    this.eye.setAttribute('aria-label', 'Je kijkt mee');
    this.door.append(icon('globe'));
    this.line.append(this.time, this.hearts, this.sign.root, this.hunt, this.eye);
    this.stamina.root.prepend(icon('run'));
    this.bar.append(this.line, this.stamina.root);
    this.top.append(this.bar, this.call.root);
    this.chip.onclick = () => this.unfold(!this.isUnfolded);
    this.unfold(false);
    // Speel je verder, dan gaat de lijst weer dicht.
    document.addEventListener('pointerdown', ({ target }) => {
      if (this.isUnfolded && target instanceof Node && !corner.contains(target) && !this.chip.contains(target)) this.unfold(false);
    });
  }

  private get isUnfolded(): boolean {
    return this.corner.classList.contains('unfolded');
  }

  unfold(open: boolean): void {
    this.corner.classList.toggle('unfolded', open);
    this.chip.setAttribute('aria-expanded', String(open));
  }

  update(lobby: LobbyState, round: RoundInfo | null, selfId: number, isOpen: boolean, nameOf: (player: number) => string): void {
    // Begint er een ronde, dan is de lijst niet in de weg.
    if (round && round.mode !== this.mode) this.unfold(false);
    this.mode = round?.mode ?? null;
    const chip = phoneChip(lobby, round, selfId);
    this.people.show({ ...chip, label: `${chip.label}${isOpen ? ', open voor iedereen' : ''}. Toon de spelers` });
    this.door.hidden = !isOpen;
    const now = phoneRound(round, selfId, nameOf);
    this.line.hidden = !now || (now.timeLeft === null && !now.sign && !now.watches);
    this.call.show(now?.call ?? null);
    if (now) {
      this.time.hidden = now.timeLeft === null;
      setText(this.time, clock(now.timeLeft ?? 0));
      this.time.classList.toggle('hurry', now.hurry);
      this.hearts.hidden = now.hearts === null;
      if (now.hearts !== null) {
        setText(this.hearts, heartsText(now.hearts));
        this.hearts.setAttribute('aria-label', heartsLabel(now.hearts));
      }
      this.sign.show(now.sign);
      this.eye.hidden = !now.watches;
    }
    // De pijlen horen bij één gamemode. De goede komt er bij het volgende beeld weer in.
    if (round?.mode !== 'petryk') this.pointPetryk({ leaf: null, child: null });
    if (round?.mode !== 'ffa') this.pointEnemy(null);
    this.fit();
  }

  setStamina(stamina: Stamina | null): void {
    this.stamina.update(stamina);
    this.fit();
  }

  pointPetryk({ leaf, child }: Directions): void {
    turn(this.leafArrow, leaf);
    turn(this.childArrow, child);
  }

  pointEnemy(enemy: { name: string; angle: number } | null): void {
    this.hunt.hidden = enemy === null;
    if (!enemy) return;
    turn(this.enemyArrow, enemy.angle);
    const label = `Dichtstbijzijnde: ${enemy.name}`;
    if (this.hunt.getAttribute('aria-label') !== label) this.hunt.setAttribute('aria-label', label);
  }

  /** Het balkje is er alleen als er iets in staat. */
  private fit(): void {
    this.bar.hidden = this.line.hidden && !this.stamina.isNeeded;
  }
}
