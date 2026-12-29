import { describe, expect, it } from 'vitest';
import { Lobby } from '../src/sim/lobby';
import { CHOICES, choiceName, choiceOf, type GameChoice } from '../src/sim/modes';
import { cagePrompt, readyText, rulesStatus, startBoard } from '../src/ui/cageTexts';

/** Een lobby met zoveel spelers. De host is speler 0. */
function lobbyOf(players: number): Lobby {
  const lobby = new Lobby(0, 'Sanne');
  for (let id = 1; id < players; id++) lobby.add(id, `Speler ${id}`);
  return lobby;
}
const choose = (lobby: Lobby, id: GameChoice) => (id === 'tournament' ? lobby.setTournament(['petryk', 'tag', 'light']) : lobby.setMode(id));
const words = (lobby: Lobby) => startBoard(lobby.state()).map(({ text }) => text);

describe('de tekst bij een kooi', () => {
  it('heeft altijd de naam van het spel, en past op de smalste telefoon', () => {
    for (const chosen of CHOICES) {
      const lobby = lobbyOf(2);
      choose(lobby, chosen);
      for (const id of CHOICES) for (const isHost of [true, false]) {
        const { name, text } = cagePrompt(id, lobby.state(), isHost);
        expect(name).toBe(choiceName(id));
        expect(text.length, text).toBeLessThanOrEqual(36);
        expect(text.startsWith('Gekozen!'), `${id} bij ${chosen}`).toBe(id === chosen);
      }
    }
  });

  it('zegt de host dat hij het slotje openpikt, en een gast dat de host kiest', () => {
    const state = lobbyOf(2).state();
    expect(cagePrompt('race', state, true).text).toBe('Pik het slotje open om te kiezen');
    expect(cagePrompt('race', state, false).text).toBe('Bekijk de regels. De host kiest');
    expect(cagePrompt('tournament', state, true).text).toContain('kort of lang');
  });

  it('noemt een spel niet gekozen zolang er een toernooi gekozen is', () => {
    const lobby = lobbyOf(2);
    choose(lobby, 'tournament');
    expect(lobby.state().mode).toBe('impostor');
    expect(cagePrompt('impostor', lobby.state(), true).text).toBe('Pik het slotje open om te kiezen');
    expect(rulesStatus('impostor', lobby.state())).toBe('Nu is een toernooi gekozen. Alleen de host kan een ander spel kiezen.');
  });

  it('zegt dat kiezen niet kan als je onderweg bent', () => {
    expect(cagePrompt('tag', lobbyOf(1).state(), false, true).text).toBe('Je bent onderweg');
  });

  it('zegt boven de regels wat er nu gekozen is', () => {
    const lobby = lobbyOf(2);
    lobby.setMode('race');
    expect(rulesStatus('race', lobby.state())).toContain('Dit spel is gekozen');
    expect(rulesStatus('petryk', lobby.state())).toContain('Nu is RC-race gekozen');
  });
});

describe('het bord van Start', () => {
  it('zegt welk spel er gekozen is en wie er klaar is', () => {
    const lobby = lobbyOf(3);
    lobby.setMode('hide');
    lobby.setReady(1, true);
    expect(words(lobby)).toEqual(['Start', 'Hide & seek', '1 van 3 klaar']);
  });

  it('zet lange namen op twee regels', () => {
    const lobby = lobbyOf(2);
    lobby.setMode('light');
    expect(words(lobby)).toEqual(['Start', 'Red light,', 'green light', '0 van 2 klaar']);
    lobby.setTournament(['petryk', 'tag', 'light', 'race', 'hide']);
    expect(words(lobby)).toEqual(['Start', 'Toernooi', '5 spellen', '0 van 2 klaar']);
  });

  it('houdt bij elk spel ruimte boven en onder, met korte regels', () => {
    for (const id of CHOICES) {
      const lobby = lobbyOf(2);
      choose(lobby, id);
      const board = startBoard(lobby.state());
      expect(board.reduce((sum, { size }) => sum + size * 1.1, 0), id).toBeLessThan(0.9);
      for (const { text } of board) expect(text.length, text).toBeLessThanOrEqual(16);
    }
  });

  it('zegt of je alleen oefent, iemand nodig hebt of al aftelt', () => {
    const lobby = lobbyOf(1);
    expect(readyText(lobby.state())).toBe('alleen oefenen');
    lobby.setMode('tag');
    expect(readyText(lobby.state())).toBe('vanaf 2 spelers');
    lobby.setMode('petryk');
    lobby.setReady(0, true);
    expect(readyText(lobby.state())).toBe('Start over 5');
  });
});

describe('kiezen bij de kooien', () => {
  it('geldt meteen, ook heel snel achter elkaar en tijdens het aftellen', () => {
    const lobby = lobbyOf(2);
    for (const id of CHOICES) {
      choose(lobby, id);
      expect(choiceOf(lobby.state())).toBe(id);
    }
    for (const player of [0, 1]) lobby.setReady(player, true);
    expect(lobby.state().phase).toBe('countdown');
    lobby.setMode('hide');
    expect(lobby.state()).toMatchObject({ phase: 'garden', mode: 'hide', tournament: null, countdown: 0 });
    expect(words(lobby)).toEqual(['Start', 'Hide & seek', '0 van 2 klaar']);
  });

  it('laat het aftellen doorlopen als het spel al gekozen was', () => {
    const lobby = lobbyOf(1);
    lobby.setReady(0, true);
    lobby.setMode('impostor');
    expect(lobby.state().phase).toBe('countdown');
  });
});
