// Bekijkpagina voor de kippen uit de kooien. Speelt een klein toneelstukje na, zodat je beweging kunt beoordelen.
// Los te openen via /kippen.html?kip=race&stuk=heen, of als strook met beelden via `npm run kippen`. Zit niet in de versie voor spelers.
import * as THREE from 'three';
import type { HenSound } from '../audio/henSounds';
import { garden, layout } from '../maps/garden';
import { LOCK, beforeCage } from '../maps/layout';
import { mapOf, roundMaps } from '../maps/rounds';
import { toPose } from '../net/room';
import { bakeAll } from '../render/baker';
import type { CoopEars } from '../render/hens/coop';
import type { HenGuest } from '../render/hens/world';
import { SceneView } from '../render/scene';
import { FreeForAllRound } from '../sim/freeForAll';
import { HideRound } from '../sim/hide';
import { ImpostorRound } from '../sim/impostor';
import { LightRound } from '../sim/light';
import { CHOICES, isGameMode, type GameChoice, type GameMode, type RoundGame, type RoundInfo } from '../sim/modes';
import { ParkourRound } from '../sim/parkour';
import { PetrykRound } from '../sim/petryk';
import { STEP } from '../sim/pigeon';
import { RaceRound } from '../sim/race';
import { TagRound } from '../sim/tag';
import { allHens } from '../render/animals/chicken';
import { Gradual, type Steps } from '../render/animals/steps';
import { seededRandom } from '../render/textures';

type Place = readonly [number, number, number];

/** Wat er op welk moment gebeurt. De tijd telt vanaf nul; daarvoor staat alles al even op zijn plek. */
interface Play {
  /** Welk spel er gekozen is. `other` is een kip die er niets mee te maken heeft. */
  choice(time: number, hen: GameChoice, other: GameChoice): GameChoice;
  guests?(time: number, hen: { x: number; z: number }): readonly Partial<HenGuest>[];
  /** De spellen van het toernooi, als dat gekozen is. Zonder dit komt alleen de gouden kip naar buiten. */
  games?(time: number): readonly GameMode[];
  count?(time: number): number | null;
  from(hen: GameChoice): Place;
  to(hen: GameChoice): Place;
  view?: number;
  /** De camera kijkt met de kip mee, van zoveel meter opzij en omhoog. */
  follows?: Place;
  /** Vanaf tijd nul begint er een echte ronde, met de AI-dieren erbij. De camera staat achter speler 1. */
  round?: boolean;
}

const { henSpot, bowls } = layout;
const cage = (id: GameChoice, away: number, y: number): Place => {
  const { x, z } = beforeCage(layout.cages[id], away);
  return [x, y, z];
};
const atSpot = { from: (): Place => [henSpot.x - 0.35, 0.62, henSpot.z + 1.55], to: (): Place => [henSpot.x + 0.1, 0.22, henSpot.z], view: 42 };
const front = { from: (id: GameChoice): Place => cage(id, 1.75, 0.62), to: (id: GameChoice): Place => cage(id, 0, 0.38), view: 40 };
/** De hele rij, zoals je hem vanaf het kleed ziet. */
const rug = { from: (): Place => [0.1, 0.95, 4.1], to: (): Place => [-0.4, 0.3, -1], view: 62 };

/** De spellen van een toernooi. Met `--vraag "spellen=tag,race"` andere. */
const chosenGames = (): readonly GameMode[] => (query.get('spellen') ?? 'impostor,petryk,ffa,tag,race').split(',').filter((id): id is GameMode => isGameMode(id as GameChoice));

const PLAYS: Record<string, Play> = {
  /** In haar kooi. */
  kooi: { choice: (_, __, other) => other, ...front },
  /** Net gekozen: het deurtje open en naar buiten. */
  deur: { choice: (t, hen, other) => (t < 0 ? other : hen), ...front, from: (id) => { const [x, , z] = cage(id, 2.1, 0); return [x + 0.7, 0.75, z]; } },
  /** De hele weg naar Start, de camera kijkt mee. */
  heen: { choice: (t, hen, other) => (t < 0 ? other : hen), ...front, follows: [1.15, 0.6, 1.0] },
  start: { choice: (_, hen) => hen, ...atSpot },
  /** Van verder weg en hoger, voor wie rondjes rent of rijdt. */
  startwijd: { choice: (_, hen) => hen, from: () => [0.2, 1.9, 4.2], to: () => [0.6, 0, 0.3], view: 50 },
  boven: { choice: (_, hen) => hen, from: () => [0.6, 6, 0.9], to: () => [0.6, 0, 0.6], view: 50 },
  /** Iemand loopt langs haar heen. */
  langs: { choice: (_, hen) => hen, ...atSpot, guests: (t) => [{ x: henSpot.x - 1.6 + t * 0.5, z: henSpot.z + 0.45, yaw: -Math.PI / 2 }] },
  terug: { choice: (t, hen, other) => (t < 0 ? hen : other), ...front, follows: [1.15, 0.6, 1.0] },
  /** Het laatste stuk: naar binnen, omdraaien en het deurtje dicht. */
  thuis: { choice: (t, hen, other) => (t < 0 ? hen : other), ...front, from: (id) => { const [x, , z] = cage(id, 2.1, 0); return [x + 0.7, 0.75, z]; } },
  schrik: { choice: (_, hen) => hen, ...atSpot, guests: (t, { x, z }) => [{ x: x - 0.1, z: z + 0.42, yaw: 0, pecks: t > 0.4 ? 1 : 0 }] },
  klaar: { choice: (_, hen) => hen, ...atSpot, guests: (t) => [{ x: bowls.start.x - 0.6, z: bowls.start.z + 0.5, yaw: 0, ready: t > 0.3 }, { x: -0.6, z: 1.9, yaw: 0 }] },
  tellen: { choice: (_, hen) => hen, ...atSpot, count: (t) => (t < 0 ? null : Math.max(0, 5 - Math.floor(t))) },
  /** De laatste tellen: ze rent weg richting de schuur. Er begint niets, dus na een tijdje komt ze terug. */
  weg: { choice: (_, hen) => hen, count: (t) => (t < 2 ? 3 - Math.max(0, Math.floor(t)) : t < 3 ? 1 : null), from: () => [0.1, 1.5, 4.4], to: () => [1.6, 0, -1], view: 58 },
  /** Het begin van een ronde in de tuin van haar spel. Met `--vraag "spel=tag"` in die van een ander. */
  ronde: { choice: (_, hen) => hen, ...rug, round: true },
  /** Elke 0,7 seconde een ander spel. */
  wissel: { choice: (t, hen, other) => (Math.floor(t / 0.7) % 2 ? other : hen), ...rug },
  rij: { choice: (_, hen) => hen, ...rug },
  /** Een toernooi: `toernooi` vanaf het kiezen, `toernooirij` met iedereen al los, dan het aftellen, en `toernooiuit` is een gewoon spel erna. */
  toernooi: { choice: (t, hen, other) => (t < 0 ? other : hen), ...rug, games: chosenGames },
  toernooilos: { choice: (_, hen) => hen, ...rug, games: chosenGames },
  toernooitel: { choice: (_, hen) => hen, ...rug, games: chosenGames, count: (t) => (t < 0 ? null : t < 5 ? 5 - Math.floor(t) : null) },
  toernooiuit: { choice: (t, hen, other) => (t < 0 ? hen : other), ...rug, games: chosenGames },
};

const query = new URLSearchParams(location.search);
const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const view = new SceneView(canvas, garden);
const camera = view['camera'] as THREE.PerspectiveCamera;
const parse = (text: string | null): Place | null => (text ? (text.split(',').map(Number) as unknown as Place) : null);

let heard: { time: number; sound: HenSound; strength: number }[] = [];
let time = 0;
const ears: CoopEars = {
  play: (sound, _, strength = 1) => heard.push({ time: Math.round(time * 100) / 100, sound, strength: Math.round(strength * 100) / 100 }),
  motor: () => {},
};

/** Een ronde zoals de host hem speelt, met drie spelers die stil blijven staan. */
function startRound(mode: GameMode): RoundGame {
  const random = seededRandom(7);
  const players = [{ id: 1, animal: 'pigeon' as const }, { id: 2, animal: 'chicken-white' as const }, { id: 3, animal: 'rabbit-brown' as const }];
  switch (mode) {
    case 'impostor': return new ImpostorRound(roundMaps.impostor, [1, 2, 3], random);
    case 'petryk': return new PetrykRound(roundMaps.petryk, players, random);
    case 'ffa': return new FreeForAllRound(roundMaps.ffa, players, random);
    case 'tag': return new TagRound(roundMaps.tag, players, random);
    case 'light': return new LightRound(roundMaps.light, players, random);
    case 'race': return new RaceRound(roundMaps.race, players, random);
    case 'parkour': return new ParkourRound(roundMaps.parkour, players, random);
    case 'hide': return new HideRound(roundMaps.hide, players, null, random);
  }
}

/** De ronde die nu loopt, en tot welk moment hij uitgerekend is. */
let playing: { game: RoundGame; until: number } | null = null;

function playRound(kip: GameChoice, dt: number): { info: RoundInfo; poses: ReturnType<typeof toPose>[] } | null {
  if (time < 0) return null;
  const wanted = query.get('spel') ?? kip;
  playing ??= { game: startRound(isGameMode(wanted) ? wanted : 'impostor'), until: 0 };
  const { game } = playing;
  while (playing.until < time) {
    game.tick();
    playing.until += STEP;
  }
  const info = game.info(1);
  view.setMap(mapOf(info));
  view.setShedDoor(info.phase === 'leaving');
  const poses = game.bodies.map((body) => ({ ...toPose(body.id, body.state, body), kind: body.kind }));
  if (dt > 0) view.updateAnimals(poses, dt);
  return { info, poses };
}

interface Order { kip: GameChoice; stuk: string; ander?: GameChoice }

function stateOf({ kip, stuk, ander }: Order, dt: number) {
  const play = PLAYS[stuk];
  if (!play) throw new Error(`Er is geen stuk "${stuk}". Kies uit: ${Object.keys(PLAYS).join(', ')}`);
  if (!CHOICES.includes(kip)) throw new Error(`Er is geen kip "${kip}". Kies uit: ${CHOICES.join(', ')}`);
  const hen = view.coop.hens.get(kip);
  // Met `--vraag "spelers=slot;0.5,1.2"` staan er spelers stil: bij het slotje van deze kip, en op een plek op het gras.
  const standing = query.get('spelers')?.split(';').map((spot): Partial<HenGuest> => {
    if (spot === 'slot') return beforeCage(layout.cages[kip], LOCK.away);
    const [x, z] = spot.split(',').map(Number);
    return { x: x!, z: z! };
  });
  const round = play.round ? playRound(kip, dt) : null;
  const guests = round ? round.poses.map((pose): HenGuest => ({ ...pose, ready: false })) : (standing ?? play.guests?.(time, hen?.walker ?? henSpot) ?? []).map((guest, id): HenGuest => ({ id, x: 0, y: 0, z: 3, yaw: 0, pecks: 0, ready: false, ...guest }));
  return { play, hen, round, state: { choice: play.choice(time, kip, ander ?? (kip === 'tag' ? 'ffa' : 'tag')), games: play.games?.(time) ?? [], ready: guests.filter(({ ready }) => ready).length, count: play.count?.(time) ?? null, round: round?.info ?? null, guests } };
}

/** Eén stap verder. Alleen met `draws` komt er een beeld. */
function step(order: Order, dt: number, draws: boolean): void {
  time += dt;
  const { play, hen, round, state } = stateOf(order, dt);
  if (!round) view.updateAnimals(state.guests.map(({ ready: _, ...guest }) => ({ ...guest, speed: order.stuk === 'langs' ? 0.5 : 0 })), dt);
  const at = hen?.walker ?? henSpot;
  const [from, to] = [parse(query.get('van')), parse(query.get('naar'))];
  const self = round?.poses.find(({ id }) => id === round.info.bodyId);
  if (self && !from) view.updateCamera(self.x, self.y, self.z, self.yaw, 0.24, 1, dt);
  else if (from ?? !play.follows) {
    camera.position.set(...(from ?? play.from(order.kip)));
    camera.lookAt(...(to ?? play.to(order.kip)));
  } else {
    const [x, y, z] = play.follows!;
    camera.position.set(at.x + x, y, at.z + z);
    camera.lookAt(at.x, 0.22, at.z);
  }
  camera.fov = Number(query.get('hoek') ?? (self && !from ? 62 : play.view) ?? 45);
  camera.updateProjectionMatrix();
  view.updateCoop(state, ears, dt);
  view.render(draws ? dt : 0, true);
}

const DT = 1 / 60;

const api = {
  plays: Object.keys(PLAYS),
  hens: CHOICES,
  /** Een strook beelden na elkaar: vanaf `begin`, elke `stap` seconden één, `aantal` stuks in `kolommen`. */
  async strip(order: Order & { begin: number; stap: number; aantal: number; kolommen: number; breed: number; hoog: number }): Promise<{ sounds: typeof heard; track: string[] }> {
    const { begin, stap, aantal, kolommen, breed, hoog } = order;
    await document.fonts.ready;
    // Alle kippen zijn er, en iedereen staat al even op zijn plek.
    time = -9;
    playing = null;
    view.setMap(garden);
    view.updateAnimals([], 0);
    while (!view.coop.isComplete) {
      step(order, DT, false);
      time = Math.min(time, -5);
      await new Promise((done) => setTimeout(done));
    }
    bakeAll();
    const simulate = (until: number) => {
      while (time < until - 1e-6) {
        // Zonder beeld gaat dit veel sneller.
        time += DT;
        view.updateCoop(stateOf(order, DT).state, ears, DT);
      }
    };
    simulate(begin);
    heard = [];
    document.querySelector('#strook')?.remove();
    const sheet = document.createElement('canvas');
    sheet.id = 'strook';
    [sheet.width, sheet.height] = [breed * kolommen, hoog * Math.ceil(aantal / kolommen)];
    const pen = sheet.getContext('2d')!;
    const track: string[] = [];
    for (let i = 0; i < aantal; i++) {
      simulate(begin + i * stap - DT);
      step(order, DT, true);
      const [x, y] = [(i % kolommen) * breed, Math.floor(i / kolommen) * hoog];
      const share = Math.max(breed / canvas.width, hoog / canvas.height);
      const [w, h] = [breed / share, hoog / share];
      pen.drawImage(canvas, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h, x, y, breed - 2, hoog - 2);
      pen.fillStyle = '#000a';
      pen.fillRect(x, y, 66, 20);
      pen.fillStyle = '#fff';
      pen.font = '14px sans-serif';
      pen.fillText(`${time.toFixed(2)} s`, x + 6, y + 15);
      const hen = view.coop.hens.get(order.kip)!;
      const { x: hx, z: hz, yaw, speed } = hen.walker;
      track.push(`${time.toFixed(2)} ${hen.where} x ${hx.toFixed(2)} z ${hz.toFixed(2)} yaw ${yaw.toFixed(2)} snelheid ${speed.toFixed(2)} hoog ${hen.rig.air.toFixed(3)}`);
    }
    document.body.append(sheet);
    return { sounds: heard, track };
  },
  /** Wat de kippen kosten, gezien vanaf het kleed: rekentijd, tekenen met en zonder kippen, en het maken van hun veren. */
  async meten({ kip }: Order): Promise<string[]> {
    const order = { kip, stuk: 'rij' };
    time = -9;
    view.setMap(garden);
    while (!view.coop.isComplete) {
      step(order, DT, false);
      await new Promise((done) => setTimeout(done));
    }
    bakeAll();
    for (let i = 0; i < 30; i++) step(order, DT, true);
    const middle = (all: number[]) => all.sort((a, b) => a - b)[all.length >> 1]!;
    const renderer = view['renderer'] as THREE.WebGLRenderer;
    const gl = renderer.getContext();
    const timed = (job: () => void) => {
      const from = performance.now();
      job();
      return performance.now() - from;
    };
    let { state } = stateOf(order, DT);
    const move = (choice: GameChoice) => {
      const all = Array.from({ length: 600 }, () => timed(() => view.updateCoop({ ...state, choice }, ears, DT)));
      const total = all.reduce((sum, ms) => sum + ms, 0) / all.length;
      return `gemiddeld ${total.toFixed(3)} ms, het traagste beeld ${Math.max(...all).toFixed(2)} ms`;
    };
    const lines = [`bewegen, alles in rust: ${move(kip)}`, `bewegen, net gewisseld: ${move(CHOICES.find((id) => id !== kip)!)}`, `en weer terug: ${move(kip)}`];
    renderer.info.autoReset = false;
    const draw = (name: string, shows: boolean) => {
      const times: number[] = [];
      const counts = { calls: 0, triangles: 0 };
      for (let i = 0; i < 60; i++) {
        view.updateCoop(state, ears, DT);
        view.coop.root.visible = shows;
        renderer.info.reset();
        times.push(timed(() => {
          view.render(DT, true);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        }));
        counts.calls += renderer.info.render.calls / 60;
        counts.triangles += renderer.info.render.triangles / 60;
      }
      lines.push(`${name}: ${Math.round(counts.calls)} tekenopdrachten, ${Math.round(counts.triangles / 1000)} duizend driehoeken, ${middle(times).toFixed(1)} ms per beeld (met de schaduw erbij)`);
    };
    draw('zonder kippen', false);
    draw('met kippen', true);
    if (kip === 'tournament') {
      // Het langste toernooi: zes kippen die rondrennen.
      state = { ...state, games: chosenGames() };
      lines.push(`bewegen, toernooi: ${move(kip)}`);
      draw('toernooi, iedereen rent rond', true);
      state = { ...state, games: [] };
      move(kip);
      draw('en weer rustig', true);
    }
    renderer.info.autoReset = true;
    allHens.forEach((shapes, i) => {
      const again = new Gradual(shapes['make'] as () => Steps<unknown>);
      let longest = 0;
      const total = timed(() => {
        for (let isDone = false; !isDone;) longest = Math.max(longest, timed(() => { isDone = again.advance(); }));
      });
      lines.push(`veren maken, groep ${i + 1}: ${total.toFixed(0)} ms, langste stap ${longest.toFixed(1)} ms`);
    });
    return lines;
  },
};
Object.assign(window, { kippen: api });

const order: Order | null = query.has('kip') ? { kip: query.get('kip') as GameChoice, stuk: query.get('stuk') ?? 'start' } : null;
if (order) {
  time = -2;
  let last = performance.now();
  const loop = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    step(order, dt, true);
    if (time > Number(query.get('duur') ?? 14)) {
      time = -2;
      playing = null;
      view.setMap(garden);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
