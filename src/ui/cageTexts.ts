import { needsPlayers, type LobbyState } from '../sim/lobby';
import { choiceName, choiceOf, type GameChoice } from '../sim/modes';
import type { BoardLine } from '../render/textures';

/** Teksten over het gekozen spel: bij de rij kooien, in de uitleg en op het bord van Start. */

/** Wat er onder in beeld staat bij iets wat je kunt gebruiken. Bij een kooi staat de naam van het spel erboven. */
export interface PromptText {
  name?: string;
  text: string;
}

/** `isTravelling`: je bent op weg naar een andere tuin, dus kiezen kan even niet. */
export function cagePrompt(id: GameChoice, lobby: LobbyState, isHost: boolean, isTravelling = false): PromptText {
  const isChosen = choiceOf(lobby) === id;
  const text = isTravelling ? 'Je bent onderweg'
    : !isHost ? (isChosen ? 'Gekozen! Bekijk de regels' : 'Bekijk de regels. De host kiest')
    : id === 'tournament' ? (isChosen ? 'Gekozen! Kies andere spellen' : 'Kies kort of lang, en welke spellen')
    : isChosen ? 'Gekozen! Bekijk de regels' : 'Pik het slotje open om te kiezen';
  return { name: choiceName(id), text };
}

/** De regel boven de uitleg van een spel. */
export function rulesStatus(id: GameChoice, lobby: LobbyState): string {
  const chosen = choiceOf(lobby);
  if (chosen === id) return 'Dit spel is gekozen. Beginnen doe je bij de voerbak Start.';
  return `Nu is ${chosen === 'tournament' ? 'een toernooi' : choiceName(chosen)} gekozen. Alleen de host kan een ander spel kiezen.`;
}

/** Wie er klaar is, of wat er nog moet gebeuren. */
export function readyText(lobby: LobbyState): string {
  if (lobby.phase === 'countdown') return `Start over ${lobby.countdown}`;
  if (needsPlayers(lobby)) return 'vanaf 2 spelers';
  if (lobby.players.length === 1) return 'alleen oefenen';
  return `${lobby.players.filter((p) => p.ready).length} van ${lobby.players.length} klaar`;
}

/** Een lange naam staat op twee regels, anders zijn de letters vanaf het kleed te klein. */
function nameLines(name: string): string[] {
  if (name.length <= 16) return [name];
  const words = name.split(' ');
  const half = Math.ceil(words.length / 2);
  return [words.slice(0, half).join(' '), words.slice(half).join(' ')];
}

/** Op het bord van Start: welk spel er begint, en wie er klaar is. */
export function startBoard(lobby: LobbyState): BoardLine[] {
  const choice = choiceName(choiceOf(lobby));
  const names = lobby.tournament ? [choice, `${lobby.tournament.length} spellen`] : nameLines(choice);
  const [title, name, ready] = names.length > 1 ? [0.23, 0.2, 0.16] : [0.3, 0.24, 0.19];
  return [{ text: 'Start', size: title }, ...names.map((text) => ({ text, size: name })), { text: readyText(lobby), size: ready }];
}
