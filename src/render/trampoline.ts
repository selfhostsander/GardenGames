import * as THREE from 'three';
import type { Trampoline } from '../maps/types';
import { cloth } from '../maps/gardenThings';
import { GRAVITY, STEP } from '../sim/pigeon';
import { SAG_STEPS, clothUnder } from '../sim/trampoline';
import { JumpMark } from './jumpMark';

/** Zo diep zakt het doek van een sprong van een meter, en van welke hoogte dan ook nooit dieper, in meters. */
const [DEPTH, DEEPEST] = [0.24, 0.37];
/** Loopt er iemand onderdoor, dan blijft het doek boven zijn kop. */
const ABOVE_HEAD = 0.14;
/** Zoveel zakt het onder een dier dat er alleen op staat. */
const RESTING = 0.03;
/** De veer gaat precies zo snel heen en weer als het doek een dier opvangt en weer weggooit. */
const PACE = Math.PI / (SAG_STEPS * STEP);
/** Hoe snel het doek daarna weer stil hangt, en voor wie weinig beweging wil meteen. */
const [DAMPING, CALM_DAMPING] = [4.2, 2 * PACE];
/** Voor wie weinig beweging wil zakt het nog maar zoveel. */
const CALM_SHARE = 0.45;
/** Zoveel van de diepte trekken de uiteinden mee naar het midden en omlaag. De touwen volgen tot de ring. */
const PULL = 0.13;
const [HALF, RING] = [cloth.length / 2, 1.49];
/** Komt een dier zoveel meter boven het doek, dan maakt het onderweg een draai. Zoveel van de vlucht duurt die. */
const [TURNS_FROM, TURN_SHARE] = [1.15, 0.84];

interface Flyer {
  x: number;
  y: number;
  isOn: boolean;
  /** Het hoogste punt sinds het van de grond kwam. */
  peak: number;
  /** De draai in de lucht: hoeveel seconden al, en hoelang hij duurt. */
  turn: { time: number; length: number; way: number } | null;
}

export interface Landing { x: number; y: number; z: number; height: number }
type Creature = { id: number; x: number; y: number; z: number; dead?: boolean };

/** Hoe het doek van de hangmat doorzakt en terugveert. Leest alles af aan de dieren in beeld, dus er hoeft niets voor over het netwerk. */
export class TrampolineView {
  readonly mark = new JumpMark();
  /** Wie er in dit beeld op het doek landde, en van hoe hoog. Voor het geluid. */
  landings: Landing[] = [];
  private readonly parts: { geometry: THREE.BufferGeometry; rest: Float32Array; isCloth: boolean }[];
  private readonly meshes: THREE.Mesh[];
  private readonly flyers = new Map<number, Flyer>();
  private depth = 0;
  private speed = 0;
  /** Waar op het doek het gewicht zit, van -1 tot 1 over de lengte. */
  private middle = 0;
  private spot: Trampoline | undefined;
  /** Zo hing het doek er bij het vorige beeld bij. */
  private last = { depth: 0, middle: 0 };

  /** `hammock` is de hangmat uit src/render/gardenFurniture.ts. Wat daarin meebeweegt, heeft `userData.sags`. */
  constructor(hammock: THREE.Group) {
    this.meshes = hammock.children.filter((part): part is THREE.Mesh => part.userData.sags !== undefined);
    this.parts = this.meshes.map(({ geometry, userData }) => {
      geometry.computeBoundingSphere();
      geometry.boundingSphere!.radius += DEEPEST;
      return { geometry, rest: (geometry.attributes.position as THREE.BufferAttribute).array.slice() as Float32Array, isCloth: userData.sags === 'cloth' };
    });
  }

  /** Alles wat beweegt, en dus niet met de rest van de tuin samengevoegd mag worden. */
  get moving(): THREE.Object3D[] {
    return [...this.meshes, this.mark.sign];
  }

  /** `spot` ontbreekt in een ronde: dan hangt de hangmat stil. */
  update(animals: readonly Creature[], spot: Trampoline | undefined, dt: number, calm: boolean): void {
    this.landings = [];
    this.spot = spot;
    this.mark.update(dt, calm);
    if (!spot) {
      this.flyers.clear();
      this.depth = this.speed = 0;
      return this.shape();
    }
    let [count, middle, hasHead] = [0, 0, false];
    for (const animal of animals) {
      const { along, across } = this.local(animal);
      const isUnder = Math.abs(along) < 1.2 && Math.abs(across) < 1.2;
      if (isUnder && animal.y < 0.3) hasHead = true;
      const flyer = this.follow(animal, spot, dt, calm);
      if (!flyer.isOn) continue;
      count++;
      middle += along;
    }
    for (const id of this.flyers.keys()) if (!animals.some((animal) => animal.id === id)) this.flyers.delete(id);
    if (count) this.middle += (THREE.MathUtils.clamp(middle / count, -0.65, 0.65) - this.middle) * Math.min(1, dt * 25);
    this.swing(count ? RESTING * (1 + count / 2) : 0, dt, calm);
    if (hasHead) this.depth = Math.min(this.depth, ABOVE_HEAD);
    this.shape();
  }

  /** Zet een dier dat op het doek staat lager, en laat het bij een hoge sprong een keer rondgaan. */
  carry({ id, x, y, z }: Creature, root: THREE.Object3D): void {
    const flyer = this.flyers.get(id);
    if (!flyer) return;
    if (flyer.isOn) root.position.y -= this.sagAt({ id, x, y, z });
    if (!flyer.turn) return;
    const share = Math.min(1, flyer.turn.time / flyer.turn.length);
    root.rotation.y += flyer.turn.way * Math.PI * 2 * share * share * (3 - 2 * share);
  }

  private local({ x, z }: Creature): { along: number; across: number } {
    const { x: atX, z: atZ, turn = 0 } = this.spot!;
    const [dx, dz, sin, cos] = [x - atX, z - atZ, Math.sin(turn), Math.cos(turn)];
    return { along: (dx * cos - dz * sin) / HALF, across: (dx * sin + dz * cos) / cloth.halfWidth(0) };
  }

  private follow(animal: Creature, spot: Trampoline, dt: number, calm: boolean): Flyer {
    const { id, x, y, z } = animal;
    // Tussen twee stappen in loopt een dier net boven of onder het doek.
    const under = animal.dead ? null : clothUnder(spot, animal, 0.06);
    const isOn = under !== null;
    let flyer = this.flyers.get(id);
    if (!flyer) this.flyers.set(id, (flyer = { x, y, isOn, peak: y, turn: null }));
    const rises = dt > 0 ? (y - flyer.y) / dt : 0;
    if (isOn && !flyer.isOn) {
      const height = flyer.peak - under;
      if (height > 0.03) {
        this.push(Math.min(DEEPEST, DEPTH * Math.sqrt(height)), calm);
        this.landings.push({ x, y, z, height });
      }
    } else if (!isOn && flyer.isOn && rises > 1 && Math.abs(this.speed) < 0.3) this.push(0.06, calm);
    if (isOn) flyer.turn = null;
    else if (flyer.turn) flyer.turn.time += dt;
    else if (!calm && rises > 0.5 && y - spot.low > 0.3 && Math.abs(x - flyer.x) < 0.5) {
      const top = y - spot.low + rises ** 2 / (2 * GRAVITY);
      const left = rises / GRAVITY + Math.sqrt((2 * top) / GRAVITY);
      if (top > TURNS_FROM && top < 4) flyer.turn = { time: 0, length: left * TURN_SHARE, way: id % 2 ? 1 : -1 };
    }
    flyer.peak = isOn || y < 0.05 ? y : Math.max(flyer.peak, y);
    [flyer.x, flyer.y, flyer.isOn] = [x, y, isOn];
    return flyer;
  }

  private push(depth: number, calm: boolean): void {
    this.speed = Math.max(this.speed, depth * PACE * 1.2 * (calm ? CALM_SHARE * 2 : 1));
  }

  private swing(resting: number, dt: number, calm: boolean): void {
    // In kleine stapjes, anders slaat de veer op hol als het beeld hapert.
    const steps = Math.ceil(dt / 0.006);
    for (let i = 0; i < steps; i++) {
      this.speed += ((resting - this.depth) * PACE ** 2 - this.speed * (calm ? CALM_DAMPING : DAMPING)) * (dt / steps);
      this.depth += this.speed * (dt / steps);
    }
    if (Math.abs(this.depth - resting) < 4e-4 && Math.abs(this.speed) < 0.004) [this.depth, this.speed] = [resting, 0];
  }

  /** Hoeveel het doek op deze plek gezakt is. */
  private sagAt(animal: Creature): number {
    const { along, across } = this.local(animal);
    return this.dip(THREE.MathUtils.clamp(along, -1, 1), across);
  }

  /** Een doek met een gewicht erin hangt in een ronde punt, het diepst waar het gewicht is. */
  private dip(along: number, across: number): number {
    const near = along < this.middle ? (along + 1) / (this.middle + 1) : (1 - along) / (1 - this.middle);
    const round = near * (0.45 + 0.55 * near * (3 - 2 * near));
    return this.depth * (Math.max(round, 0) * (1 - 0.28 * Math.min(1, across * across)) * (1 - PULL) + PULL);
  }

  /** Buigt het beeld. Hangt het doek stil, dan kost dit niets. */
  private shape(): void {
    const { depth, middle, last } = this;
    if (depth === last.depth && (middle === last.middle || depth === 0)) return;
    this.last = { depth, middle };
    for (const { geometry, rest, isCloth } of this.parts) {
      const position = geometry.attributes.position as THREE.BufferAttribute;
      const to = position.array as Float32Array;
      for (let i = 0; i < rest.length; i += 3) {
        const [x, y, z] = [rest[i]!, rest[i + 1]!, rest[i + 2]!];
        const far = Math.abs(x);
        // Voorbij het doek zit touw: dat gaat steeds minder mee, tot aan de ring.
        const rope = far <= HALF ? 1 : Math.max(0, (RING - far) / (RING - HALF));
        const along = THREE.MathUtils.clamp(x / HALF, -1, 1);
        to[i] = x - along * depth * PULL * rope;
        to[i + 1] = y - (far <= HALF ? this.dip(along, z / cloth.halfWidth(along)) : depth * PULL * rope);
        to[i + 2] = z;
      }
      position.needsUpdate = true;
      if (isCloth) geometry.computeVertexNormals();
    }
  }
}
