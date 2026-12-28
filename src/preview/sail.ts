// Bekijkpagina voor tijdens het bouwen: zelf als dier door de Zeiltuin lopen, of er van boven op kijken.
// Openen via /zeiltuin.html. Deze pagina zit niet in de versie voor spelers.
import * as THREE from 'three';
import { Controls } from '../input/controls';
import { garden as lobby } from '../maps/garden';
import { reached, respawnAt } from '../maps/course';
import { parkourGarden, sail } from '../maps/sail';
import type { RoundMap } from '../maps/types';
import { toPose } from '../net/room';
import { SceneView } from '../render/scene';
import { ANIMALS, type AnimalKind } from '../sim/animals';
import { Bot } from '../sim/bot';
import { NO_EMOTE } from '../sim/emotes';
import { NO_INPUT, STEP, groundHeight, stepPigeon, type PigeonState } from '../sim/pigeon';

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = element<HTMLCanvasElement>('game');
const status = element('status');
const { bounds } = sail;

const view = new SceneView(canvas, lobby);
view.setMap(parkourGarden);
view.setShedDoor(true);
const scene = view.garden.root.parent as THREE.Scene;

interface Walker { state: PigeonState; bot: Bot }

/** Hoger dan het doek, zodat je ook daarop neergezet kunt worden. */
const HIGHEST = 3;
/** De tuin met of zonder baan, zoals je hem nu ziet. */
let map: RoundMap = parkourGarden;
const { course } = parkourGarden;

const standing = (x: number, z: number, yaw = 0): PigeonState => ({
  x, z, y: groundHeight(x, z, HIGHEST, sail.start.open), yaw, head: 0, vx: 0, vz: 0, vy: 0, peckLeft: 0, pecks: 0, slowLeft: 0, carries: false, life: 0, stamina: null, ...NO_EMOTE,
});

/** Plekken om naartoe te springen. */
const PLACES = {
  Terras: [1.6, 7.4, 0],
  'Op het doek': [4.4, 8.4, 0.8],
} as const;

let doorOpen = true;
let above = false;
let side: -1 | 0 | 1 = 1;
let kind = 0;
let jump = false;
let peck = false;
let player = standing(course.start.x, course.start.z, course.start.yaw);
/** Hoeveel controlepunten je hebt, met de finish erbij, en hoe lang je onderweg bent. */
let had = 0;
let time = 0;
const others: Walker[] = [[-1.4, 3.7], [1.8, -3.8], [-3, -1.2], [2, 7.5]].map(([x, z]) => ({
  state: standing(x!, z!), bot: new Bot(Math.random),
}));

const controls = new Controls(canvas);
controls.look.face(player.yaw);
controls.onJump = () => (jump = true);
controls.onPeck = () => (peck = true);
controls.onSwitchShoulder = () => (side = side === 1 ? -1 : 1);

for (const [name, [x, z, yaw]] of Object.entries(PLACES)) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = name;
  button.addEventListener('click', () => {
    player = standing(x, z, yaw);
    controls.look.face(yaw);
    view.jumpCamera(player.y);
    button.blur();
  });
  element('places').append(button);
}
/** Terug naar het laatste controlepunt, zoals na een val. */
function respawn(): void {
  const { x, z, yaw } = respawnAt(sail, course, had);
  player = standing(x, z, yaw);
  controls.look.face(yaw);
  view.jumpCamera(player.y);
}
function restart(): void {
  had = time = 0;
  respawn();
}
addEventListener('keydown', ({ code }) => { if (code === 'KeyR') respawn(); });

const toggle = (id: string, action: () => void) => element(id).addEventListener('click', () => {
  action();
  element(id).blur();
});
toggle('animal', () => (kind = (kind + 1) % ANIMALS.length));
toggle('door', () => view.setShedDoor((doorOpen = !doorOpen)));
toggle('above', () => (above = !above));
toggle('begin', restart);
toggle('back', respawn);
toggle('course', () => view.setMap((map = map === sail ? parkourGarden : sail)));

const top = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 80);
/** De hele tuin met wat eromheen, recht van boven. */
function renderAbove(): void {
  const { innerWidth: w, innerHeight: h } = window;
  const half = Math.max((bounds.maxZ - bounds.minZ) / 2 + 3, ((bounds.maxX - bounds.minX) / 2 + 5) * (h / w));
  Object.assign(top, { left: (-half * w) / h, right: (half * w) / h, top: half, bottom: -half });
  top.position.set(0, 40, 0);
  top.up.set(0, 0, -1);
  top.lookAt(0, 0, 0);
  top.updateProjectionMatrix();
  const { fog } = scene;
  scene.fog = null;
  view['renderer'].render(scene, top);
  scene.fog = fog;
}

let last = performance.now();
let behind = 0;
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const walked = doorOpen ? map.start.open : map;
  for (behind += dt; behind >= STEP; behind -= STEP) {
    player = stepPigeon(player, { ...NO_INPUT, ...controls.movement(), yaw: controls.look.heading, jump, peck }, walked);
    jump = peck = false;
    for (const walker of others) walker.state = stepPigeon(walker.state, walker.bot.wander(walker.state, map), map);
    // De klok loopt vanaf het eerste ding op de baan tot de finish.
    if (map !== parkourGarden) continue;
    had = reached(sail, course, had, player);
    if (had <= course.checkpoints.length && (time > 0 || (player.vy === 0 && player.y > 0.3))) time += STEP;
  }
  const pose = (id: number, state: PigeonState, animal: AnimalKind) => ({
    ...toPose(id, state), kind: animal,
    // Tussen twee stapjes doorschuiven, anders schokt het beeld.
    x: state.x + state.vx * behind, z: state.z + state.vz * behind, y: Math.max(sail.terrain(state.x, state.z), state.y + state.vy * behind),
  });
  view.updateAnimals([
    pose(0, player, ANIMALS[kind]!.kind),
    ...others.map(({ state }, i) => pose(i + 1, state, ANIMALS[(i * 2 + 1) % ANIMALS.length]!.kind)),
  ], dt);
  view.updateFieldOfView(Math.hypot(player.vx, player.vz), dt);
  view.updateCamera(player.x, player.y, player.z, controls.look.heading, controls.look.pitch, side, dt);
  const count = course.checkpoints.length;
  const words = had > count ? 'Finish!' : `Controlepunt ${had} van ${count}`;
  const text = `${words} · ${Math.floor(time / 60)}:${(time % 60).toFixed(1).padStart(4, '0')}`;
  if (status.textContent !== text) status.textContent = text;
  if (above) renderAbove();
  else view.render(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
