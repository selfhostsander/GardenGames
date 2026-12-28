// Bekijkpagina voor tijdens het bouwen: kies een auto, een dier en een kleur, en laat ze op de plaats rijden.
// Openen via /autos.html. Slepen draait de camera, scrollen gaat dichterbij. Zit niet in de versie voor spelers.
import type * as THREE from 'three';
import { garden } from '../maps/garden';
import { createAnimal } from '../render/animals';
import { RaceCar } from '../render/cars/car';
import { SceneView } from '../render/scene';
import { ANIMALS, type AnimalKind } from '../sim/animals';
import { CAR_COLORS, CARS, type CarKind } from '../sim/cars';

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = element<HTMLCanvasElement>('game');
const view = new SceneView(canvas, garden);
const camera = view['camera'] as THREE.PerspectiveCamera;
const scene = view['scene'] as THREE.Scene;
const [carPick, animalPick] = [element<HTMLSelectElement>('car'), element<HTMLSelectElement>('animal')];
for (const [pick, list] of [[carPick, CARS], [animalPick, ANIMALS]] as const) pick.append(...list.map(({ kind, name }) => new Option(name, kind)));

const PLACE = { x: 0, z: 2.4 };
let color = 0;
let car: RaceCar | null = null;

/** Zet de gekozen auto neer en ruimt de vorige op. */
function choose(): void {
  car?.dispose();
  const kind = carPick.value as CarKind;
  const animal = animalPick.value as AnimalKind;
  car = new RaceCar({ kind, color: CAR_COLORS[color]!, number: color + 1 });
  car.enter(createAnimal(animal), animal);
  car.root.position.set(PLACE.x, garden.terrain(PLACE.x, PLACE.z) + 0.02, PLACE.z);
  scene.add(car.root);
  element('about').textContent = CARS.find((each) => each.kind === kind)!.about;
}
for (const pick of [carPick, animalPick]) pick.addEventListener('change', choose);
element('colors').append(...CAR_COLORS.map((tone, i) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.style.background = tone;
  button.setAttribute('aria-label', `Kleur ${i + 1}`);
  button.addEventListener('click', () => {
    color = i;
    choose();
  });
  return button;
}));

const on = { drive: true, left: false, right: false, boost: false, brake: false };
const show = () => { for (const [id, value] of Object.entries(on)) element(id).setAttribute('aria-pressed', String(value)); };
for (const id of Object.keys(on) as (keyof typeof on)[]) element(id).addEventListener('click', () => {
  on[id] = !on[id];
  if (id === 'left' && on.left) on.right = false;
  if (id === 'right' && on.right) on.left = false;
  show();
});
let hop = 0;
element('hop').addEventListener('click', () => (hop = 1));

let [yaw, pitch, far] = [0.5, 0.25, 1.7];
canvas.addEventListener('pointermove', (event) => {
  if (!event.buttons) return;
  yaw -= event.movementX * 0.006;
  pitch = Math.min(1.3, Math.max(0.02, pitch + event.movementY * 0.006));
});
canvas.addEventListener('wheel', (event) => (far = Math.min(4, Math.max(0.8, far * (1 + event.deltaY * 0.001)))), { passive: true });

/** Loopt rustig naar de gewenste waarde toe. */
const state = { steer: 0, boost: 0, speed: 0, roll: 0, time: 0 };
const near = (from: number, to: number, share: number) => from + (to - from) * Math.min(1, share);

choose();
show();
let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  state.time += dt;
  state.steer = near(state.steer, (Number(on.left) - Number(on.right)) * 0.38, dt * 7);
  state.boost = near(state.boost, Number(on.boost), dt * 8);
  state.speed = near(state.speed, on.brake ? 0 : on.drive ? 3 + state.boost * 3 : 0, dt * 3);
  state.roll += state.speed * dt;
  hop = Math.max(0, hop - dt * 1.4);
  const rough = Math.sin(state.roll * 5) * 0.004 * Math.min(1, state.speed / 3);
  car?.pose({
    ...state, tilt: state.steer * 0.25 * Math.min(1, state.speed / 3), brake: on.brake,
    bounce: rough + Math.sin((1 - hop) * 20) * hop * hop * 0.025,
  });
  car?.update(dt);
  const y = garden.terrain(PLACE.x, PLACE.z) + 0.3;
  camera.position.set(PLACE.x + Math.sin(yaw) * Math.cos(pitch) * far, y + Math.sin(pitch) * far, PLACE.z + Math.cos(yaw) * Math.cos(pitch) * far);
  camera.lookAt(PLACE.x, y, PLACE.z);
  view.updateAnimals([], dt);
  view.render(dt, true);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
