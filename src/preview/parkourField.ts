import { withCourse } from '../maps/course';
import { parkourCourse } from '../maps/parkourCourse';
import { createTerrain } from '../maps/terrain';
import type { GameMap } from '../maps/types';

/** Een leeg testveld met dezelfde maten als de parkourtuin: glooiend gras, een vlonder en een terras. Voor de tests en de foto's. */
const bounds = { minX: -6, maxX: 6, minZ: -10, maxZ: 10 };
const hills = createTerrain([
  { x: -2.5, z: -1.5, height: 0.3, radius: 5 },
  { x: 3, z: 2, height: 0.25, radius: 4 },
]);

export const emptyField: GameMap = {
  id: 'parkourveld',
  bounds,
  terrain: (x, z) => (z > 6 || z < -6.5 ? 0 : hills(x, z)),
  colliders: [{ kind: 'box', x: 0.5, z: -8.25, halfW: 3.5, halfD: 1.75, height: 0.15 }],
  interactables: [],
  spawn: { ...parkourCourse.start, radius: 0.8 },
};

export const parkourField: GameMap = withCourse(emptyField, parkourCourse);
