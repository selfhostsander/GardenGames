import { afterEach, describe, expect, it, vi } from 'vitest';
import { garden } from '../src/maps/garden';
import { orchard } from '../src/maps/orchard';
import { GuestRoom } from '../src/net/guestRoom';
import { HostRoom } from '../src/net/hostRoom';
import { PROTOCOL_VERSION, parseHostMessage } from '../src/net/protocol';
import type { FreeForAllInfo } from '../src/sim/freeForAll';
import type { HideInfo } from '../src/sim/hide';
import type { LightInfo, RunnerState } from '../src/sim/light';
import { ImpostorRound, type ImpostorInfo } from '../src/sim/impostor';
import { Lobby, needsPlayers } from '../src/sim/lobby';
import { MODES, type GameMode, type RoundGame, type RoundInfo } from '../src/sim/modes';
import type { PetrykInfo } from '../src/sim/petryk';
import { NO_INPUT, STEP, type PigeonInput } from '../src/sim/pigeon';
import { LEAVE_TIME, NO_BODY, SHED_TIME, type RoundBasics } from '../src/sim/round';
import type { TagInfo } from '../src/sim/tag';
import {
  ALL_GAMES, IMPOSTOR_LIMIT, LONG, PODIUM_TIME, RESULT_TIME, SHORT, STANDINGS_TIME, Tournament, gamePoints, isSelection, mustChoose, pickGames, pointsFor,
} from '../src/sim/tournament';
import { line, type Side } from './line';
import { seeded } from './seeded';

afterEach(() => vi.restoreAllMocks());

const asObject = (points: Map<number, number>) => Object.fromEntries(points);
const basics: RoundBasics = { phase: 'over', bodyId: 1000, animals: [] };

describe('punten', () => {
  it('geeft 5, 3, 2 en daarna 1', () => {
    expect(asObject(pointsFor([[4], [2], [1], [3], [0]]))).toEqual({ 4: 5, 2: 3, 1: 2, 3: 1, 0: 1 });
  });

  it('geeft bij een gelijke plaats iedereen de punten daarvan, en schuift de rest op', () => {
    expect(asObject(pointsFor([[0, 1], [2], [3]]))).toEqual({ 0: 5, 1: 5, 2: 2, 3: 1 });
    expect(asObject(pointsFor([[0], [1, 2], [3]]))).toEqual({ 0: 5, 1: 3, 2: 3, 3: 1 });
    expect(asObject(pointsFor([[0, 1, 2], [3]]))).toEqual({ 0: 5, 1: 5, 2: 5, 3: 1 });
    expect(asObject(pointsFor([]))).toEqual({});
  });
});

describe('elk spel naar punten', () => {
  const tag = (seconds: number[]): TagInfo => ({
    mode: 'tag', ...basics, timeLeft: 0, tagger: 0, headStart: 0, wait: 0, safe: null, winners: [],
    scores: seconds.map((time, player) => ({ player, body: 1000 + player, seconds: time })).sort((a, b) => a.seconds - b.seconds),
  });
  const petryk = (points: number[]): PetrykInfo => ({
    mode: 'petryk', ...basics, timeLeft: 0, holder: null, leaf: null, callLeft: 0, child: 0, leaving: false, walk: null, solid: true, winners: [],
    scores: points.map((count, player) => ({ player, body: 1000 + player, points: count, visits: 0 })),
  });
  const ffa = (fighters: [player: number | null, hearts: number, hits: number][]): FreeForAllInfo => ({
    mode: 'ffa', ...basics, timeLeft: 0, arrows: true, winners: [], fighters: fighters.map(([player, hearts, hits], i) => ({ body: 1000 + i, player, hearts, hits })),
  });
  const impostor = (out: number[]): ImpostorInfo => ({ mode: 'impostor', ...basics, out, winner: null, timeLeft: 0, reveal: [] });
  const hide = (result: HideInfo['result'], found: number[]): HideInfo => ({
    mode: 'hide', ...basics, seeker: 0, timeLeft: 0, found, caught: found.length, hidden: 0, outside: null, placed: false, names: [], result,
  });
  const points = (round: RoundInfo, players = [0, 1, 2, 3]) => asObject(gamePoints(round, players));

  it('Tikkertje: het kortst tikker', () => {
    expect(points(tag([60, 10, 60, 50]))).toEqual({ 1: 5, 3: 3, 0: 2, 2: 2 });
  });

  it('Petryk: de meeste punten, ook als niemand er een heeft', () => {
    expect(points(petryk([4, 30, 0, 12]))).toEqual({ 1: 5, 3: 3, 0: 2, 2: 1 });
    expect(points(petryk([0, 0, 0, 0]))).toEqual({ 0: 5, 1: 5, 2: 5, 3: 5 });
  });

  it('Free for All: het langst over, dan harten en treffers, en AI-dieren tellen niet mee', () => {
    expect(points(ffa([[null, 3, 9], [2, 2, 4], [0, 2, 1], [null, 1, 0], [3, 0, 7], [1, 0, 8]]))).toEqual({ 2: 5, 0: 3, 3: 2, 1: 1 });
    expect(points(ffa([[2, 2, 4], [null, 2, 4], [0, 2, 4], [3, 0, 7], [1, 0, 7]]))).toEqual({ 2: 5, 0: 5, 3: 2, 1: 1 });
    // De AI-dieren winnen: de spelers staan dan nog steeds op volgorde.
    expect(points(ffa([[null, 3, 0], [1, 0, 0], [3, 0, 0], [0, 0, 0], [2, 0, 0]]))).toEqual({ 1: 5, 3: 3, 0: 2, 2: 1 });
  });

  it('Impostor Finder: wie nog leeft, deelt de 1e plaats', () => {
    expect(points(impostor([2, 0, 3]))).toEqual({ 1: 5, 3: 3, 0: 2, 2: 1 });
    expect(points(impostor([2]))).toEqual({ 0: 5, 1: 5, 3: 5, 2: 1 });
  });

  it('Hide & seek: het laatst gevonden, met de zoeker ernaast', () => {
    expect(points(hide('time', [2]))).toEqual({ 0: 1, 1: 5, 3: 5, 2: 2 });
    expect(points(hide('found', [2, 3, 1]))).toEqual({ 0: 5, 1: 5, 3: 3, 2: 2 });
    expect(points(hide('time', [1, 2, 3, 4, 5]), [0, 1, 2, 3, 4, 5, 6])[0]).toBe(3);
    expect(points(hide('time', []))[0]).toBe(0);
  });

  it('Hide & seek: is de zoeker weg, dan telt wie er nog niet gevonden was', () => {
    expect(points(hide('left', [2]), [1, 2, 3])).toEqual({ 1: 5, 3: 5, 2: 2 });
  });

  it('Red light, green light: eerst de volgorde over de finish, daarna wie het verst kwam', () => {
    const light = (runners: [player: number | null, state: RunnerState, left: number][]): LightInfo => ({
      mode: 'light', ...basics, countdown: 0, timeLeft: 0, light: 'red', changes: 9, winner: null, runners: runners.map(([player, state, left], i) => ({ body: 1000 + i, player, state, left })),
    });
    // Een AI-dier ertussen telt niet mee. Op dezelfde afstand deel je een plaats.
    expect(points(light([[2, 'safe', 0], [null, 'safe', 0], [0, 'safe', 0], [3, 'out', 12.4], [1, 'out', 30]]))).toEqual({ 2: 5, 0: 3, 3: 2, 1: 1 });
    expect(points(light([[null, 'safe', 0], [0, 'out', 12.4], [3, 'out', 12.4], [2, 'out', 20], [1, 'out', 60]]))).toEqual({ 0: 5, 3: 5, 2: 2, 1: 1 });
    expect(points(light([[2, 'safe', 0], [3, 'out', 3], [1, 'out', 9]]), [1, 3])).toEqual({ 3: 5, 1: 3 });
  });

  it('telt wie weg is niet meer mee', () => {
    expect(points(impostor([2, 0, 3]), [0, 1, 2])).toEqual({ 1: 5, 0: 3, 2: 2 });
    expect(points(tag([60, 10, 60, 50]), [0, 3])).toEqual({ 3: 5, 0: 3 });
  });
});

/** Een lang toernooi, met het nieuwste spel erbij. */
const FIVE = ALL_GAMES.filter((mode) => mode !== 'petryk' && mode !== 'hide' && mode !== 'race');

describe('spellen kiezen', () => {
  const [a, b, c, d, e] = ALL_GAMES as [GameMode, GameMode, GameMode, GameMode, GameMode];

  it('wil bij kort er precies 3', () => {
    expect(mustChoose(SHORT)).toBe(true);
    expect(pickGames(SHORT, [])).toBeNull();
    expect(pickGames(SHORT, [a, b])).toBeNull();
    expect(pickGames(SHORT, [e, a, c])).toEqual([a, c, e]);
    expect(pickGames(SHORT, [a, b, c, d])).toBeNull();
  });

  it('neemt ze allemaal als er precies genoeg zijn, wat je ook koos', () => {
    const five = ALL_GAMES.slice(0, LONG);
    expect(mustChoose(LONG, five)).toBe(false);
    expect(pickGames(LONG, [], five)).toEqual(five);
    expect(pickGames(LONG, [a], five)).toEqual(five);
  });

  it('wil ook bij lang er precies 5, nu er meer spellen zijn', () => {
    expect(MODES.length).toBeGreaterThan(LONG);
    expect(mustChoose(LONG)).toBe(true);
    expect(pickGames(LONG, [])).toBeNull();
    expect(pickGames(LONG, [a, b, c, d])).toBeNull();
    expect(pickGames(LONG, ALL_GAMES)).toBeNull();
    expect(pickGames(LONG, ['light', e, a, c, b])).toEqual([a, b, c, e, 'light']);
  });

  it('neemt alleen een echte keuze aan', () => {
    expect(isSelection([a, b, c])).toBe(true);
    for (const wrong of [null, [], [a, b], [a, b, c, d], [a, a, b], [a, b, 'schaken'], 'abc']) expect(isSelection(wrong)).toBe(false);
  });
});

describe('toernooi in de lobby', () => {
  it('gaat aan en uit, en iedereen moet dan opnieuw klaar zijn', () => {
    const lobby = new Lobby(0, 'Thomas');
    lobby.add(1, 'Sander');
    lobby.setReady(1, true);
    lobby.setTournament(['tag', 'hide', 'ffa']);
    expect(lobby.state()).toMatchObject({ tournament: ['tag', 'hide', 'ffa'], players: [{ ready: false }, { ready: false }] });
    lobby.setTournament(['tag', 'hide']);
    expect(lobby.state().tournament).toHaveLength(3);
    // Ook de gamemode die er al stond, zet het toernooi weer uit.
    lobby.setMode(lobby.state().mode);
    expect(lobby.state().tournament).toBeNull();
  });

  it('begint niet als je alleen bent', () => {
    const lobby = new Lobby(0, 'Thomas');
    lobby.setTournament(FIVE);
    expect(needsPlayers(lobby.state())).toBe(true);
    lobby.setReady(0, true);
    expect(lobby.state()).toMatchObject({ phase: 'garden', players: [{ ready: false }] });
  });
});

describe('het verloop', () => {
  const games: GameMode[] = ['tag', 'hide', 'ffa'];
  const wait = (cup: Tournament, seconds: number) => {
    const news = Array.from({ length: Math.round(seconds / STEP) }, () => cup.tick()).filter(Boolean);
    return news;
  };
  const score = (cup: Tournament, player: number) => cup.info().scores.find((other) => other.player === player);
  /** Speelt een spel uit en gaat door tot na de tussenstand. */
  const play = (cup: Tournament, points: Record<number, number>) => {
    cup.finish(new Map(Object.entries(points).map(([player, count]) => [Number(player), count])));
    wait(cup, RESULT_TIME);
  };

  it('loot een willekeurige volgorde, met elk spel één keer', () => {
    const orders = new Set<string>();
    const firsts = new Set<string>();
    for (let seed = 1; seed < 60; seed++) {
      const cup = new Tournament(FIVE, [0, 1], seeded(seed));
      const order = [cup.mode];
      while (order.length < LONG) {
        play(cup, { 0: 5, 1: 3 });
        expect(wait(cup, STANDINGS_TIME)).toEqual(['next']);
        order.push(cup.mode);
      }
      expect([...order].sort()).toEqual([...FIVE].sort());
      orders.add(order.join());
      firsts.add(order[0]!);
    }
    expect(orders.size).toBeGreaterThan(25);
    expect(firsts.size).toBe(LONG);
  });

  it('laat eerst de uitslag zien, dan de tussenstand met het volgende spel, en pas daarna dat spel', () => {
    const cup = new Tournament(games, [0, 1], seeded(3));
    expect(cup.info()).toMatchObject({ phase: 'playing', size: 3, game: 1, next: null, left: 0 });
    cup.finish(new Map([[0, 5], [1, 3]]));
    expect(cup.info()).toMatchObject({ phase: 'result', next: null, left: RESULT_TIME });
    wait(cup, RESULT_TIME);
    const { next } = cup.info();
    expect(cup.info()).toMatchObject({ phase: 'standings', left: STANDINGS_TIME, game: 1 });
    expect(wait(cup, STANDINGS_TIME - 0.5)).toEqual([]);
    expect(wait(cup, 0.5)).toEqual(['next']);
    expect(cup.mode).toBe(next);
    expect(cup.info()).toMatchObject({ phase: 'playing', game: 2, next: null });
  });

  it('telt op en laat zien wie er stijgt en daalt', () => {
    const cup = new Tournament(games, [0, 1, 2]);
    play(cup, { 0: 5, 1: 3, 2: 2 });
    expect(cup.info().scores.map(({ player, place, moved }) => [player, place, moved])).toEqual([[0, 1, 0], [1, 2, 0], [2, 3, 0]]);
    wait(cup, STANDINGS_TIME);
    play(cup, { 0: 2, 1: 3, 2: 5 });
    // 0 en 2 hebben 7 punten en een gewonnen spel.
    expect(cup.info().scores).toEqual([
      { player: 0, points: 7, gained: 2, wins: 1, place: 1, moved: 0 },
      { player: 2, points: 7, gained: 5, wins: 1, place: 1, moved: 2 },
      { player: 1, points: 6, gained: 3, wins: 0, place: 3, moved: -1 },
    ]);
  });

  it('kiest bij een gelijke eindstand wie de meeste spellen won, en anders winnen ze samen', () => {
    const cup = new Tournament(games, [0, 1, 2, 3]);
    for (const points of [{ 0: 5, 1: 3, 2: 5, 3: 1 }, { 0: 1, 1: 3, 2: 1, 3: 1 }, { 0: 3, 1: 3, 2: 3, 3: 1 }]) {
      play(cup, points);
      if (cup.phase === 'standings') wait(cup, STANDINGS_TIME);
    }
    expect(cup.info()).toMatchObject({ phase: 'podium', next: null, game: 3, left: PODIUM_TIME });
    expect(cup.info().scores.map(({ player, points, place }) => [player, points, place])).toEqual([[0, 9, 1], [2, 9, 1], [1, 9, 3], [3, 3, 4]]);
    expect(wait(cup, PODIUM_TIME)).toEqual(['done']);
  });

  it('laat een laatkomer met 0 punten beginnen, maar niet meer tijdens het laatste spel', () => {
    const cup = new Tournament(games, [0, 1]);
    cup.join(2);
    play(cup, { 0: 5, 1: 3 });
    expect(score(cup, 2)).toMatchObject({ points: 0, gained: 0, place: 3 });
    wait(cup, STANDINGS_TIME);
    play(cup, { 0: 3, 1: 2, 2: 5 });
    wait(cup, STANDINGS_TIME);
    cup.join(3);
    expect(score(cup, 3)).toBeUndefined();
  });

  it('haalt een vertrekker uit de stand, maar laat het erepodium staan', () => {
    const cup = new Tournament(games, [0, 1, 2]);
    play(cup, { 0: 5, 1: 3, 2: 2 });
    cup.leave(0);
    expect(cup.info().scores.map(({ player, place }) => [player, place])).toEqual([[1, 1], [2, 2]]);
    expect(cup.isAbandoned).toBe(false);
    wait(cup, STANDINGS_TIME);
    play(cup, { 1: 5, 2: 3 });
    wait(cup, STANDINGS_TIME);
    play(cup, { 1: 5, 2: 3 });
    cup.leave(1);
    expect(cup.info().scores).toHaveLength(2);
    expect(cup.isAbandoned).toBe(false);
  });

  it('is afgelopen als er nog één speler over is', () => {
    const cup = new Tournament(games, [0, 1]);
    cup.leave(1);
    expect(cup.isAbandoned).toBe(true);
  });
});

describe('Impostor Finder met een limiet', () => {
  const until = (round: ImpostorRound, seconds: number) => {
    for (let i = 0; i < seconds / STEP && round.phase !== 'over'; i++) round.tick();
  };

  it('stopt in een toernooi na 5 minuten, zonder winnaar', () => {
    const round = new ImpostorRound(orchard, [0, 1, 2], seeded(4), IMPOSTOR_LIMIT);
    until(round, SHED_TIME + LEAVE_TIME + 4);
    expect(round.phase).toBe('playing');
    expect(round.info(0).timeLeft).toBeGreaterThan(IMPOSTOR_LIMIT - 5);
    until(round, IMPOSTOR_LIMIT - 5);
    expect(round.phase).toBe('playing');
    until(round, 5.1);
    expect(round.info(0)).toMatchObject({ phase: 'over', winner: null, timeLeft: 0, out: [] });
    expect(round.info(0).reveal).toHaveLength(3);
  });

  it('heeft daarbuiten geen limiet', () => {
    const round = new ImpostorRound(orchard, [0, 1, 2], seeded(4));
    until(round, IMPOSTOR_LIMIT + 60);
    expect(round.info(0)).toMatchObject({ phase: 'playing', timeLeft: null });
  });
});

// --- Samen, met een host en gasten ---

const gameOf = (host: HostRoom) => (host as unknown as { game: RoundGame | null }).game;
const cupOf = (host: HostRoom) => (host as unknown as { cup: Tournament | null }).cup;

class Table {
  time = 0;
  readonly host = new HostRoom(garden, 'Host');
  readonly sides: Side[] = [];
  readonly rooms: GuestRoom[] = [];

  constructor(seed = 5) {
    vi.spyOn(Math, 'random').mockImplementation(seeded(seed));
  }
  async enter(name: string): Promise<GuestRoom> {
    const [hostSide, guestSide] = line();
    this.host.accept(hostSide);
    const room = await GuestRoom.join(guestSide, garden, name, 'frog', name);
    this.sides.push(guestSide);
    this.rooms.push(room);
    return room;
  }
  start(games: readonly GameMode[]): void {
    this.host.setTournament(games);
    this.host.setReady(true);
    for (const room of this.rooms) room.setReady(true);
    this.run(5.2);
  }
  run(seconds: number, input: PigeonInput = NO_INPUT): void {
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      this.time += STEP;
      for (const room of this.rooms) room.step(input, this.time);
      this.host.step(input, this.time);
    }
  }
  /** Speel door tot het toernooi in deze fase komt. */
  until(phase: string): void {
    for (let i = 0; i < 1200 && this.host.tournament?.phase !== phase; i++) this.run(0.5);
    expect(this.host.tournament?.phase).toBe(phase);
  }
}

describe('een heel toernooi', () => {
  it('speelt alle spellen, met steeds een tussenstand, zonder terug te gaan naar de tuin', async () => {
    const table = new Table();
    const { host } = table;
    const guest = await table.enter('Gast');
    await table.enter('Nog een');
    table.start(FIVE);
    const played: GameMode[] = [];
    let total = 0;
    for (let game = 1; game <= LONG; game++) {
      const round = host.round!;
      expect(round.phase).not.toBe('over');
      expect(guest.round?.mode).toBe(round.mode);
      expect(guest.map).toBe(host.map);
      expect(guest.bodyId).toBe(gameOf(host)!.bodyOf(guest.selfId)!.id);
      expect(guest.tournament).toEqual(host.tournament);
      expect(host.tournament).toMatchObject({ phase: 'playing', game, size: LONG, next: null });
      played.push(round.mode);
      table.until('result');
      expect(host.round!.phase).toBe('over');
      const gained = host.tournament!.scores.reduce((sum, score) => sum + score.gained, 0);
      expect(gained).toBeGreaterThan(0);
      total += gained;
      if (game === LONG) break;
      table.until('standings');
      const { next } = host.tournament!;
      expect(guest.tournament).toEqual(host.tournament);
      expect(host.lobby.phase).toBe('started');
      table.until('playing');
      expect(host.round!.mode).toBe(next);
    }
    expect([...played].sort()).toEqual([...FIVE].sort());
    table.until('podium');
    expect(host.tournament!.scores.reduce((sum, score) => sum + score.points, 0)).toBe(total);
    table.run(PODIUM_TIME + 0.5);
    for (const room of [host, guest]) {
      expect(room.tournament).toBeNull();
      expect(room.round).toBeNull();
      expect(room.lobby).toMatchObject({ phase: 'garden', tournament: FIVE });
    }

    // De volgorde stond in geen enkel bericht: steeds alleen het eerstvolgende spel, en alleen bij de tussenstand.
    const messages = table.sides[0]!.got;
    let at = 0;
    for (const message of messages) {
      if (message.type === 'round') at = played.indexOf((message as unknown as { round: RoundInfo }).round.mode);
      if (message.type !== 'tournament') continue;
      const text = JSON.stringify(message);
      const named = ALL_GAMES.filter((mode) => text.includes(`"${mode}"`));
      const { phase } = (message as unknown as { tournament: { phase: string } }).tournament;
      expect(named).toEqual(phase === 'standings' ? [played[at + 1]] : []);
      expect(parseHostMessage(JSON.parse(text))).toEqual(JSON.parse(text));
    }
  }, 60_000);

  it('verraadt bij Impostor Finder niet wie een speler is', async () => {
    const table = new Table(9);
    await table.enter('Gast');
    table.start(['impostor', 'tag', 'ffa']);
    while (table.host.round!.mode !== 'impostor') {
      table.until('standings');
      table.until('playing');
    }
    const from = table.sides[0]!.got.length;
    table.run(60);
    const seen = table.sides[0]!.got.slice(from);
    expect(JSON.stringify(seen.filter(({ type }) => type === 'round' || type === 'positions'))).not.toMatch(/"player"|"name"/);
    // Het toernooi noemt wel spelers, maar nooit een dier.
    expect(JSON.stringify(seen.filter(({ type }) => type === 'tournament'))).not.toContain('body');
  });

  it('laat een laatkomer meekijken en vanaf het volgende spel meespelen', async () => {
    const table = new Table();
    await table.enter('Gast');
    table.start(['tag', 'hide', 'ffa']);
    table.run(2);
    const late = await table.enter('Laat');
    expect(late.round!.bodyId).toBe(NO_BODY);
    expect(late.tournament).toEqual(table.host.tournament);
    table.until('standings');
    expect(late.tournament!.scores.find(({ player }) => player === late.selfId)).toMatchObject({ points: 0, gained: 0 });
    // Ook wie nu pas binnenkomt, ziet meteen de tussenstand.
    const later = await table.enter('Later');
    expect(later.tournament).toMatchObject({ phase: 'standings' });
    table.until('playing');
    expect(table.host.lobby.players.every(({ watching }) => !watching)).toBe(true);
    for (const room of [late, later]) expect(room.round!.bodyId).toBe(gameOf(table.host)!.bodyOf(room.selfId)!.id);
  });

  it('gaat door als er iemand weggaat, en stopt als de host alleen is', async () => {
    const table = new Table();
    const one = await table.enter('Een');
    const two = await table.enter('Twee');
    table.start(['petryk', 'hide', 'ffa']);
    table.run(20);
    one.leave();
    table.rooms.shift();
    table.run(1);
    expect(table.host.tournament!.scores.map(({ player }) => player).sort()).toEqual([0, two.selfId]);
    expect(cupOf(table.host)).not.toBeNull();
    two.leave();
    table.rooms.shift();
    table.run(0.5);
    expect(table.host.tournament).toBeNull();
    expect(table.host.round).toBeNull();
    expect(table.host.lobby).toMatchObject({ phase: 'garden', tournament: ['petryk', 'hide', 'ffa'] });
  });

  it('stopt voor iedereen als de host dat kiest, en begint daarna opnieuw', async () => {
    const table = new Table();
    const guest = await table.enter('Gast');
    table.start(['tag', 'hide', 'ffa']);
    table.until('standings');
    table.host.backToGarden();
    expect(guest.tournament).toBeNull();
    expect(guest.round).toBeNull();
    table.start(['tag', 'hide', 'ffa']);
    expect(guest.tournament).toMatchObject({ phase: 'playing', game: 1 });
    expect(guest.tournament!.scores.every(({ points }) => points === 0)).toBe(true);
  });

  it('geeft een gewone ronde geen limiet en geen stand', async () => {
    const table = new Table();
    await table.enter('Gast');
    table.host.setReady(true);
    table.rooms[0]!.setReady(true);
    table.run(6);
    expect(table.host.round).toMatchObject({ mode: 'impostor', timeLeft: null });
    expect(table.sides[0]!.got.some(({ type }) => type === 'tournament')).toBe(false);
  });

  it('laat een gast geen toernooi kiezen', () => {
    const host = new HostRoom(garden, 'Host');
    const [hostSide, guestSide] = line();
    host.accept(hostSide);
    guestSide.send({ type: 'join', v: PROTOCOL_VERSION, name: 'Gast', animal: 'frog', key: 'x', open: false });
    guestSide.send({ type: 'tournament', tournament: ALL_GAMES });
    expect(host.lobby.tournament).toBeNull();
  });
});

describe('berichten over het toernooi', () => {
  const score = { player: 0, points: 8, gained: 3, wins: 1, place: 1, moved: -1 };
  const good = { phase: 'standings', size: 3, game: 2, left: 12, next: 'tag', scores: [score] };
  const lobby = { hostId: 0, phase: 'garden', mode: 'petryk', tournament: ['tag', 'ffa', 'hide'], countdown: 0, players: [], weather: 'mist', wearer: 2 };

  it('laat goede berichten door, zonder extra velden', () => {
    expect(parseHostMessage({ type: 'tournament', tournament: { ...good, order: ['tag'], scores: [{ ...score, extra: 1 }] } })).toEqual({ type: 'tournament', tournament: good });
    expect(parseHostMessage({ type: 'lobby', lobby })).toEqual({ type: 'lobby', lobby });
    expect(parseHostMessage({ type: 'lobby', lobby: { ...lobby, tournament: null } })).toMatchObject({ lobby: { tournament: null } });
  });

  it.each([
    { phase: 'feest' }, { size: 4 }, { size: '3' }, { game: 0 }, { game: 4 }, { game: 3 }, { left: -1 }, { left: 999 }, { left: 0.5 }, { next: null }, { next: 'schaken' },
    { phase: 'playing' }, { phase: 'podium' }, { scores: null }, { scores: [null] }, { scores: Array.from({ length: 51 }, () => score) },
    ...[{ player: -1 }, { points: 16 }, { points: NaN }, { gained: 6 }, { gained: '3' }, { wins: 4 }, { place: 0 }, { place: 2 }, { moved: 0.5 }, { moved: 999 }, { moved: null }]
      .map((wrong) => ({ scores: [{ ...score, ...wrong }] })),
  ])('negeert een toernooi met %j', (wrong) => expect(parseHostMessage({ type: 'tournament', tournament: { ...good, ...wrong } })).toBeNull());

  it.each([undefined, [], ['tag'], ['tag', 'tag', 'ffa'], ['tag', 'ffa', 'schaken'], ['tag', 'ffa', 'hide', 'petryk'], 'tag'])('negeert een lobby met toernooi %j', (tournament) =>
    expect(parseHostMessage({ type: 'lobby', lobby: { ...lobby, tournament } })).toBeNull());

  it('negeert een vreemde klok bij Impostor Finder', () => {
    const round = { mode: 'impostor', phase: 'playing', bodyId: 1000, animals: [], out: [], winner: null, reveal: [] };
    for (const timeLeft of [null, 0, IMPOSTOR_LIMIT]) expect(parseHostMessage({ type: 'round', round: { ...round, timeLeft } })).not.toBeNull();
    for (const timeLeft of [undefined, -1, IMPOSTOR_LIMIT + 1, 'lang']) expect(parseHostMessage({ type: 'round', round: { ...round, timeLeft } })).toBeNull();
  });
});
