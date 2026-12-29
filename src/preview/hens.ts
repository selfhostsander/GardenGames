// Bekijkpagina voor de kippen uit de kooien. Speelt een klein toneelstukje na, zodat je beweging kunt beoordelen.
// Los te openen via /kippen.html?kip=race&stuk=heen, of als strook met beelden via `npm run kippen`. Zit niet in de versie voor spelers.
import * as THREE from 'three';
import type { HenSound } from '../audio/henSounds';
import { garden, layout } from '../maps/garden';
import { beforeCage } from '../maps/layout';
import { bakeAll } from '../render/baker';
import type { CoopEars } from '../render/hens/coop';
import type { HenGuest } from '../render/hens/world';
import { SceneView } from '../render/scene';
import { CHOICES, type GameChoice } from '../sim/modes';

type Place = readonly [number, number, number];

/** Wat er op welk moment gebeurt. De tijd telt vanaf nul; daarvoor staat alles al even op zijn plek. */
interface Play {
  /** Welk spel er gekozen is. `other` is een kip die er niets mee te maken heeft. */
  choice(time: number, hen: GameChoice, other: GameChoice): GameChoice;
  guests?(time: number, hen: { x: number; z: number }): readonly Partial<HenGuest>[];
  count?(time: number): number | null;
  from(hen: GameChoice): Place;
  to(hen: GameChoice): Place;
  view?: number;
  /** De camera kijkt met de kip mee, van zoveel meter opzij en omhoog. */
  follows?: Place;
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
  /** Elke 0,7 seconde een ander spel. */
  wissel: { choice: (t, hen, other) => (Math.floor(t / 0.7) % 2 ? other : hen), ...rug },
  rij: { choice: (_, hen) => hen, ...rug },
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

interface Order { kip: GameChoice; stuk: string; ander?: GameChoice }

function stateOf({ kip, stuk, ander }: Order) {
  const play = PLAYS[stuk];
  if (!play) throw new Error(`Er is geen stuk "${stuk}". Kies uit: ${Object.keys(PLAYS).join(', ')}`);
  if (!CHOICES.includes(kip)) throw new Error(`Er is geen kip "${kip}". Kies uit: ${CHOICES.join(', ')}`);
  const hen = view.coop.hens.get(kip);
  const guests = (play.guests?.(time, hen?.walker ?? henSpot) ?? []).map((guest, id): HenGuest => ({ id, x: 0, y: 0, z: 3, yaw: 0, pecks: 0, ready: false, ...guest }));
  return { play, hen, state: { choice: play.choice(time, kip, ander ?? (kip === 'tag' ? 'ffa' : 'tag')), ready: guests.filter(({ ready }) => ready).length, count: play.count?.(time) ?? null, round: null, guests } };
}

/** Eén stap verder. Alleen met `draws` komt er een beeld. */
function step(order: Order, dt: number, draws: boolean): void {
  time += dt;
  const { play, hen, state } = stateOf(order);
  view.updateAnimals(state.guests.map(({ ready: _, ...guest }) => ({ ...guest, speed: order.stuk === 'langs' ? 0.5 : 0 })), dt);
  const at = hen?.walker ?? henSpot;
  const [from, to] = [parse(query.get('van')), parse(query.get('naar'))];
  if (from ?? !play.follows) {
    camera.position.set(...(from ?? play.from(order.kip)));
    camera.lookAt(...(to ?? play.to(order.kip)));
  } else {
    const [x, y, z] = play.follows!;
    camera.position.set(at.x + x, y, at.z + z);
    camera.lookAt(at.x, 0.22, at.z);
  }
  camera.fov = Number(query.get('hoek') ?? play.view ?? 45);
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
    while (view.coop.hens.size < CHOICES.length) step(order, DT, false);
    bakeAll();
    const simulate = (until: number) => {
      while (time < until - 1e-6) {
        // Zonder beeld gaat dit veel sneller.
        time += DT;
        view.updateCoop(stateOf(order).state, ears, DT);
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
    if (time > Number(query.get('duur') ?? 14)) time = -2;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
