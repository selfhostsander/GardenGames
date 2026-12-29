import * as THREE from 'three';
import { GRAVITY } from '../../sim/pigeon';
import { finish } from '../surface';
import type { HenWorld } from './world';

interface Flake {
  at: THREE.Vector3;
  way: THREE.Vector3;
  turn: THREE.Euler;
  spin: THREE.Vector3;
  /** Seconden tot hij weg is. Nul is een vrije plek. */
  left: number;
  lies: boolean;
  size: number;
  odd: number;
}

export interface FlakeLook {
  count: number;
  colors: readonly string[];
  /** Breed en lang, in meters. */
  size: readonly [number, number];
  /** Zo snel dwarrelt het omlaag, in meters per seconde, en hoe ver het heen en weer gaat. */
  falls: number;
  sways: number;
  /** Zo lang blijft het, vallen en liggen samen. */
  lasts: number;
}

/**
 * Losse snippers die opvliegen, omlaag dwarrelen, op het gras blijven liggen en dan verdwijnen: confetti, of gras achter een
 * wiel. Een vast aantal in één tekenopdracht. Is er niets te zien, dan kost het niets.
 */
export class Flakes {
  readonly mesh: THREE.InstancedMesh;
  private readonly all: Flake[];
  private readonly spot = new THREE.Object3D();
  private next = 0;

  constructor(private readonly look: FlakeLook, private readonly random: () => number) {
    const material = finish(new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide }), { patches: 0 });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(...look.size).rotateX(-Math.PI / 2), material, look.count);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.name = 'snippers';
    const color = new THREE.Color();
    this.all = Array.from({ length: look.count }, (_, i) => {
      this.mesh.setColorAt(i, color.set(look.colors[i % look.colors.length]!));
      return { at: new THREE.Vector3(), way: new THREE.Vector3(), turn: new THREE.Euler(), spin: new THREE.Vector3(), left: 0, lies: false, size: 1, odd: random() };
    });
  }

  /** Gooit er een aantal op vanaf `at`, die kant op, met zoveel spreiding. */
  toss(count: number, at: THREE.Vector3, [x, y, z]: readonly [number, number, number], spread: number): void {
    const { random, look } = this;
    for (let i = 0; i < count; i++) {
      const flake = this.all[(this.next = (this.next + 1) % this.all.length)]!;
      flake.at.copy(at);
      flake.way.set(x + (random() - 0.5) * 2 * spread, y + (random() - 0.4) * spread, z + (random() - 0.5) * 2 * spread);
      flake.turn.set(random() * 6, random() * 6, random() * 6);
      flake.spin.set((random() - 0.5) * 16, (random() - 0.5) * 7, (random() - 0.5) * 16);
      Object.assign(flake, { left: look.lasts * (0.75 + random() * 0.5), lies: false, size: 0.75 + random() * 0.5, odd: random() });
    }
    this.mesh.visible = count > 0 || this.mesh.visible;
  }

  clear(): void {
    for (const flake of this.all) flake.left = 0;
    this.mesh.visible = false;
  }

  update(w: HenWorld): void {
    const { mesh, spot } = this;
    if (!mesh.visible) return;
    const { dt } = w;
    let alive = false;
    this.all.forEach((flake, i) => {
      if (flake.left > 0) {
        flake.left -= dt;
        alive = true;
        if (!flake.lies) this.fly(flake, w);
      }
      spot.position.copy(flake.at);
      spot.rotation.copy(flake.turn);
      spot.scale.setScalar(flake.left > 0 ? flake.size * Math.min(1, flake.left * 2.5) : 0);
      spot.updateMatrix();
      mesh.setMatrixAt(i, spot.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.visible = alive;
  }

  private fly(flake: Flake, w: HenWorld): void {
    const { look } = this;
    const { dt } = w;
    const { at, way, turn, spin, odd } = flake;
    // Papier remt snel af in de lucht: wat overblijft is dwarrelen.
    const drag = 1 - Math.exp((-dt * GRAVITY) / look.falls / 1.6);
    way.y -= (way.y + look.falls * (0.75 + odd * 0.5)) * drag;
    way.x -= way.x * drag * 0.55;
    way.z -= way.z * drag * 0.55;
    const sway = look.sways * (way.y < 0 ? 1 : 0.2);
    at.x += (way.x + Math.sin(w.time * (3 + odd * 2.5) + odd * 40) * sway) * dt;
    at.y += way.y * dt;
    at.z += (way.z + Math.cos(w.time * (2.6 + odd * 2) + odd * 70) * sway) * dt;
    turn.x += spin.x * dt;
    turn.y += spin.y * dt;
    turn.z += spin.z * dt;
    const ground = w.map.terrain(at.x, at.z) + 0.018 + odd * 0.02;
    if (at.y > ground) return;
    // Hij blijft op de sprieten liggen, een beetje scheef.
    at.y = ground;
    flake.lies = true;
    turn.set((odd - 0.5) * 0.7, turn.y, (((odd * 7) % 1) - 0.5) * 0.7);
  }
}
