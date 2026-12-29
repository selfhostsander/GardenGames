import { roundMaps } from '../maps/rounds';
import type { GameMap } from '../maps/types';
import type { AnimalKind } from '../sim/animals';
import { FreeForAllRound } from '../sim/freeForAll';
import { HideRound } from '../sim/hide';
import { Tap } from '../sim/hose';
import { ImpostorRound } from '../sim/impostor';
import { LightRound } from '../sim/light';
import { Lobby, MAX_PLAYERS, participants, type LobbyState } from '../sim/lobby';
import type { GameMode, RoundGame, RoundInfo } from '../sim/modes';
import { ParkourRound } from '../sim/parkour';
import { PetrykRound } from '../sim/petryk';
import { STEP, lookOf, type PigeonInput, type PigeonState } from '../sim/pigeon';
import { RaceRound } from '../sim/race';
import { TagRound } from '../sim/tag';
import { IMPOSTOR_LIMIT, Tournament, gamePoints, type TournamentInfo } from '../sim/tournament';
import type { HighJump } from '../sim/trampoline';
import { Visitors } from '../sim/visitors';
import { BallPost, BallSight, type BallView } from './ball';
import { Door, refuse, type JoinMessage } from './door';
import type { GardenStatus } from './gardenStatus';
import { FINE, PROTOCOL_VERSION, packPigeon, parseClientMessage, type ClientMessage, type Condition, type HostMessage } from './protocol';
import { PoseBuffer, SILENCE_LIMIT, STEPS_PER_UPDATE, blendPose, toPose, type Channel, type Pose, type Room } from './room';

const HOST_ID = 0;
/** Meer dan een seconde aan wachtende invoer heeft geen zin. */
const MAX_QUEUE = 30;
/**
 * Elke stap van de host geeft een gast tegoed voor net iets meer dan één stap.
 * Zo kan een gast een hapering inhalen, maar nooit blijvend sneller lopen.
 */
const CREDIT_PER_STEP = 1.05;
const MAX_CREDIT = 10;

/** Langs welke weg iemand binnenkomt. */
export interface Entrance {
  /** De gast mag de code waarmee hij kwam bewaren. */
  keep: boolean;
  /** Dit is de ingang voor iedereen, van een tuin die open staat. */
  open: boolean;
}

/** Zoveel keer achter elkaar mag een gast zijn naam, dier of klaar veranderen, en daarna nog zoveel per seconde. */
const MAX_CHANGES = 10;
const CHANGES_PER_SECOND = 2;

interface Guest {
  channel: Channel;
  /** Hiermee herkennen we iemand die opnieuw binnenkomt. Leeg als hij niets meestuurde. */
  key: string;
  queue: { seq: number; input: PigeonInput }[];
  ack: number;
  credit: number;
  changes: number;
  lastHeard: number;
}

/** Je eigen tuin. Deze browser berekent alle duiven en beslist wie erin mag. */
export class HostRoom implements Room {
  readonly isHost = true;
  readonly selfId = HOST_ID;
  lobby: LobbyState;
  round: RoundInfo | null = null;
  tournament: TournamentInfo | null = null;
  highest: HighJump | null = null;

  private game: RoundGame | null = null;
  /** Telt de punten en kiest het volgende spel, zolang er een toernooi bezig is. */
  private cup: Tournament | null = null;
  private sentCup = -1;
  /** Wie bij Hide & seek de vorige keer zocht. */
  private lastSeeker: number | null = null;
  private sentVersion = -1;
  private readonly rules: Lobby;
  /** Iedereen in de lobbytuin, de host ook. */
  private readonly visitors: Visitors;
  private readonly tap: Tap;
  private readonly guests = new Map<number, Guest>();
  /** Wie eruit gezet is, komt er in deze tuin niet meer in. */
  private readonly removed = new Set<string>();
  private readonly door = new Door(() => this.status);
  private readonly buffer = new PoseBuffer();
  private readonly ballPost = new BallPost();
  private readonly ballSight = new BallSight();
  private previous: PigeonState;
  private current: PigeonState;
  private nextId = HOST_ID + 1;
  private steps = 0;
  /** De gasten hebben de nieuwste posities nog niet. */
  private owes = false;
  /** Null tot de eerste stap: pas dan is bekend hoe laat het is. */
  private now: number | null = null;
  private open = true;

  constructor(private readonly garden: GameMap, name: string, animal?: AnimalKind) {
    this.rules = new Lobby(HOST_ID, name, animal);
    this.lobby = this.rules.state();
    this.visitors = new Visitors(garden, this.rules.washing);
    this.tap = new Tap(garden);
    this.visitors.add(HOST_ID);
    this.previous = this.current = this.visitors.get(HOST_ID).state;
  }

  get map(): GameMap {
    return this.game?.map ?? this.garden;
  }

  get heading() {
    return lookOf(this.current);
  }

  get stamina() {
    return this.current.stamina;
  }

  get spray() {
    return this.tap.spray;
  }

  get bodyId(): number {
    return this.game?.bodyOf(HOST_ID)?.id ?? HOST_ID;
  }

  /** Wat iemand hoort die alleen vraagt hoe het gaat. */
  get status(): GardenStatus {
    const { players, hostId, mode, tournament, phase } = this.lobby;
    return {
      v: PROTOCOL_VERSION, name: players.find(({ id }) => id === hostId)!.name, players: players.length, max: MAX_PLAYERS,
      mode: tournament ? null : mode, playing: phase === 'started', away: false,
    };
  }

  /**
   * Iemand klopt aan. Die hoort pas bij de tuin na een geldig `join`-bericht.
   */
  accept(channel: Channel, entrance: Entrance = { keep: true, open: false }): void {
    if (!this.open) return refuse(channel, 'host-stopped');
    this.door.knock(channel, (message) => this.enter(channel, message, entrance));
  }

  /** Zet iemand uit de tuin. Die kan niet zomaar terugkomen. */
  remove(id: number): void {
    const guest = this.guests.get(id);
    if (!guest) return;
    if (guest.key) this.removed.add(guest.key);
    refuse(guest.channel, 'removed');
    this.dismiss(id);
  }

  private enter(channel: Channel, message: JoinMessage, { keep, open }: Entrance): void {
    if (message.v !== PROTOCOL_VERSION) return refuse(channel, 'version');
    if (this.removed.has(message.key)) return refuse(channel, 'removed');
    if (message.open && !open) return refuse(channel, 'not-open');
    // Dezelfde speler komt terug na een haperende verbinding. De oude verbinding is dan dood of overbodig.
    for (const [id, guest] of [...this.guests]) {
      if (!message.key || guest.key !== message.key) continue;
      refuse(guest.channel, 'replaced');
      this.dismiss(id);
    }
    if (this.rules.isFull) return refuse(channel, 'full');
    this.admit(channel, message, keep);
  }

  step(input: PigeonInput, now: number, more = false): void {
    // Wie al vóór de eerste stap binnenkwam, heeft pas vanaf nu iets van zich laten horen.
    if (this.now === null) for (const guest of this.guests.values()) guest.lastHeard = now;
    this.now = now;
    this.previous = this.current;
    const animals = this.game ?? this.visitors;
    animals.control(HOST_ID, input);

    for (const [id, guest] of [...this.guests]) {
      if (now - guest.lastHeard > SILENCE_LIMIT) {
        guest.channel.close();
        this.dismiss(id);
        continue;
      }
      guest.credit = Math.min(MAX_CREDIT, guest.credit + CREDIT_PER_STEP);
      guest.changes = Math.min(MAX_CHANGES, guest.changes + CHANGES_PER_SECOND * STEP);
      while (guest.credit >= 1) {
        const next = guest.queue.shift();
        if (!next) break;
        guest.credit -= 1;
        animals.control(id, next.input);
        guest.ack = next.seq;
      }
    }
    this.door.tick(now);

    if (this.game) {
      this.game.tick();
      this.current = this.game.bodyOf(HOST_ID)!.state;
      this.publishRound();
      this.stepTournament();
    } else {
      this.visitors.tick();
      this.ballSight.push(now, this.visitors.football.ball);
      if (this.tap.step(this.visitors.all, this.visitors.football)) this.publishHose();
      this.current = this.visitors.get(HOST_ID).state;
      this.publishHighest();
      this.publishWash();
    }
    // Geraakt of verplaatst: je staat meteen op je nieuwe plek, zonder erheen te schuiven.
    if (this.current.life !== this.previous.life) this.previous = this.current;
    if (this.rules.tick(STEP)) {
      this.publishLobby();
      if (this.rules.hasStarted && !this.game) this.startRound();
    }
    if (++this.steps % STEPS_PER_UPDATE === 0) {
      this.watch();
      this.owes = true;
    }
    // Haalt het spel een paar stappen in, dan hebben de gasten alleen iets aan de laatste stand.
    if (this.owes && !more) this.sendPositions();
  }

  poses(now: number, alpha: number): Pose[] {
    const { bodyId } = this;
    const condition = this.game?.bodyOf(HOST_ID) ?? { ...FINE, attacks: this.visitors.get(HOST_ID).attacks };
    const self = blendPose(toPose(bodyId, this.previous, condition), toPose(bodyId, this.current, condition), alpha);
    self.pecks = this.current.pecks;
    self.emotes = this.current.emotes;
    self.emote = self.dead ? 0 : this.current.emote;
    return [self, ...this.buffer.sample(now)];
  }

  ball(now: number, alpha: number): BallView | null {
    if (this.game) return null;
    const { ball, before } = this.visitors.football;
    const live = { x: before.x + (ball.x - before.x) * alpha, y: before.y + (ball.y - before.y) * alpha, z: before.z + (ball.z - before.z) * alpha };
    return { ...ball, ...this.ballSight.look(now, live, this.current, ball.by === HOST_ID) };
  }

  setReady(ready: boolean): void {
    this.rules.setReady(HOST_ID, ready);
    this.publishLobby();
  }

  setName(name: string): void {
    this.rules.rename(HOST_ID, name);
    this.publishLobby();
  }

  setAnimal(animal: AnimalKind): void {
    this.rules.setAnimal(HOST_ID, animal);
    this.publishLobby();
  }

  setMode(mode: GameMode): void {
    this.rules.setMode(mode);
    this.publishLobby();
  }

  setTournament(games: readonly GameMode[]): void {
    this.rules.setTournament(games);
    this.publishLobby();
  }

  backToGarden(): void {
    this.game = this.round = this.cup = this.tournament = null;
    this.sentCup = -1;
    this.visitors.reset();
    this.previous = this.current = this.visitors.get(HOST_ID).state;
    this.buffer.clear();
    this.ballPost.forget();
    this.ballSight.clear();
    this.rules.reset();
    this.publishLobby();
    this.publishPositions();
  }

  leave(closing = false): void {
    const reason = closing ? 'host-gone' : 'host-stopped';
    this.open = false;
    this.door.close(reason);
    for (const { channel } of this.guests.values()) refuse(channel, reason);
    this.guests.clear();
  }

  private admit(channel: Channel, { name, animal, key }: JoinMessage, keep: boolean): void {
    const id = this.nextId++;
    const guest: Guest = { channel, key, queue: [], ack: 0, credit: 0, changes: MAX_CHANGES, lastHeard: this.now ?? 0 };
    this.guests.set(id, guest);
    this.visitors.add(id);
    channel.onClose = () => this.dismiss(id);
    channel.onMessage = (data) => {
      const message = parseClientMessage(data);
      if (!message) return;
      guest.lastHeard = this.now ?? 0;
      this.handle(id, guest, message);
    };
    this.rules.add(id, name, animal);
    send(channel, { type: 'welcome', id, keep });
    this.publishLobby();
    // Tijdens een ronde kijkt een nieuwe gast alleen mee.
    if (this.game) send(channel, { type: 'round', round: this.game.info(id) });
    if (this.cup) {
      this.cup.join(id);
      this.publishTournament(true);
    }
    this.ballPost.forget();
    if (this.tap.spray) this.publishHose();
    this.publishPositions();
    // Pas na de posities, want daarvoor is de gast nog aan het binnenkomen.
    if (this.highest) send(channel, { type: 'highest', highest: this.highest });
  }

  private handle(id: number, guest: Guest, message: ClientMessage): void {
    // Elke verandering gaat naar iedereen. Zo kan één gast de tuin niet overspoelen.
    if (message.type !== 'input' && --guest.changes < 0) return void (guest.changes = 0);
    switch (message.type) {
      case 'input': {
        const newest = guest.queue.at(-1)?.seq ?? guest.ack;
        if (message.seq <= newest) return;
        guest.queue.push({ seq: message.seq, input: message.input });
        if (guest.queue.length > MAX_QUEUE) guest.ack = guest.queue.shift()!.seq;
        return;
      }
      case 'ready':
        this.rules.setReady(id, message.ready);
        return this.publishLobby();
      case 'name':
        this.rules.rename(id, message.name);
        return this.publishLobby();
      case 'animal':
        this.rules.setAnimal(id, message.animal);
        return this.publishLobby();
      case 'join':
      case 'ask':
        return;
    }
  }

  private dismiss(id: number): void {
    if (!this.guests.delete(id)) return;
    this.game?.leave(id);
    this.visitors.remove(id);
    this.rules.remove(id);
    this.cup?.leave(id);
    // Alleen speel je geen toernooi.
    if (this.cup?.isAbandoned) return this.backToGarden();
    this.publishLobby();
    this.publishRound();
    this.publishTournament();
    this.publishPositions();
  }

  private publishLobby(): void {
    this.lobby = this.rules.state();
    for (const { channel } of this.guests.values()) send(channel, { type: 'lobby', lobby: this.lobby });
  }

  /** Een nieuw record op de hangmat. */
  private publishHighest(): void {
    const { highest } = this.visitors.jumps;
    if (!highest || highest.height === this.highest?.height) return;
    this.highest = { name: this.lobby.players.find(({ id }) => id === highest.id)?.name ?? '', height: highest.height };
    for (const { channel } of this.guests.values()) send(channel, { type: 'highest', highest: this.highest });
  }

  /** Er is net iets van de waslijn gehaald, of er weer aan gehangen. */
  private publishWash(): void {
    const { weather, wearer } = this.rules.washing;
    if (weather !== this.lobby.weather || wearer !== this.lobby.wearer) this.publishLobby();
  }

  private publishHose(): void {
    for (const { channel } of this.guests.values()) send(channel, { type: 'hose', hose: this.tap.spray!.info });
  }

  /** Na elk spel van een toernooi: de punten, de tussenstand en het volgende spel. */
  private stepTournament(): void {
    const { cup, round } = this;
    if (!cup || !round) return;
    if (cup.phase === 'playing' && round.phase === 'over') cup.finish(gamePoints(round, participants(this.lobby).map(({ id }) => id)));
    const news = cup.tick();
    if (news === 'done') return this.backToGarden();
    if (news === 'next') {
      this.rules.letIn();
      this.publishLobby();
      this.startRound();
    }
    this.publishTournament();
  }

  private publishTournament(always = false): void {
    const { cup } = this;
    if (!cup || (cup.version === this.sentCup && !always)) return;
    this.sentCup = cup.version;
    this.tournament = cup.info();
    for (const { channel } of this.guests.values()) send(channel, { type: 'tournament', tournament: this.tournament });
  }

  private startRound(): void {
    const { mode, tournament, players } = this.lobby;
    if (tournament) this.cup ??= new Tournament(tournament, players.map(({ id }) => id));
    this.tap.reset();
    this.game = this.createRound(this.cup?.mode ?? mode, players);
    this.sentVersion = -1;
    this.previous = this.current = this.game.bodyOf(HOST_ID)!.state;
    this.buffer.clear();
    this.publishRound();
    this.publishTournament();
    this.publishPositions();
  }

  private createRound(mode: GameMode, players: LobbyState['players']): RoundGame {
    switch (mode) {
      case 'impostor': return new ImpostorRound(roundMaps.impostor, players.map(({ id }) => id), undefined, this.cup ? IMPOSTOR_LIMIT : null);
      case 'petryk': return new PetrykRound(roundMaps.petryk, players);
      case 'ffa': return new FreeForAllRound(roundMaps.ffa, players);
      case 'tag': return new TagRound(roundMaps.tag, players);
      case 'light': return new LightRound(roundMaps.light, players);
      case 'race': return new RaceRound(roundMaps.race, players);
      case 'parkour': return new ParkourRound(roundMaps.parkour, players);
      case 'hide': {
        const round = new HideRound(roundMaps.hide, players, this.lastSeeker);
        this.lastSeeker = round.seeker;
        return round;
      }
    }
  }

  /** Vertelt elke speler alleen wat die mag weten. */
  private publishRound(): void {
    if (!this.game || this.game.version === this.sentVersion) return;
    this.sentVersion = this.game.version;
    this.round = this.game.info(HOST_ID);
    for (const [id, { channel }] of this.guests) send(channel, { type: 'round', round: this.game.info(id) });
  }

  private publishPositions(): void {
    this.watch();
    this.sendPositions();
  }

  private get everyone(): (Condition & { id: number; state: PigeonState })[] {
    return this.game?.bodies ?? this.visitors.all.map(({ id, state, attacks }) => ({ ...FINE, id, state, attacks }));
  }

  /** Onthoudt waar de anderen zijn, voor het beeld van de host zelf. Ook hij krijgt alleen te zien wat hij als speler mag weten. */
  private watch(): void {
    const own = this.game?.visibleTo?.(HOST_ID) ?? this.everyone;
    this.buffer.push(this.now ?? 0, own.filter(({ id }) => id !== this.bodyId).map((animal) => toPose(animal.id, animal.state, animal)));
  }

  private sendPositions(): void {
    this.owes = false;
    if (this.guests.size === 0) return;
    const { game, everyone } = this;
    const news = game ? null : this.ballPost.next(this.visitors.football.ball);
    if (news) for (const { channel } of this.guests.values()) send(channel, news);
    const pigeons = everyone.map((animal) => packPigeon(animal.id, animal.state, animal));
    for (const [id, { channel, ack }] of this.guests) {
      const visible = game?.visibleTo?.(id).map((animal) => animal.id);
      send(channel, {
        type: 'positions', ack, stamina: game?.bodyOf(id)?.state.stamina ?? null,
        pigeons: visible ? pigeons.filter((pigeon) => visible.includes(pigeon.id)) : pigeons,
      });
    }
  }
}

function send(channel: Channel, message: HostMessage): void {
  channel.send(message);
}

