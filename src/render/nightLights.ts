import * as THREE from 'three';
import { nightSpots } from '../maps/nightSpots';
import type { GameMap } from '../maps/types';
import { bakeGarden } from './bake';
import { indoorsOf } from './houseRooms';
import { bulb } from './lamps';
import type { Glow } from './lampField';
import { lightsIn, shines } from './lights';
import { craft, lathe } from './joinery';
import { drum } from './metric';
import { clearGlass } from './panes';
import { Slowly, type Work } from './slowly';
import { plain } from './surface';

/** Een klein lampje op een steel: een dopje, glas en een peertje. De onderkant staat op de oorsprong. */
function stake(high: number): THREE.Group {
  const { root, add } = craft('prikspot');
  const iron = plain('#26282a', 0.45, 0.7);
  add(drum(0.008, 0.006, high, 8).translate(0, high / 2, 0), iron);
  add(lathe([[0, 0], [0.036, 0], [0.04, 0.008], [0.036, 0.014], [0, 0.014]], 16).translate(0, high, 0), iron);
  add(drum(0.034, 0.034, 0.13, 16, true).translate(0, high + 0.075, 0), clearGlass({ dirt: 0.3 }));
  add(lathe([[0.046, 0], [0.05, 0.004], [0.03, 0.026], [0.008, 0.036], [0, 0.036]], 16).translate(0, high + 0.138, 0), iron);
  const light = bulb();
  light.position.y = high + 0.14;
  root.add(light);
  return root;
}

/** Zo hoog hangt het peertje, en zoveel licht geeft het. */
const [HIGH, BRIGHT] = [0.4, 1.5];

/** Zet 's avonds lampjes neer in een tuin die er zelf te weinig heeft. Overdag staan ze er niet. */
export class NightLights {
  private readonly built = new Slowly<THREE.Group>();
  private shown: THREE.Group | null = null;
  /** Waar het licht in de tuin die er nu is vandaan komt. Dat rekenen begint al voordat je de lampjes ziet. */
  glows: readonly Glow[] = [];

  /** Geeft terug of ze er zijn. Zonder `hurry` worden ze in stukjes gemaakt, anders hapert het als het donker wordt. */
  show(map: GameMap, lamps: number, scene: THREE.Scene, hurry: boolean): boolean {
    const group = lamps > 0 ? this.built.get(map.id, () => this.build(map, scene), hurry) : null;
    if (this.shown && this.shown !== group) this.shown.visible = false;
    if (group) group.visible = lamps > 0.3;
    this.glows = (group?.userData.own as Glow[] | undefined) ?? [];
    this.shown = group;
    return group !== null;
  }

  private *build(map: GameMap, scene: THREE.Scene): Work<THREE.Group> {
    const group = new THREE.Group();
    group.name = 'nachtlampjes';
    const spots = nightSpots(map, lightsIn(scene).map(({ at }) => at));
    yield;
    const model = stake(HIGH);
    for (const { x, z } of spots) {
      const lamp = model.clone();
      lamp.position.set(x, map.terrain(x, z), z);
      shines(lamp, new THREE.Vector3(0, HIGH + 0.06, 0), BRIGHT);
      group.add(lamp);
    }
    for (const { at: [x, y, z], isEvening } of indoorsOf(map)?.lamps ?? []) {
      if (!isEvening) continue;
      // Een peertje aan een kort snoer, waar binnen overdag geen lamp nodig is.
      const { root, add } = craft('peertje aan snoer');
      add(drum(0.004, 0.004, 0.2, 6).translate(0, 0.16, 0), plain('#26282a', 0.6));
      const light = bulb();
      light.position.y = 0.09;
      root.add(light);
      root.position.set(x, y, z);
      group.add(root);
    }
    yield;
    // Alles van hetzelfde materiaal wordt één ding, dus een paar tekenopdrachten voor de hele tuin.
    bakeGarden(group, []);
    group.userData.own = group.userData.lights;
    delete group.userData.lights;
    group.visible = false;
    scene.add(group);
    return group;
  }
}
