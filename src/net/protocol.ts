import { roundMaps } from '../maps/rounds';
import { parseBall, type BallMessage } from './ball';
import { DEFAULT_ANIMAL, isAnimalKind, type AnimalKind } from '../sim/animals';
import { isEmote } from '../sim/emotes';
import { HEARTS, type FreeForAllInfo } from '../sim/freeForAll';
import type { HideInfo, HideResult } from '../sim/hide';
import type { ImpostorInfo } from '../sim/impostor';
import { COUNT_TIME, LIGHT_TIME, TRACK, type Light, type LightInfo, type RunnerState } from '../sim/light';
import type { LobbyPlayer, LobbyState, Phase } from '../sim/lobby';
import { isGameMode, type RoundInfo } from '../sim/modes';
import { PARKOUR_COUNT, PARKOUR_LAST, PARKOUR_TIME, type ParkourInfo } from '../sim/parkour';
import type { PetrykInfo } from '../sim/petryk';
import { HEAD_LIMIT, type PigeonInput, type PigeonState } from '../sim/pigeon';
import { BACK_TIME, LAPS, LAST_CALL, MAX_THINGS, RACE_COUNT, RACE_TIME, type RaceInfo } from '../sim/race';
import { LONGEST_FLIGHT, SPRAY_TIME, type HoseInfo } from '../sim/hose';
import type { CarState } from '../sim/raceCar';
import { pickupsOf } from '../sim/raceCourse';
import { THING_TIME, isRaceItem, isThing } from '../sim/raceItems';
import { CARS, CAR_COLORS } from '../sim/cars';
import type { RoundBasics, RoundPhase } from '../sim/round';
import { FULL, type Stamina } from '../sim/stamina';
import { IMPOSTOR_LIMIT, LONG, PLACE_POINTS, PODIUM_TIME, SHORT, isSelection, type TournamentInfo, type TournamentPhase } from '../sim/tournament';
import { HEAD_START, TAG_BACK_WAIT, TAG_TIME, type TagInfo } from '../sim/tag';
import { isWeather } from '../sim/weather';
import { WET_TIME } from '../sim/wet';
import { parseBounce, parseHighJump, type HighJump } from '../sim/trampoline';

/** Verhoog dit getal als berichten, spelregels of botsingen veranderen. Verschillende versies kunnen niet samen spelen. */
export const PROTOCOL_VERSION = 43;

/**
 * Redenen die de host kan geven om je niet (meer) toe te laten. Bij `host-gone` sluit of ververst hij de
 * pagina en kan hij zo terug zijn, bij `host-stopped` gaat hij zelf naar een andere tuin.
 */
export const HOST_REASONS = ['version', 'full', 'host-away', 'host-gone', 'host-stopped', 'replaced', 'removed', 'not-open'] as const;
export type HostReason = (typeof HOST_REASONS)[number];

export type ClientMessage =
  /** Vraagt alleen hoe het gaat, zie `GardenStatus`. Dit blijft in elke versie hetzelfde. */
  | { type: 'ask' }
  /**
   * `key` is een willekeurig kenmerk van het tabblad, om iemand te herkennen die terugkomt. `open` zegt dat je
   * de tuin van de lijst met open tuinen hebt. Zette iemand er een besloten tuin op, dan kom je er zo niet in.
   */
  | { type: 'join'; v: number; name: string; animal: AnimalKind; key: string; open: boolean }
  | { type: 'input'; seq: number; input: PigeonInput }
  | { type: 'ready'; ready: boolean }
  | { type: 'name'; name: string }
  | { type: 'animal'; animal: AnimalKind };

export type HostMessage =
  /** `keep` zegt of de code van deze tuin ook de volgende keer nog werkt. */
  | { type: 'welcome'; id: number; keep: boolean }
  | { type: 'lobby'; lobby: LobbyState }
  /** Persoonlijk: elke speler hoort alleen welk dier hij zelf is. */
  | { type: 'round'; round: RoundInfo }
  /** De stand van het toernooi. Voor iedereen hetzelfde. */
  | { type: 'tournament'; tournament: TournamentInfo }
  /** De hoogste sprong op de hangmat in deze tuin. Alleen als die verandert, en voor wie nieuw binnenkomt. */
  | { type: 'highest'; highest: HighJump }
  /**
   * `ack` is het laatste invoernummer van de ontvanger dat de host verwerkt heeft. `stamina` is alleen
   * die van de ontvanger zelf: hoe moe een ander is, zou verraden wie een speler is.
   */
  | { type: 'positions'; ack: number; stamina: Stamina | null; pigeons: PigeonEntry[] }
  /** De voetbal in de lobbytuin. Alleen als er iets aan verandert, en altijd vlak voor `positions`: `ack` telt dus ook hier. */
  | { type: 'ball'; ball: BallMessage }
  /** De tuinslang gaat aan of eerder dicht. Dat hij vanzelf stopt, weet iedereen al. */
  | { type: 'hose'; hose: HoseInfo }
  | { type: 'error'; reason: HostReason };

/** Wat er in een ronde nog meer aan een dier te zien is. */
export interface Condition {
  attacks: number;
  angry: boolean;
  dead: boolean;
}

export const FINE: Condition = { attacks: 0, angry: false, dead: false };

export interface PigeonEntry extends Omit<PigeonState, 'stamina'>, Condition {
  id: number;
}

/**
 * Een dier zoals het over de lijn gaat, in de volgorde van `packPigeon`. De host stuurt er vijftien, vijftien keer per seconde en
 * naar elke gast. Zonder namen erbij en met hele getallen scheelt dat twee derde.
 */
export type PackedPigeon = readonly [id: number, ...rest: unknown[]];
/** Wat de host verstuurt. `parseHostMessage` maakt er bij de gast een `HostMessage` van. */
export type SentMessage = Exclude<HostMessage, { type: 'positions' }> | (Omit<Extract<HostMessage, { type: 'positions' }>, 'pigeons'> & { pigeons: readonly PackedPigeon[] });

// Berichten komen van een andere computer. Daarom controleren we alles voordat we het gebruiken.

type Data = Record<string, unknown>;
const isObject = (value: unknown): value is Data => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const isShortText = (value: unknown): value is string => typeof value === 'string' && value.length <= 200;
const isOneOf = <T extends string>(options: readonly T[], value: unknown): value is T =>
  options.includes(value as T);

export function parseClientMessage(data: unknown): ClientMessage | null {
  if (!isObject(data)) return null;
  switch (data.type) {
    case 'ask':
      return { type: 'ask' };
    case 'join':
      if (!isNumber(data.v) || !isShortText(data.name)) return null;
      // Een andere versie kent misschien andere dieren. Die krijgt gewoon te horen dat de versie niet klopt.
      return {
        type: 'join', v: data.v, name: data.name, animal: isAnimalKind(data.animal) ? data.animal : DEFAULT_ANIMAL,
        key: isShortText(data.key) ? data.key : '', open: data.open === true,
      };
    case 'input': {
      const { seq, input } = data;
      if (!isCount(seq) || !isObject(input)) return null;
      const { moveX, moveZ, yaw, peck, jump, sprint, emote, light } = input;
      if (!isNumber(moveX) || !isNumber(moveZ) || !isNumber(yaw)) return null;
      if (typeof peck !== 'boolean' || typeof jump !== 'boolean' || typeof sprint !== 'boolean') return null;
      if (Math.abs(moveX) > 1 || Math.abs(moveZ) > 1) return null;
      if (emote !== undefined && !isEmote(emote)) return null;
      if (light !== undefined && !isCount(light)) return null;
      return { type: 'input', seq, input: { moveX, moveZ, yaw, peck, jump, sprint, ...(emote && { emote }), ...(light !== undefined && { light }) } };
    }
    case 'ready':
      return typeof data.ready === 'boolean' ? { type: 'ready', ready: data.ready } : null;
    case 'name':
      return isShortText(data.name) ? { type: 'name', name: data.name } : null;
    case 'animal':
      return isAnimalKind(data.animal) ? { type: 'animal', animal: data.animal } : null;
    default:
      return null;
  }
}

export function parseHostMessage(data: unknown): HostMessage | null {
  if (!isObject(data)) return null;
  switch (data.type) {
    case 'welcome':
      return isCount(data.id) ? { type: 'welcome', id: data.id, keep: data.keep === true } : null;
    case 'lobby': {
      const lobby = parseLobby(data.lobby);
      return lobby && { type: 'lobby', lobby };
    }
    case 'round': {
      const round = parseRound(data.round);
      return round && { type: 'round', round };
    }
    case 'tournament': {
      const tournament = parseTournament(data.tournament);
      return tournament && { type: 'tournament', tournament };
    }
    case 'highest': {
      const highest = parseHighJump(data.highest);
      return highest && { type: 'highest', highest };
    }
    case 'positions': {
      if (!isCount(data.ack) || !Array.isArray(data.pigeons) || data.pigeons.length > 200) return null;
      const stamina = parseStamina(data.stamina);
      const pigeons = data.pigeons.map(parsePigeon);
      return stamina !== undefined && pigeons.every((p) => p !== null) ? { type: 'positions', ack: data.ack, stamina, pigeons } : null;
    }
    case 'ball': {
      const ball = parseBall(data.ball);
      return ball && { type: 'ball', ball };
    }
    case 'hose': {
      const hose = parseHose(data.hose);
      return hose && { type: 'hose', hose };
    }
    case 'error':
      return isOneOf(HOST_REASONS, data.reason) ? { type: 'error', reason: data.reason } : null;
    default:
      return null;
  }
}

function parseHose(data: unknown): HoseInfo | null {
  if (!isObject(data)) return null;
  const { seed, time, until } = data;
  if (!isCount(seed) || seed >= 2 ** 31 || !isNumber(until) || until < 0 || until > SPRAY_TIME) return null;
  return isNumber(time) && time >= 0 && time <= until + LONGEST_FLIGHT + 0.1 ? { seed, time, until } : null;
}

function parseLobby(data: unknown): LobbyState | null {
  if (!isObject(data) || !isCount(data.hostId) || !isCount(data.countdown)) return null;
  if (!isOneOf<Phase>(['garden', 'countdown', 'started'], data.phase) || !isGameMode(data.mode)) return null;
  if (data.tournament !== null && !isSelection(data.tournament)) return null;
  if (!isWeather(data.weather) || (data.wearer !== null && !isCount(data.wearer))) return null;
  if (!Array.isArray(data.players) || data.players.length > 50) return null;
  const players: LobbyPlayer[] = [];
  for (const player of data.players as unknown[]) {
    if (!isObject(player) || !isCount(player.id) || !isShortText(player.name) || typeof player.ready !== 'boolean' || typeof player.watching !== 'boolean') return null;
    if (!isAnimalKind(player.animal)) return null;
    players.push({ id: player.id, name: player.name, ready: player.ready, animal: player.animal, watching: player.watching });
  }
  return { hostId: data.hostId, countdown: data.countdown, phase: data.phase, mode: data.mode, tournament: data.tournament, players, weather: data.weather, wearer: data.wearer };
}

function parseTournament(data: unknown): TournamentInfo | null {
  if (!isObject(data) || !isOneOf<TournamentPhase>(['playing', 'result', 'standings', 'podium'], data.phase)) return null;
  const { phase, size, game, left, next, scores } = data;
  if ((size !== SHORT && size !== LONG) || !isCount(game) || game < 1 || game > size || !isCount(left) || left > PODIUM_TIME) return null;
  // Alleen bij de tussenstand hoor je wat er volgt, en na het laatste spel volgt er niets.
  if (phase === 'standings' ? !isGameMode(next) || game === size : next !== null) return null;
  if (!Array.isArray(scores) || scores.length > 50) return null;
  const parsed: TournamentInfo = { phase, size, game, left, next: isGameMode(next) ? next : null, scores: [] };
  for (const score of scores as unknown[]) {
    if (!isObject(score)) return null;
    const { player, points, gained, wins, place, moved } = score;
    if (!isCount(player) || !isCount(points) || points > size * PLACE_POINTS[0] || !isCount(gained) || gained > PLACE_POINTS[0]) return null;
    if (!isCount(wins) || wins > size || !isCount(place) || place < 1 || place > scores.length) return null;
    if (!Number.isSafeInteger(moved) || Math.abs(moved as number) > 50) return null;
    parsed.scores.push({ player, points, gained, wins, place, moved: moved as number });
  }
  return parsed;
}

const isList = (value: unknown): value is unknown[] => Array.isArray(value) && value.length <= 200;

function parseRound(data: unknown): RoundInfo | null {
  if (!isObject(data) || !isCount(data.bodyId) || !isList(data.animals)) return null;
  if (!isOneOf<RoundPhase>(['shed', 'leaving', 'hiding', 'counting', 'playing', 'over'], data.phase)) return null;
  const basics: RoundBasics = { phase: data.phase, bodyId: data.bodyId, animals: [] };
  for (const animal of data.animals) {
    if (!isObject(animal) || !isCount(animal.id) || !isAnimalKind(animal.kind)) return null;
    basics.animals.push({ id: animal.id, kind: animal.kind });
  }
  if (data.mode === 'impostor') return parseImpostor(data, basics);
  if (data.mode === 'petryk') return parsePetryk(data, basics);
  if (data.mode === 'ffa') return parseFreeForAll(data, basics);
  if (data.mode === 'tag') return parseTag(data, basics);
  if (data.mode === 'light') return parseLight(data, basics);
  if (data.mode === 'race') return parseRace(data, basics);
  if (data.mode === 'parkour') return parseParkour(data, basics);
  return data.mode === 'hide' ? parseHide(data, basics) : null;
}

function parseImpostor({ out, winner, timeLeft, reveal }: Data, basics: RoundBasics): RoundInfo | null {
  if (timeLeft !== null && (!isCount(timeLeft) || timeLeft > IMPOSTOR_LIMIT)) return null;
  if (winner !== null && !isCount(winner)) return null;
  if (!isList(out) || !isList(reveal) || !out.every(isCount)) return null;
  const parsed: ImpostorInfo = { mode: 'impostor', ...basics, out, winner, timeLeft, reveal: [] };
  for (const entry of reveal) {
    if (!isObject(entry) || !isCount(entry.player) || !isCount(entry.body)) return null;
    parsed.reveal.push({ player: entry.player, body: entry.body });
  }
  return parsed;
}

function parsePetryk({ timeLeft, scores, holder, leaf, callLeft, child, leaving, walk, solid, winners }: Data, basics: RoundBasics): RoundInfo | null {
  if (!isCount(timeLeft) || !isCount(callLeft) || (holder !== null && !isCount(holder))) return null;
  if (!isList(scores) || !isList(winners) || !winners.every(isCount)) return null;
  // Een plek die deze tuin niet heeft, zou het spel laten vastlopen.
  const { places } = roundMaps.petryk.petryk;
  if (!isCount(child) || child >= places.length || typeof leaving !== 'boolean' || typeof solid !== 'boolean') return null;
  const parsed: PetrykInfo = { mode: 'petryk', ...basics, timeLeft, scores: [], holder, leaf: null, callLeft, child, leaving, walk: null, solid, winners };
  if (walk !== null) {
    if (!isObject(walk) || !isCount(walk.from) || walk.from >= places.length || walk.from === child || !isNumber(walk.time) || walk.time < 0) return null;
    parsed.walk = { from: walk.from, time: walk.time };
  }
  if (leaf !== null) {
    if (!isObject(leaf) || !isNumber(leaf.x) || !isNumber(leaf.y) || !isNumber(leaf.z)) return null;
    parsed.leaf = { x: leaf.x, y: leaf.y, z: leaf.z };
  }
  for (const score of scores) {
    if (!isObject(score) || !isCount(score.player) || !isCount(score.body) || !isCount(score.points) || !isCount(score.visits)) return null;
    parsed.scores.push({ player: score.player, body: score.body, points: score.points, visits: score.visits });
  }
  return parsed;
}

function parseFreeForAll({ timeLeft, arrows, fighters, winners }: Data, basics: RoundBasics): RoundInfo | null {
  if (!isCount(timeLeft) || typeof arrows !== 'boolean') return null;
  if (!isList(fighters) || !isList(winners) || !winners.every(isCount)) return null;
  const parsed: FreeForAllInfo = { mode: 'ffa', ...basics, timeLeft, arrows, fighters: [], winners };
  for (const fighter of fighters) {
    if (!isObject(fighter) || !isCount(fighter.body) || !isCount(fighter.hearts) || fighter.hearts > HEARTS || !isCount(fighter.hits)) return null;
    if (fighter.player !== null && !isCount(fighter.player)) return null;
    parsed.fighters.push({ body: fighter.body, player: fighter.player, hearts: fighter.hearts, hits: fighter.hits });
  }
  return parsed;
}

function parseTag({ timeLeft, tagger, headStart, wait, safe, scores, winners }: Data, basics: RoundBasics): RoundInfo | null {
  if (!isCount(timeLeft) || timeLeft > TAG_TIME || !isCount(headStart) || headStart > HEAD_START || !isCount(wait) || wait > TAG_BACK_WAIT) return null;
  if ((tagger !== null && !isCount(tagger)) || (safe !== null && !isCount(safe))) return null;
  if (!isList(scores) || !isList(winners) || !winners.every(isCount)) return null;
  const parsed: TagInfo = { mode: 'tag', ...basics, timeLeft, tagger, headStart, wait, safe, scores: [], winners };
  for (const score of scores) {
    if (!isObject(score) || !isCount(score.player) || !isCount(score.body) || !isCount(score.seconds) || score.seconds > TAG_TIME) return null;
    parsed.scores.push({ player: score.player, body: score.body, seconds: score.seconds });
  }
  return parsed;
}

function parseLight({ countdown, timeLeft, light, changes, runners, winner }: Data, basics: RoundBasics): RoundInfo | null {
  if (!isOneOf<RoundPhase>(['counting', 'playing', 'over'], basics.phase)) return null;
  if (!isCount(countdown) || countdown > COUNT_TIME || !isCount(timeLeft) || timeLeft > LIGHT_TIME || !isCount(changes)) return null;
  if (!isOneOf<Light>(['green', 'red'], light) || (winner !== null && !isCount(winner)) || !isList(runners)) return null;
  const parsed: LightInfo = { mode: 'light', ...basics, countdown, timeLeft, light, changes, runners: [], winner };
  for (const runner of runners) {
    if (!isObject(runner) || !isCount(runner.body) || (runner.player !== null && !isCount(runner.player))) return null;
    if (!isOneOf<RunnerState>(['running', 'safe', 'out'], runner.state) || !isNumber(runner.left) || runner.left < 0 || runner.left > TRACK) return null;
    parsed.runners.push({ body: runner.body, player: runner.player, state: runner.state, left: runner.left });
  }
  return parsed;
}

function parseRace({ countdown, timeLeft, racers, things, taken, back, winner }: Data, basics: RoundBasics): RoundInfo | null {
  if (!isOneOf<RoundPhase>(['counting', 'playing', 'over'], basics.phase)) return null;
  if (!isCount(countdown) || countdown > RACE_COUNT || (timeLeft !== null && (!isCount(timeLeft) || timeLeft > LAST_CALL))) return null;
  if ((back !== null && (!isCount(back) || back > BACK_TIME)) || (winner !== null && !isCount(winner))) return null;
  if (!isList(racers) || !isList(things) || things.length > MAX_THINGS || !isList(taken)) return null;
  const pickups = pickupsOf(roundMaps.race.track).length;
  if (!taken.every((one): one is number => isCount(one) && one < pickups)) return null;
  const parsed: RaceInfo = { mode: 'race', ...basics, countdown, timeLeft, racers: [], things: [], taken, back, winner };
  for (const racer of racers) {
    if (!isObject(racer) || !isCount(racer.body) || (racer.player !== null && !isCount(racer.player))) return null;
    const { body, player, color, lap, time, left } = racer;
    const car = CARS.find(({ kind }) => kind === racer.car)?.kind;
    if (!car || !isCount(color) || color >= CAR_COLORS.length || !isCount(lap) || lap < 1 || lap > LAPS || !isCount(left)) return null;
    if (time !== null && (!isCount(time) || time > (RACE_TIME + 1) * 10)) return null;
    parsed.racers.push({ body, player: player as number | null, car, color, lap, time, left });
  }
  for (const thing of things) {
    if (!isObject(thing)) return null;
    const { id, kind, owner, x, z, yaw, age, short, from, aside } = thing;
    if (!isCount(id) || !isThing(kind) || !isCount(owner) || !isNumber(x) || !isNumber(z) || !isNumber(yaw) || typeof short !== 'boolean') return null;
    if (!isNumber(age) || age < 0 || age > THING_TIME[kind] || !isNumber(from) || !isNumber(aside)) return null;
    parsed.things.push({ id, kind, owner, x, z, yaw, age, short, from, aside });
  }
  return parsed;
}

/** Zoveel seconden duurt niets aan een auto. */
const LONGEST = 60;

/** Undefined bij onzin. */
function parseCar(data: unknown): CarState | undefined {
  if (!isList(data) || data.length !== 8) return undefined;
  const [item, hit] = data;
  const [steer, accu, laken, pot, hitLeft, safe] = data.slice(2).map(unfold);
  const isTime = (value: unknown): value is number => isNumber(value) && value >= 0 && value <= LONGEST;
  if ((item !== null && !isRaceItem(item)) || (hit !== null && !isThing(hit)) || !isNumber(steer) || Math.abs(steer) > 1) return undefined;
  if (!isTime(accu) || !isTime(laken) || !isTime(pot) || !isTime(hitLeft) || !isTime(safe)) return undefined;
  return { item, steer, accu, laken, pot, hit, hitLeft, safe };
}

function parseParkour({ countdown, time, timeLeft, lastCall, climbers }: Data, basics: RoundBasics): RoundInfo | null {
  if (!isOneOf<RoundPhase>(['counting', 'playing', 'over'], basics.phase) || typeof lastCall !== 'boolean') return null;
  if (!isCount(countdown) || countdown > PARKOUR_COUNT || !isCount(time) || time > PARKOUR_TIME) return null;
  if (!isCount(timeLeft) || timeLeft > (lastCall ? PARKOUR_LAST : PARKOUR_TIME) || !isList(climbers)) return null;
  const parsed: ParkourInfo = { mode: 'parkour', ...basics, countdown, time, timeLeft, lastCall, climbers: [] };
  const finish = roundMaps.parkour.course.checkpoints.length + 1;
  for (const climber of climbers) {
    if (!isObject(climber)) return null;
    const { player, body, had, time: own, fallen } = climber;
    if (!isCount(player) || !isCount(body) || !isCount(had) || had > finish || typeof fallen !== 'boolean') return null;
    // Een tijd heb je precies dan als je binnen bent.
    if (had === finish ? !isCount(own) || own > PARKOUR_TIME * 10 : own !== null) return null;
    parsed.climbers.push({ player, body, had, time: own as number | null, fallen });
  }
  return parsed;
}

/** Null is een geldig antwoord: onbeperkt rennen. Bij onzin komt er undefined uit. */
function parseStamina(data: unknown): Stamina | null | undefined {
  if (data === null) return null;
  if (!isObject(data) || !isCount(data.left) || data.left > FULL) return undefined;
  if (typeof data.tired !== 'boolean' || !isNumber(data.runTime) || data.runTime <= 0) return undefined;
  if (!isNumber(data.refillPace) || data.refillPace <= 0) return undefined;
  return { left: data.left, tired: data.tired, runTime: data.runTime, refillPace: data.refillPace };
}

function parseHide({ seeker, timeLeft, found, caught, hidden, outside, placed, names, result }: Data, basics: RoundBasics): RoundInfo | null {
  if (!isCount(seeker) || !isCount(timeLeft) || !isCount(caught) || !isCount(hidden) || typeof placed !== 'boolean') return null;
  if (outside !== null && !isCount(outside)) return null;
  if (result !== null && !isOneOf<HideResult>(['found', 'time', 'left'], result)) return null;
  if (!isList(found) || !found.every(isCount) || !isList(names)) return null;
  const parsed: HideInfo = { mode: 'hide', ...basics, seeker, timeLeft, found, caught, hidden, outside, placed, names: [], result };
  for (const entry of names) {
    if (!isObject(entry) || !isCount(entry.player) || !isCount(entry.body)) return null;
    parsed.names.push({ player: entry.player, body: entry.body });
  }
  return parsed;
}

/** Kleiner verschil dan een tiende millimeter gaat niet over de lijn, en een heel getal is korter dan een met een komma. */
const FINEST = 1e4;
const fold = (value: number): number => Math.round(value * FINEST);
/** Terug naar het echte getal. NaN bij onzin, en dat keurt elke controle af. */
const unfold = (value: unknown): number => (Number.isSafeInteger(value) ? (value as number) / FINEST : NaN);

/** Wat er verder nog aan een dier te zien kan zijn. In een ronde heeft iedereen hetzelfde: alleen in een race een auto. */
interface PackedExtra { car?: readonly unknown[]; bounce?: PigeonState['bounce']; wet?: number }

function parsePigeon(data: unknown): PigeonEntry | null {
  if (!isList(data) || (data.length !== 18 && data.length !== 19)) return null;
  const [id, marks, pecks, life, attacks, emotes, emote] = data;
  const [x, z, y, yaw, head, vx, vz, vy, peckLeft, slowLeft, emoteTime] = data.slice(7, 18).map(unfold);
  const extra = data.length === 19 ? data[18] : {};
  if (!isCount(id) || !isCount(pecks) || !isCount(life) || !isCount(attacks) || !isCount(marks) || marks > 7) return null;
  if (!isNumber(x) || !isNumber(z) || !isNumber(y) || !isNumber(yaw) || !isNumber(vx) || !isNumber(vz) || !isNumber(vy)) return null;
  if (!isNumber(peckLeft) || !isNumber(slowLeft) || !isObject(extra)) return null;
  if (!isCount(emotes) || (emote !== 0 && !isEmote(emote)) || !isNumber(emoteTime) || emoteTime < 0) return null;
  // Verder draait geen enkel dier zijn kop.
  if (!isNumber(head) || Math.abs(head) > HEAD_LIMIT) return null;
  const wet = extra.wet === undefined ? undefined : unfold(extra.wet);
  if (wet !== undefined && (!isNumber(wet) || wet <= 0 || wet > WET_TIME)) return null;
  const car = extra.car === undefined ? undefined : parseCar(extra.car);
  if (extra.car !== undefined && !car) return null;
  const bounce = extra.bounce === undefined ? undefined : parseBounce(extra.bounce);
  if (extra.bounce !== undefined && !bounce) return null;
  return {
    id, x, z, y, yaw, head, vx, vz, vy, peckLeft, pecks, slowLeft, life, carries: (marks & 1) > 0, attacks, angry: (marks & 2) > 0, dead: (marks & 4) > 0, emotes, emote, emoteTime,
    ...(car && { car }), ...(bounce && { bounce }), ...(wet !== undefined && { wet }),
  };
}

/** Een dier voor over de lijn. `parsePigeon` leest dezelfde volgorde. */
export function packPigeon(id: number, state: PigeonState, { attacks, angry, dead }: Condition = FINE): PackedPigeon {
  const { x, z, y, yaw, head, vx, vz, vy, peckLeft, pecks, slowLeft, life, carries, emotes, emote, emoteTime, car, bounce } = state;
  const wet = fold(state.wet ?? 0);
  const extra: PackedExtra = { ...(car && { car: packCar(car) }), ...(bounce && { bounce }), ...(wet > 0 && { wet }) };
  return [
    id, Number(carries) + 2 * Number(angry) + 4 * Number(dead), pecks, life, attacks, emotes, emote,
    ...[x, z, y, yaw, head, vx, vz, vy, peckLeft, slowLeft, emoteTime].map(fold),
    ...(car || bounce || wet > 0 ? [extra] : []),
  ];
}

const packCar = ({ item, hit, steer, accu, laken, pot, hitLeft, safe }: CarState) => [item, hit, ...[steer, accu, laken, pot, hitLeft, safe].map(fold)];
