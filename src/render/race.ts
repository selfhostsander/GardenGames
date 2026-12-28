import * as THREE from 'three';
import { bakeGarden } from './bake';
import { buildGround } from './raceGround';
import { buildObjects, buildPlants, buildSurroundings } from './raceObjects';
import { buildShed } from './raceShed';
import { lighten, slice } from './yard/kit';

/** Hoe ver de schuurdeuren opendraaien, en hoeveel seconden dat duurt. */
const DOOR_ANGLE = 1.9;
const DOOR_TIME = 0.8;

export interface RaceView {
  root: THREE.Group;
  setDoor(open: boolean): void;
  update(dt: number): void;
}

/** De Racetuin, met alles wat stilstaat samengevoegd. De tuin is groot, dus wat achter je rug staat wordt niet getekend. */
export function buildRace(): RaceView {
  const { hinges, ...view } = buildRaceParts();
  bakeGarden(view.root, hinges);
  slice(view.root);
  lighten(view.root, hinges);
  return view;
}

/** Elk voorwerp nog los en met zijn naam, voor de tests. */
export function buildRaceParts(): RaceView & { hinges: THREE.Group[] } {
  const root = new THREE.Group();
  root.name = 'Racetuin';
  buildGround(root);
  const doors = buildShed(root);
  buildObjects(root);
  buildPlants(root);
  buildSurroundings(root);

  let wanted = 0;
  let opened = 0;
  return {
    root,
    hinges: doors.map(({ hinge }) => hinge),
    setDoor: (open) => (wanted = Number(open)),
    update: (dt) => {
      if (opened === wanted) return;
      opened = wanted > opened ? Math.min(1, opened + dt / DOOR_TIME) : Math.max(0, opened - dt / DOOR_TIME);
      const turn = (1 - Math.cos(opened * Math.PI)) / 2;
      for (const { hinge, side } of doors) hinge.rotation.y = side * turn * DOOR_ANGLE;
    },
  };
}
