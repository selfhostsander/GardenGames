// Bekijkpagina voor tijdens het bouwen: zelf als dier door de Tarwetuin lopen, of er van boven op kijken.
// Openen via /tarwetuin.html. Deze pagina zit niet in de versie voor spelers.
import * as THREE from 'three';
import { Controls } from '../input/controls';
import { garden as lobby } from '../maps/garden';
import { wheat } from '../maps/wheat';
import { toPose } from '../net/room';
import { SceneView } from '../render/scene';
import { ANIMALS, type AnimalKind } from '../sim/animals';
import { Bot } from '../sim/bot';
import { NO_EMOTE } from '../sim/emotes';
import { NO_INPUT, STEP, stepPigeon, type PigeonState } from '../sim/pigeon';

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = element<HTMLCanvasElement>('game');
const { bounds } = wheat;

const view = new SceneView(canvas, lobby);
view.setMap(wheat);
const scene = view.garden.root.parent as THREE.Scene;

interface Walker { state: PigeonState; bot: Bot }

const standing = (x: number, z: number, yaw = 0): PigeonState => ({
  x, z, y: wheat.terrain(x, z), yaw, head: 0, vx: 0, vz: 0, vy: 0, peckLeft: 0, pecks: 0, slowLeft: 0, carries: false, life: 0, stamina: null, ...NO_EMOTE,
});

/** Plekken om naartoe te springen. */
const PLACES = {
  Start: [31.4, 0, Math.PI / 2],
  Halverwege: [0, 0, Math.PI / 2],
  Finish: [-28, 1.5, Math.PI / 2],
  'Bij het meisje': [-31, 2.2, 1.2],
  Staldeuren: [36.5, 0, Math.PI / 2],
} as const;

let doorOpen = false;
let above = false;
/** Waar het meisje naartoe draait, en hoe ver ze al is. */
let girlWants = 0;
let girlTurned = 0;
let side: -1 | 0 | 1 = 1;
let kind = 0;
let jump = false;
let peck = false;
let player = standing(...PLACES.Start);
const others: Walker[] = [[20, -2], [12, 3], [4, -5], [-6, 2], [-15, -3], [-24, 4]].map(([x, z]) => ({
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
const toggle = (id: string, action: () => void) => element(id).addEventListener('click', () => {
  action();
  element(id).blur();
});
toggle('animal', () => (kind = (kind + 1) % ANIMALS.length));
toggle('door', () => view.setShedDoor((doorOpen = !doorOpen)));
toggle('above', () => (above = !above));
toggle('girl', () => (girlWants = 1 - girlWants));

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
  const walked = doorOpen ? wheat.start.open : wheat;
  for (behind += dt; behind >= STEP; behind -= STEP) {
    player = stepPigeon(player, { ...NO_INPUT, ...controls.movement(), yaw: controls.look.heading, jump, peck }, walked);
    jump = peck = false;
    for (const walker of others) walker.state = stepPigeon(walker.state, walker.bot.wander(walker.state, wheat), wheat);
  }
  const pose = (id: number, state: PigeonState, animal: AnimalKind) => ({
    ...toPose(id, state), kind: animal,
    // Tussen twee stapjes doorschuiven, anders schokt het beeld.
    x: state.x + state.vx * behind, z: state.z + state.vz * behind, y: Math.max(wheat.terrain(state.x, state.z), state.y + state.vy * behind),
  });
  view.updateAnimals([
    pose(0, player, ANIMALS[kind]!.kind),
    ...others.map(({ state }, i) => pose(i + 1, state, ANIMALS[(i * 2 + 1) % ANIMALS.length]!.kind)),
  ], dt);
  view.updateFieldOfView(Math.hypot(player.vx, player.vz), dt);
  view.updateCamera(player.x, player.y, player.z, controls.look.heading, controls.look.pitch, side, dt);
  girlTurned = THREE.MathUtils.clamp(girlTurned + Math.sign(girlWants - girlTurned) * dt * 1.6, 0, 1);
  if (Math.abs(girlWants - girlTurned) < 0.03) girlTurned = girlWants;
  view.setGirl(girlTurned, girlTurned ** 4);
  view.setWallClock(`${Math.floor(now / 60000)}:${String(Math.floor(now / 1000) % 60).padStart(2, '0')}`);
  if (above) renderAbove();
  else view.render(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
