import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { garden } from '../maps/garden';
import { CAGE, layout } from '../maps/layout';
import { CHOICES, choiceName, type GameChoice } from '../sim/modes';
import type { BowlGlow } from './bowlGlow';
import { DISH } from './hens/hen';
import type { CageDoor } from './hens/world';
import { stand } from './joinery';
import { markLoose } from './loose';
import { drum, slab } from './metric';
import { PALETTE } from './palette';
import { plain, surface } from './surface';
import { TextBoard } from './textures';

/** Bij elke kooi hoort een kleur: die van het voerbakje, het bordje en het hout. */
export const CAGE_COLORS: Record<GameChoice, string> = {
  impostor: PALETTE.steel, petryk: PALETTE.purple, hide: PALETTE.sage, ffa: PALETTE.pink, tag: PALETTE.orange, light: PALETTE.teal, race: PALETTE.olive, parkour: PALETTE.navy, tournament: PALETTE.burgundy,
};

/** De opening voor het deurtje, vanaf de bodem van de bak: breed, hoog, en waar het scharnier zit. */
export const DOOR = { width: 0.56, height: 0.58, hinge: CAGE.tray + 0.6 } as const;

/** Wat een kooi laat horen. */
export type CageSound = 'slot' | 'deur-open' | 'deur-dicht';

/** Eén kooi die beweegt: het slotje springt open, het deurtje klapt omhoog, of valt weer dicht. */
export class Cage implements CageDoor {
  wants = false;
  open = 0;
  private speed = 0;

  constructor(private readonly hatch: THREE.Object3D) {}

  /** Meteen in de goede stand, voor wie net binnenkomt. */
  snap(): void {
    [this.open, this.speed] = [Number(this.wants), 0];
    this.turn();
  }

  /** `say` laat iets horen bij deze kooi. */
  update(dt: number, _calm: boolean, say: (sound: CageSound) => void): void {
    if (this.wants && this.open === 0) {
      say('slot');
      say('deur-open');
    }
    if (this.wants) this.speed = 3.2 * (1 - this.open) + 0.4;
    else this.speed -= 7 * dt;
    const before = this.open;
    this.open = Math.min(1, Math.max(0, this.open + this.speed * dt));
    if (this.open === 0 && before > 0) say('deur-dicht');
    if (this.open === 0 || this.open === 1) this.speed = 0;
    if (before !== this.open) this.turn();
  }

  private turn(): void {
    this.hatch.rotation.x = -this.open * 1.75;
  }
}

export interface CageRow {
  root: THREE.Group;
  cages: Record<GameChoice, Cage>;
  /** Alles wat beweegt, en dus niet met de rest van de tuin samengevoegd mag worden. */
  moving: THREE.Object3D[];
}

/** De rij kooien, elk op zijn plek uit de map. `glow` laat oplichten waar je bij staat. */
export function cageRow(glow: BowlGlow): CageRow {
  const root = new THREE.Group();
  const cages = {} as Record<GameChoice, Cage>;
  const moving: THREE.Object3D[] = [];
  const { width: w, depth: d, height: h, tray } = CAGE;
  const [wire, straw] = [plain('#9aa0a4', 0.4, 0.8), plain('#b8964e', 0.95)];
  for (const id of CHOICES) {
    const at = layout.cages[id];
    const cage = new THREE.Group();
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = 'kippenhok';
      mesh.castShadow = mesh.receiveShadow = true;
      cage.add(mesh);
      return mesh;
    };
    const wood = glow.paint(id, 'geverfdHout', { tint: CAGE_COLORS[id] });
    add(mergeGeometries([
      slab(w, tray - 0.02, d).translate(0, (tray - 0.02) / 2, 0),
      slab(w, 0.03, d).translate(0, h - 0.015, 0),
      ...[-1, 1].flatMap((a) => [-1, 1].map((b) => slab(0.03, h - 0.02, 0.03).translate(a * (w / 2 - 0.015), h / 2, b * (d / 2 - 0.015)))),
      slab(w, h - tray - DOOR.height, 0.02).translate(0, (h + tray + DOOR.height) / 2, d / 2 - 0.01),
    ]), wood);
    add(slab(w - 0.04, 0.02, d - 0.04).translate(0, tray - 0.01, 0), straw);
    add(drum(DISH.radius, DISH.radius * 0.8, DISH.height, 16).translate(DISH.right, tray + DISH.height / 2, DISH.front), wood);
    const bars = [];
    for (let i = 1; i < 12; i++) {
      for (const side of [-1, 1]) bars.push(drum(0.004, 0.004, h - tray, 5).translate(side * (w / 2 - 0.015), (h + tray) / 2, -d / 2 + (i * d) / 12));
      bars.push(drum(0.004, 0.004, h - tray, 5).translate(-w / 2 + (i * w) / 12, (h + tray) / 2, -d / 2 + 0.015));
    }
    add(mergeGeometries(bars), wire);

    const text = new TextBoard(512, 96, PALETTE.parchment, PALETTE.espresso);
    text.write([{ text: choiceName(id), size: 0.62 }]);
    const plate = add(new THREE.PlaneGeometry(0.5, 0.094), new THREE.MeshStandardMaterial({ map: text.texture, roughness: 0.8 }));
    plate.position.set(0, h - 0.055, d / 2 + 0.002);

    const hatch = markLoose(new THREE.Group(), 'hatch');
    hatch.position.set(0, DOOR.hinge, d / 2 - 0.012);
    const rods = Array.from({ length: 9 }, (_, i) => drum(0.004, 0.004, DOOR.height, 5).translate((i / 8 - 0.5) * DOOR.width, -DOOR.height / 2, 0));
    const front = new THREE.Mesh(mergeGeometries([...rods, ...[0, -DOOR.height].map((y) => slab(DOOR.width, 0.012, 0.012).translate(0, y, 0))]), surface('zink'));
    front.name = 'kippenhok';
    const lock = new THREE.Mesh(slab(0.05, 0.05, 0.016).translate(0, -DOOR.height + 0.05, 0.012), plain('#c9962f', 0.35, 0.8));
    lock.name = 'kippenhok';
    for (const part of [front, lock]) part.castShadow = true;
    hatch.add(front, lock);
    cage.add(hatch);
    moving.push(hatch);
    cages[id] = new Cage(hatch);
    root.add(stand(cage, at, garden.terrain(at.x, at.z)));
  }
  return { root, cages, moving };
}
