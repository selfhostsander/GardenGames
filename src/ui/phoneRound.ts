import { isBlind, isControlling, isSpectator, isWaiting } from '../net/room';
import { HEARTS } from '../sim/freeForAll';
import { participants, type LobbyState } from '../sim/lobby';
import type { RoundInfo } from '../sim/modes';
import type { PetrykScore } from '../sim/petryk';
import { climberPlace } from '../sim/parkour';
import { backText, checkpointsText, exactClock, ownClimber } from './parkourHud';
import { ownRunner, placeOf } from './lightHud';
import type { IconName } from './icons';
import { ownRacer, racePlace, raceTime } from './raceHud';
import { LAPS } from '../sim/race';

/** Een teken met een kort woord of getal. `label` zegt hetzelfde voluit, voor wie het scherm laat voorlezen. */
export interface Sign {
  icon: IconName;
  text: string;
  label: string;
  look?: 'good' | 'bad';
}

/** Wat er op een telefoon tijdens een ronde boven in beeld staat. */
export interface PhoneRound {
  /** Hele seconden, of null als er geen tijdslimiet is. */
  timeLeft: number | null;
  hurry: boolean;
  /** Je harten bij Free for All, of null. */
  hearts: number | null;
  /** Hoe de ronde ervoor staat. */
  sign: Sign | null;
  /** Je bestuurt geen dier en kijkt met een ander mee. */
  watches: boolean;
  /** Wat je nu meteen moet weten. */
  call: Sign | null;
}

type NameOf = (player: number) => string;

/** Of je naar een ander dier kijkt, omdat je eruit ligt of later binnenkwam. */
export const isWatching = (round: RoundInfo | null, selfId: number): boolean =>
  isSpectator(round) || (round?.phase === 'playing' && !isControlling(round, selfId) && !isWaiting(round, selfId));

/** Je plaats bij Petryk. Wie evenveel punten heeft, deelt een plaats. Null als je niet meespeelt. */
export function petrykPlace(scores: readonly PetrykScore[], player: number): number | null {
  const own = scores.find((score) => score.player === player);
  return own ? 1 + scores.filter(({ points }) => points > own.points).length : null;
}

/** Op het knopje linksboven: hoeveel spelers er zijn, wie er klaar is, of hoe je ervoor staat. */
export function phoneChip(lobby: LobbyState, round: RoundInfo | null, selfId: number): Sign {
  const people = (count: number, label: string): Sign => ({ icon: 'people', text: String(count), label });
  if (round?.mode === 'petryk') {
    const place = petrykPlace(round.scores, selfId);
    if (place !== null) return { icon: 'cup', text: `${place}e`, label: `Je staat ${place}e` };
  }
  if (round?.mode === 'ffa') {
    const alive = round.fighters.filter(({ hearts }) => hearts > 0).length;
    return people(alive, `Nog ${alive} van ${round.fighters.length} over`);
  }
  if (round?.mode === 'impostor') {
    const alive = participants(lobby).filter(({ id }) => !round.out.includes(id)).length;
    return people(alive, `Nog ${alive} spelers over`);
  }
  if (round?.mode === 'light') {
    const own = ownRunner(round);
    const place = own && placeOf(round, own);
    if (place) return { icon: 'cup', text: `${place}e`, label: `Je bent ${place}e over de finish` };
    if (own?.state === 'running') return { icon: 'flag', text: `${Math.ceil(own.left)} m`, label: `Nog ${Math.ceil(own.left)} meter tot de finish` };
    const running = round.runners.filter(({ state }) => state === 'running').length;
    return people(running, `Nog ${running} op de baan`);
  }
  if (round?.mode === 'race') {
    const own = ownRacer(round);
    const place = own && racePlace(round, own);
    if (place) return { icon: 'cup', text: `${place}e`, label: `Je bent ${place}e van ${round.racers.length}` };
    return people(round.racers.length, `${round.racers.length} auto's`);
  }
  if (round?.mode === 'parkour') {
    const own = ownClimber(round);
    const place = own && climberPlace(round.climbers, own);
    if (place && round.climbers.length > 1) return { icon: 'cup', text: `${place}e`, label: `Je staat ${place}e van ${round.climbers.length}` };
    return people(round.climbers.length, round.climbers.length === 1 ? '1 speler' : `${round.climbers.length} spelers`);
  }
  const { players } = lobby;
  const ready = players.filter((player) => player.ready).length;
  if (!round && ready) return { icon: 'check', text: `${ready}/${players.length}`, label: `${ready} van ${players.length} klaar`, look: 'good' };
  return people(players.length, players.length === 1 ? '1 speler' : `${players.length} spelers`);
}

/** Wat er van deze ronde in beeld moet, of null als er niets te zien is. */
export function phoneRound(round: RoundInfo | null, selfId: number, nameOf: NameOf): PhoneRound | null {
  if (!round || isBlind(round, selfId) || (round.phase !== 'playing' && round.phase !== 'hiding')) return null;
  const { timeLeft } = round;
  const isHiding = round.phase === 'hiding';
  return {
    timeLeft,
    hurry: timeLeft !== null && timeLeft <= (isHiding ? 10 : 30),
    hearts: round.mode === 'ffa' ? round.fighters.find(({ body }) => body === round.bodyId)?.hearts || null : null,
    watches: isWatching(round, selfId),
    ...signs(round, selfId, nameOf),
  };
}

function signs(round: RoundInfo, selfId: number, nameOf: NameOf): Pick<PhoneRound, 'sign' | 'call'> {
  switch (round.mode) {
    case 'petryk': {
      const { holder, callLeft } = round;
      const mine = holder === selfId;
      return {
        sign: mine ? { icon: 'leaf', text: 'Van jou', label: 'Jij hebt het slablaadje', look: 'good' }
          : holder === null ? { icon: 'leaf', text: '', label: 'Het slablaadje ligt los' }
          : { icon: 'leaf', text: nameOf(holder), label: `${nameOf(holder)} heeft het slablaadje` },
        call: callLeft ? { icon: 'child', text: String(callLeft), label: `Het kindje roept: nog ${callLeft}` } : null,
      };
    }
    case 'tag': {
      const { tagger, headStart, wait } = round;
      const mine = tagger === selfId;
      const call = (text: string, label: string): Sign => ({ icon: 'wait', text, label });
      return {
        sign: mine ? { icon: 'tag', text: 'Jij!', label: 'Jij bent de tikker', look: 'bad' }
          : { icon: 'tag', text: tagger === null ? '' : nameOf(tagger), label: `${tagger === null ? 'Iemand' : nameOf(tagger)} is de tikker` },
        call: headStart ? (mine ? call(`Wacht ${headStart}`, `Lopen kan over ${headStart}`) : call(`Ren weg! ${headStart}`, `De tikker wacht nog ${headStart}`))
          : mine && wait ? call(`Tikken over ${wait}`, `Tikken kan over ${wait}`) : null,
      };
    }
    case 'light': {
      if (round.light === 'green') return { sign: { icon: 'run', text: 'Groen', label: 'Groen licht', look: 'good' }, call: null };
      // Wie binnen of af is, hoeft niet stil te staan.
      const runs = ownRunner(round)?.state === 'running';
      return { sign: { icon: 'hand', text: 'Rood', label: 'Rood licht', look: 'bad' }, call: runs ? { icon: 'hand', text: 'Sta stil!', label: 'Rood licht: sta stil!' } : null };
    }
    case 'race': {
      const own = ownRacer(round);
      const lap = own?.lap ?? round.racers[0]?.lap ?? 1;
      return {
        sign: own && own.time !== null ? { icon: 'flag', text: raceTime(own.time), label: `Binnen in ${raceTime(own.time)}`, look: 'good' }
          : { icon: 'flag', text: `Ronde ${lap}/${LAPS}`, label: `Ronde ${lap} van ${LAPS}` },
        call: null,
      };
    }
    case 'parkour': {
      const own = ownClimber(round);
      if (!own) return { sign: null, call: null };
      if (own.time !== null) return { sign: { icon: 'flag', text: exactClock(own.time), label: `Je bent binnen in ${exactClock(own.time)}`, look: 'good' }, call: null };
      return {
        sign: { icon: 'flag', text: checkpointsText(own).replace(' van ', '/'), label: `Controlepunt ${checkpointsText(own)}` },
        call: own.fallen ? { icon: 'turn', text: 'Gevallen!', label: `Gevallen! ${backText(own)}` }
          : round.lastCall ? { icon: 'wait', text: `Nog ${round.timeLeft}`, label: `De eerste is binnen: nog ${round.timeLeft} seconden` } : null,
      };
    }
    case 'hide': {
      const { phase, seeker, hidden, caught, outside } = round;
      const seeks = seeker === selfId;
      return {
        sign: phase === 'hiding' ? { icon: 'home', text: 'Verstop je', label: isSpectator(round) ? 'De anderen verstoppen zich nu' : 'Ren het huis in en verstop je' }
          : { icon: 'hidden', text: `nog ${hidden}`, label: `${seeks ? 'Jij zoekt. ' : ''}Nog ${hidden} van ${hidden + caught} verstopt` },
        call: outside === null ? null : { icon: 'home', text: `Naar binnen! ${outside}`, label: `Terug naar binnen! Nog ${outside}` },
      };
    }
    // De harten, en bij Impostor Finder alleen de tijd, zeggen hier genoeg.
    default: return { sign: null, call: null };
  }
}

/** Zoveel harten heb je nog, als tekst voor de schermlezer. */
export const heartsLabel = (hearts: number) => `Jouw harten: ${hearts} van ${HEARTS}`;
