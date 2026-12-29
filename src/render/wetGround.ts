import * as THREE from 'three';
import { layout } from '../maps/layout';

/** Zoveel vakjes per meter heeft de kaart, en na zoveel seconden is het gras weer droog. */
const PER_METER = 8;
const DRY_TIME = 24;
/** Zo vaak per seconde krijgt de videokaart hooguit een nieuwe kaart. */
const RATE = 12;

const { minX, maxX, minZ, maxZ } = layout.bounds;
const [COLUMNS, ROWS] = [(maxX - minX) * PER_METER, (maxZ - minZ) * PER_METER];

const map = new THREE.DataTexture(new Uint8Array(COLUMNS * ROWS), COLUMNS, ROWS, THREE.RedFormat);
map.magFilter = map.minFilter = THREE.LinearFilter;
map.needsUpdate = true;

/** Waar het gras nat is. De shader van het gazon verwijst hiernaar; in een andere tuin is de kaart leeg. */
export const WET_GROUND = { wetGround: { value: map } };
export const WET_GROUND_GLSL = /* glsl */`
uniform sampler2D wetGround;
float wetAt( vec2 at ) { return textureLod( wetGround, ( at - vec2( ${minX.toFixed(1)}, ${minZ.toFixed(1)} ) ) / vec2( ${(maxX - minX).toFixed(1)}, ${(maxZ - minZ).toFixed(1)} ), 0.0 ).r; }`;

/** Donkere, natte plekken in het gras die langzaam opdrogen. */
export class WetGround {
  private readonly wet = new Float32Array(COLUMNS * ROWS);
  private readonly data = map.image.data as Uint8Array;
  private isWet = false;
  private waited = 0;

  /** Water op het gras. `amount` telt op tot het gras niet natter kan. */
  splash(x: number, z: number, radius: number, amount: number): void {
    this.isWet = true;
    const [column, row, reach] = [(x - minX) * PER_METER - 0.5, (z - minZ) * PER_METER - 0.5, radius * PER_METER];
    for (let j = Math.max(0, Math.ceil(row - reach)); j <= Math.min(ROWS - 1, row + reach); j++) {
      for (let i = Math.max(0, Math.ceil(column - reach)); i <= Math.min(COLUMNS - 1, column + reach); i++) {
        const far = Math.hypot(i - column, j - row) / reach;
        if (far >= 1) continue;
        const at = j * COLUMNS + i;
        this.wet[at] = Math.min(1, this.wet[at]! + amount * (1 - far * far));
      }
    }
  }

  update(dt: number): void {
    if (!this.isWet) return;
    this.waited += dt;
    if (this.waited < 1 / RATE) return;
    const dries = this.waited / DRY_TIME;
    this.waited = 0;
    this.isWet = false;
    this.wet.forEach((wet, i) => {
      if (wet <= 0) return;
      this.wet[i] = Math.max(0, wet - dries);
      this.data[i] = Math.round(this.wet[i]! * 255);
      this.isWet = true;
    });
    map.needsUpdate = true;
  }

  clear(): void {
    this.wet.fill(0);
    this.data.fill(0);
    map.needsUpdate = true;
    this.isWet = false;
  }
}
