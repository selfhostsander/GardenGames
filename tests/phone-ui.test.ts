import game from '../src/game.ts?raw';
import { describe, expect, it } from 'vitest';
import type { LobbyState } from '../src/sim/lobby';
import type { RoundInfo } from '../src/sim/modes';
import type { Store } from '../src/storage';
import { ButtonWords, WORD_USES } from '../src/ui/buttonWords';
import { readingTime, shortMessage } from '../src/ui/messages';
import { petrykPlace, phoneChip, phoneRound } from '../src/ui/phoneRound';

const NAMES = ['Sanne', 'Pim', 'Noor'];
const nameOf = (player: number) => NAMES[player]!;
const lobby = (ready: number[] = []) => ({
  players: NAMES.map((name, id) => ({ id, name, animal: 'pigeon', ready: ready.includes(id) })), hostId: 0, mode: 'petryk', tournament: null, phase: 'garden', countdown: 0,
}) as unknown as LobbyState;
const round = (fields: object) => ({ phase: 'playing', bodyId: 10, animals: [], timeLeft: 100, ...fields }) as unknown as RoundInfo;
const scores = (...points: number[]) => points.map((count, player) => ({ player, body: 10 + player, points: count, visits: 0 }));
const petryk = (fields: object = {}) => round({ mode: 'petryk', scores: scores(24, 31, 9), holder: 1, leaf: null, callLeft: 0, ...fields });
const tag = (fields: object) => round({ mode: 'tag', tagger: 1, headStart: 0, wait: 0, safe: null, scores: [], ...fields });

describe('korte meldingen op een telefoon', () => {
  it.each([
    ['Gamemode: Hide & seek. Iedereen moet opnieuw klaar zijn.', 'Hide & seek gekozen'],
    ['Kort toernooi met 3 spellen. Iedereen moet opnieuw klaar zijn.', 'Kort toernooi gekozen'],
    ['Jij bestuurt nu je dier. Pak het slablaadje!', 'Pak het slablaadje!'],
    ['Oefenronde: jij bestuurt nu je dier. Stoppen doe je met de menuknop.', 'Stoppen doe je met de menuknop.'],
    ['Pim landt in de tuin', 'Pim is er'],
    ['Pim kijkt mee en speelt de volgende ronde mee', 'Pim kijkt mee'],
    ['Pim is de zoeker. Ren het huis in en verstop je!', 'Pim zoekt: verstop je!'],
    ['Pim en Noor is gevonden. Nog 3 te gaan.', 'Pim en Noor is gevonden'],
    ['10 extra punten! Het kindje verhuist.', '+10 punten!'],
    ['Je ligt eruit. Je kijkt nu mee; tik om een ander dier te volgen.', 'Je ligt eruit'],
  ])('%s', (long, short) => expect(shortMessage(long)).toBe(short));

  it('zegt niets als je het al ziet, en laat onbekende teksten heel', () => {
    expect(shortMessage('Au! Je hebt nog 1 hart.')).toBe('');
    expect(shortMessage('Noor is nu de tikker')).toBe('Noor is nu de tikker');
  });

  it('past nog bij wat het spel echt zegt', () => {
    for (const part of ['Au! Je hebt nog ', 'Tip: draai je telefoon', 'Iedereen moet opnieuw klaar zijn.', ' landt in de tuin', ' is weggevlogen', ' pikte het slablaadje van je af!', 'extra punten! ', ' is de zoeker. Ren het huis in ', 'Verstoppen helpt niet meer: ', 'Je hebt een nieuwe kamercode. ', 'Je tuin is weer dicht. ']) {
      expect(game).toContain(part);
    }
  });

  it('laat een lange zin langer staan', () => {
    expect(readingTime('Pim is er')).toBe(2500);
    expect(readingTime('x'.repeat(100))).toBe(7000);
  });
});

describe('woorden op de knoppen', () => {
  const memory = (start?: unknown): Store & { saved: unknown } => ({ saved: start, read() { return this.saved; }, write(_, value) { this.saved = structuredClone(value); } });

  it('gaan per knop weg na een paar keer, ook na opnieuw laden', () => {
    const store = memory();
    const words = new ButtonWords(store);
    for (let i = 0; i < WORD_USES; i++) {
      expect(words.shows('jump')).toBe(true);
      words.used('jump');
    }
    expect(words.shows('jump')).toBe(false);
    expect(words.shows('peck')).toBe(true);
    expect(new ButtonWords(store).shows('jump')).toBe(false);
  });

  it.each([['kapot'], [[1]], [{ jump: 'veel' }], [null]])('kan tegen vreemde opslag: %j', (saved) => {
    expect(new ButtonWords(memory(saved)).shows('jump')).toBe(true);
  });
});

describe('plaats bij Petryk', () => {
  it('telt wie meer punten heeft, en deelt een plaats bij gelijke stand', () => {
    expect([0, 1, 2].map((player) => petrykPlace(scores(24, 31, 9), player))).toEqual([2, 1, 3]);
    expect([0, 1, 2].map((player) => petrykPlace(scores(5, 5, 1), player))).toEqual([1, 1, 3]);
    expect(petrykPlace(scores(5), 7)).toBeNull();
  });

  it('staat op het knopje, en een toeschouwer ziet het aantal spelers', () => {
    expect(phoneChip(lobby(), petryk(), 0)).toMatchObject({ icon: 'cup', text: '2e' });
    expect(phoneChip(lobby(), petryk(), 7)).toMatchObject({ icon: 'people', text: '3' });
  });
});

describe('bovenrand op een telefoon', () => {
  it('telt in de tuin wie er klaar is', () => {
    expect(phoneChip(lobby(), null, 0)).toMatchObject({ icon: 'people', text: '3' });
    expect(phoneChip(lobby([1, 2]), null, 0)).toMatchObject({ icon: 'check', text: '2/3', look: 'good' });
  });

  it('zegt wie het blaadje heeft en wanneer het kindje roept', () => {
    expect(phoneRound(petryk({ callLeft: 8 }), 0, nameOf)).toMatchObject({ sign: { text: 'Pim' }, call: { text: '8' }, watches: false });
    expect(phoneRound(petryk({ holder: 0 }), 0, nameOf)).toMatchObject({ sign: { look: 'good' }, call: null });
  });

  it('zegt wie de tikker is en hoelang je wacht', () => {
    expect(phoneRound(tag({}), 0, nameOf)).toMatchObject({ sign: { text: 'Pim' }, call: null });
    expect(phoneRound(tag({ headStart: 4 }), 0, nameOf)!.call!.text).toBe('Ren weg! 4');
    expect(phoneRound(tag({ headStart: 4 }), 1, nameOf)).toMatchObject({ sign: { look: 'bad' }, call: { text: 'Wacht 4' }, watches: false });
  });

  it('toont bij Impostor Finder alleen een klok als er een tijdslimiet is, en een oog als je eruit ligt', () => {
    expect(phoneRound(round({ mode: 'impostor', out: [], timeLeft: null }), 0, nameOf)).toMatchObject({ timeLeft: null, sign: null, watches: false });
    expect(phoneRound(round({ mode: 'impostor', out: [0], timeLeft: 20 }), 0, nameOf)).toMatchObject({ timeLeft: 20, hurry: true, watches: true });
  });

  it('verraadt de zoeker niets zolang hij niet mag kijken', () => {
    const hiding = round({ mode: 'hide', phase: 'hiding', seeker: 0, hidden: 2, caught: 0, found: [], outside: null, names: [] });
    expect(phoneRound(hiding, 0, nameOf)).toBeNull();
    expect(phoneRound(hiding, 1, nameOf)!.sign!.text).toBe('Verstop je');
  });
});
