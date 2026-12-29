import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { layout } from '../maps/layout';
import { cloth } from '../maps/gardenThings';
import { BOUNCE_LIMIT, type HighJump } from '../sim/trampoline';
import { boardFace, sharp } from './bowls';
import { craft, screwHead, shaded } from './joinery';
import { inMetres, slab } from './metric';
import { PALETTE } from './palette';
import { plain, surface } from './surface';
import { TextBoard, seededRandom } from './textures';

/** De meetlat steekt boven de schutting uit, tot net boven de hoogste sprong. */
const LATH = { width: 0.075, thick: 0.02, height: cloth.height(0) + BOUNCE_LIMIT + 0.16 };
const PLATE = { width: 0.56, height: 0.17, thick: 0.016, tip: 0.07 };
/** Hoe stijf het bordje veert als het naar een nieuw record schuift, en hoe snel dat stopt. */
const [STIFFNESS, DAMPING] = [70, 9];

/** Naast de hangmat op de schutting, maar niet op een paal. */
function place(): number {
  const { bounds, hammock } = layout;
  const gap = (bounds.maxZ - bounds.minZ) / 5;
  const post = bounds.minZ + Math.round((hammock.z - bounds.minZ) / gap) * gap;
  return Math.abs(hammock.z - post) < 0.2 ? post - 0.2 : hammock.z;
}

const meters = (height: number) => `${height.toFixed(2).replace('.', ',')} m`;

/** De meetlat op de schutting met het bordje van de hoogste sprong. De voorkant kijkt de tuin in. */
export class JumpMark {
  /** De lat zelf staat stil. */
  readonly root = new THREE.Group();
  /** Het bordje met de naam, dat omhoog schuift. */
  readonly sign = new THREE.Group();
  private readonly text = new TextBoard(320 * sharp(), 96 * sharp(), PALETTE.parchment, PALETTE.espresso);
  private shown: HighJump | null = null;
  private speed = 0;

  constructor() {
    this.root.position.set(layout.bounds.minX + 0.012, 0, place());
    this.root.rotation.y = Math.PI / 2;
    this.sign.position.set(0, cloth.height(0), LATH.thick / 2);
    this.sign.visible = false;
    this.sign.add(arrow(this.text));
    this.root.add(lath(), this.sign);
  }

  /** Null in een tuin waar nog niemand hoog gesprongen heeft. Elk beeld aanroepen mag. */
  show(highest: HighJump | null): void {
    if (highest === this.shown) return;
    this.shown = highest;
    if (!highest) {
      this.sign.position.y = cloth.height(0);
      this.speed = 0;
      this.sign.visible = false;
      return;
    }
    // De naam blijft op één regel, dus met vaste spaties. Een lange naam krijgt kleinere letters.
    const name = highest.name.replaceAll(' ', '\u00a0');
    this.text.write([{ text: name, size: 0.5 * Math.min(1, 11 / name.length) }, { text: meters(highest.height), size: 0.36 }]);
    this.sign.visible = true;
  }

  update(dt: number, calm: boolean): void {
    if (!this.shown) return;
    const { sign } = this;
    const { height } = this.shown;
    if (sign.position.y === height) return;
    const steps = Math.ceil(dt / 0.01);
    for (let i = 0; i < steps; i++) {
      this.speed += ((height - sign.position.y) * STIFFNESS - this.speed * (calm ? 2 * Math.sqrt(STIFFNESS) : DAMPING)) * (dt / steps);
      sign.position.y += this.speed * (dt / steps);
    }
    sign.rotation.z = calm ? 0 : THREE.MathUtils.clamp(this.speed * 0.05, -0.2, 0.2);
    if (Math.abs(height - sign.position.y) < 0.001 && Math.abs(this.speed) < 0.01) {
      sign.position.y = height;
      sign.rotation.z = this.speed = 0;
    }
  }
}

/** Een ruwe lat met streepjes van krijt: om de tien centimeter een korte, en om de halve en hele meter een langere. */
function lath(): THREE.Group {
  const { root, add } = craft('meetlat');
  const random = seededRandom(88);
  const wood = slab(LATH.width, LATH.height, LATH.thick, 'up', 0.004).translate(0, LATH.height / 2, 0);
  add(shaded(wood, (_, y) => new THREE.Color().setScalar(y < 0.3 ? 0.78 : 1)), surface('hout', { tint: '#d9c8a8', vertexColors: true, grime: 0.3 }));
  const lines: THREE.BufferGeometry[] = [];
  for (let step = 7; step < LATH.height * 10 - 0.5; step++) {
    const long = step % 10 === 0 ? 0.064 : step % 5 === 0 ? 0.046 : 0.026;
    const line = inMetres(new THREE.PlaneGeometry(long * (0.93 + random() * 0.1), step % 10 === 0 ? 0.0085 : 0.0055), 'flat');
    lines.push(line.rotateZ((random() - 0.5) * 0.05).translate(LATH.width / 2 - 0.004 - long / 2, step / 10, LATH.thick / 2 + 0.0012));
  }
  add(mergeGeometries(lines), plain('#efeadd', 1, 0, { patches: 0.35 })).castShadow = false;
  const screws = [0.35, 1.02, 1.74].map((y) => screwHead(0.0065, random() * 3).translate(-0.018, y, LATH.thick / 2 + 0.0005));
  add(mergeGeometries(screws), plain('#8d8378', 0.42, 0.75, { vertexColors: true })).castShadow = false;
  return root;
}

/** Een plankje dat met zijn punt naar de lat wijst. De punt zit op de oorsprong. */
function arrow(text: TextBoard): THREE.Group {
  const { root, add } = craft('hoogste sprong');
  const { width, height, thick, tip } = PLATE;
  const outline = new THREE.Shape([[0, 0], [tip, height / 2], [width + tip, height / 2 - 0.004], [width + tip - 0.003, -height / 2], [tip, -height / 2 + 0.003]].map(([x, y]) => new THREE.Vector2(x, y)));
  const body = new THREE.ExtrudeGeometry(outline, { depth: thick, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 1 });
  add(inMetres(body, 'long'), surface('geverfdHout', { tint: '#b4553f' }));
  const [w, h] = [width - 0.03, height - 0.028];
  const plate = new THREE.PlaneGeometry(w, h);
  const { uv } = plate.attributes;
  for (let i = 0; i < uv!.count; i++) uv!.setXY(i, uv!.getX(i) * w, uv!.getY(i) * h);
  const [left, right] = [0.018, w - 0.018];
  add(plate, boardFace(text.texture, w, h, [[left, h / 2], [right, h / 2], [left, h / 2], [right, h / 2]], 21), tip + width / 2, 0, thick + 0.0042).castShadow = false;
  const heads = [left, right].map((x, i) => screwHead(0.0055, i * 1.4).translate(tip + 0.015 + x, 0, thick + 0.0046));
  add(mergeGeometries(heads), plain('#8d8378', 0.42, 0.75, { vertexColors: true })).castShadow = false;
  return root;
}
