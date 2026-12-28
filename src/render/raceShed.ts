import * as THREE from 'three';
import { raceLayout } from '../maps/raceLayout';
import type { Indoors } from './rooms';
import { buildWindow } from './panes';
import { surface } from './surface';
import { CREAM, around, block, cladding, darkWood, flat, group, oldWood, paint, put, timber, toned, wood, type Hole } from './yard/kit';
import { flatRoof, ledgedDoor, side, type Door } from './yard/sheds';

const { shed } = raceLayout;
const { minX, maxX, minZ, maxZ, wall, height, eaves, door } = shed;
const TURN = Math.PI / 2;

/** Het licht in de schuur. Dat wordt één keer uitgerekend, dus de deur telt altijd mee, open of dicht. */
export const RACE_SHED_LIGHT: Indoors = {
  rooms: [{ min: [minX + wall, 0, minZ + wall], max: [maxX - wall, height, maxZ - wall], wall, walls: '#8d7a62', floor: '#8a867e' }],
  daylight: [{ axis: 'z', at: maxZ - wall, from: door.x - door.width / 2, to: door.x + door.width / 2, bottom: 0, top: door.height, strength: 1.1, shine: 0, sunny: wall }],
  lamps: [{ at: [door.x, 2.1, 2.6], color: '#ffd09a', strength: 0.4 }],
  solids: [],
};

/** Het vrijstaande schuurtje met het platte dak, waar iedereen begint. Geeft de twee deuren terug. */
export function buildShed(root: THREE.Object3D): Door[] {
  const shedRoot = group(root, 'schuur');
  const [w, d] = [maxX - minX, maxZ - minZ];
  const inner = { minX: minX + wall, maxX: maxX - wall, minZ: minZ + wall, maxZ: maxZ - wall };
  const opening: Hole = { left: door.x - door.width / 2 - minX, right: door.x + door.width / 2 - minX, low: 0, high: door.height };
  const cream = paint(CREAM);
  (['zuid', 'oost', 'noord', 'west'] as const).forEach((which, i) => {
    const along = which === 'zuid' || which === 'noord';
    const long = along ? w : d;
    const holes = which === 'zuid' ? [opening] : [];
    // Buiten donkere planken, binnen verweerde. Ertussen een dichte muur.
    const out = side(shedRoot, 'schuur', shed, which);
    put(out, cladding({ width: long, height, way: 'up', each: 0.17, thick: 0.02, holes, seed: 80 + i, tones: [0.75, 1.1], damp: 0.3 }), darkWood(), 0, 0, -0.02);
    for (const { left, right, low, high } of around(long, height, holes)) put(out, new THREE.BoxGeometry(right - left, high - low, wall - 0.08).translate((left + right) / 2, (low + high) / 2, -wall / 2), darkWood());
    for (const end of [0, 1]) put(out, timber(0.1, height, 0.024, 'up'), cream, end ? long - 0.04 : 0.04, height / 2, 0.012);
    const shift = wall;
    const inside = side(shedRoot, 'schuur', inner, which, true);
    const reach = long - 2 * wall;
    put(inside, cladding({ width: reach, height, way: 'along', each: 0.18, thick: 0.02, holes: holes.map((hole) => ({ ...hole, left: long - shift - hole.right, right: long - shift - hole.left })), seed: 90 + i, tones: [0.7, 1.05], damp: 0.2, longest: 3 }), oldWood(), 0, 0, -0.02);
    if (which !== 'zuid') {
      const pane = flat(buildWindow({ width: 1.3, height: 0.75, columns: 2, color: CREAM, sill: false, style: 'keuken', seed: 40 + i, curtains: 0 }));
      pane.position.set(long / 2, 1.6, 0);
      out.add(pane);
    }
  });
  // Het kozijn om de deur.
  const front = group(shedRoot, 'schuur', door.x, 0, maxZ);
  for (const end of [-1, 1]) put(front, timber(0.09, door.height + 0.09, 0.03, 'up'), cream, end * (door.width / 2 + 0.045), (door.height + 0.09) / 2, 0.014);
  put(front, timber(door.width, 0.09, 0.03, 'long'), cream, 0, door.height + 0.045, 0.014);

  flat(put(shedRoot, block(minX + 0.05, maxX - 0.05, -0.05, 0.012, minZ + 0.05, maxZ - 0.02), surface('beton')));
  const ceiling = cladding({ width: w - 0.2, height: d - 0.2, way: 'along', each: 0.16, thick: 0.02, seed: 95, tones: [0.7, 0.95], damp: 0 }).rotateX(TURN);
  put(shedRoot, ceiling, wood(), minX + 0.1, height - 0.002, minZ + 0.1);
  for (let z = minZ + 0.9; z < maxZ - 0.4; z += 1.05) put(shedRoot, toned(timber(w - 2 * wall, 0.14, 0.07, 'long'), 0.75), wood(), (minX + maxX) / 2, height - 0.09, z);
  flatRoof(shedRoot, { minX: minX - eaves, maxX: maxX + eaves, minZ: minZ - eaves, maxZ: maxZ + eaves }, height, cream, 0.2);

  return ([-1, 1] as const).map((hand): Door => {
    const hinge = group(root, 'schuurdeur', door.x + (hand * door.width) / 2, 0.02, maxZ - 0.03);
    const leaf = group(hinge, 'schuurdeur', (-hand * door.width) / 4);
    ledgedDoor(leaf, door.width / 2 - 0.01, door.height - 0.03, '#3f6f86', hand, 20 + hand);
    return { hinge, side: hand };
  });
}
