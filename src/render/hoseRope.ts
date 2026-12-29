import * as THREE from 'three';
import { layout } from '../maps/layout';
import type { GameMap } from '../maps/types';
import { resolveCollisions } from '../sim/pigeon';

/** Zo dik is de slang, en uit zoveel stukjes van deze lengte bestaat hij om te bewegen. */
export const HOSE_RADIUS = 0.018;
const COUNT = 76;
/** Zoveel stukjes aan het eind wijzen recht de kant op waar het water heen gaat. */
const STIFF = 4;
const SUBSTEP = 1 / 90;
const GRAVITY = 9;

/** De kraan is iets groter dan een echte, anders zie je hem niet. */
export const TAP_SIZE = 1.4;
/** Waar de slang uit de kraan komt. */
export const SPOUT = new THREE.Vector3(layout.tap.x, layout.tap.height - 0.085 * TAP_SIZE, layout.tap.z + 0.115 * TAP_SIZE);

/** Zo ligt de slang erbij als er nog niemand aan de kraan zat: vanaf de muur, met een lus, naar het eind in het gras. */
function lying(ground: GameMap['terrain']): THREE.Vector3[] {
  const { by, end } = layout.hose;
  const { x, z, y } = SPOUT;
  const loop = Array.from({ length: 10 }, (_, i) => {
    const angle = 1.9 - (i / 9) * Math.PI * 2.1;
    const r = 0.21 + i * 0.006;
    return [end.x - 0.02 + Math.cos(angle) * r, end.z - 0.42 - Math.sin(angle) * r] as const;
  });
  const flat = [...by, ...loop, [end.x + 0.04, end.z - 0.14], [end.x, end.z]] as const;
  const crosses = by.length + loop.length - 2;
  const path = new THREE.CatmullRomCurve3([
    new THREE.Vector3(x, y, z), new THREE.Vector3(x, y - 0.09, z + 0.006), new THREE.Vector3(x - 0.01, 0.045, z + 0.06),
    ...flat.map(([px, pz], i) => new THREE.Vector3(px, ground(px, pz) + HOSE_RADIUS + (i === crosses || i === crosses + 1 ? HOSE_RADIUS * 1.8 : 0), pz)),
  ], false, 'centripetal');
  return path.getSpacedPoints(COUNT - 1);
}

/**
 * De slang zelf. Waar zijn uiteinde is, komt van `Spray` en is voor iedereen gelijk. Hoe de rest over het gras sleept,
 * rekent elke computer zelf uit: dat is alleen beeld.
 */
export class HoseRope {
  readonly mesh: THREE.Mesh;
  private readonly points: THREE.Vector3[];
  private readonly before: THREE.Vector3[];
  private readonly piece: number;
  private readonly curve: THREE.CatmullRomCurve3;
  private readonly rings: number;
  private readonly ground: GameMap['terrain'];
  private readonly around: GameMap;
  private owed = 0;
  private time = 0;
  /** Zoveel seconden beweegt hij nog na. */
  private settling = 0;

  constructor(map: GameMap, material: THREE.Material, fine: number, private readonly sides: number) {
    this.ground = map.terrain;
    // Alleen wat bij de slang in de buurt op het gras staat.
    const { tap, hose: { end } } = layout;
    this.around = { ...map, colliders: map.colliders.filter((c) => (c.base ?? 0) < 0.1 && Math.hypot(c.x - (tap.x + end.x) / 2, c.z - (tap.z + end.z) / 2) < 3) };
    this.points = lying(this.ground);
    this.before = this.points.map((point) => point.clone());
    this.piece = this.points.reduce((sum, point, i) => sum + (i ? point.distanceTo(this.points[i - 1]!) : 0), 0) / (COUNT - 1);
    this.curve = new THREE.CatmullRomCurve3(this.points, false, 'centripetal');
    this.rings = (COUNT - 1) * fine + 1;
    const geometry = new THREE.BufferGeometry();
    const corners = this.rings * (sides + 1);
    for (const name of ['position', 'normal']) geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(corners * 3), 3).setUsage(THREE.DynamicDrawUsage));
    // Een gele streep over een groene slang.
    const [green, yellow, colors] = [new THREE.Color('#2f7d3c'), new THREE.Color('#e3c63a'), new Float32Array(corners * 3)];
    for (let i = 0; i < corners; i++) (i % (sides + 1) === 1 || i % (sides + 1) === 1 + (sides >> 1) ? yellow : green).toArray(colors, i * 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const index: number[] = [];
    for (let i = 0; i < this.rings - 1; i++) for (let s = 0; s < sides; s++) {
      const a = i * (sides + 1) + s;
      index.push(a, a + 1, a + sides + 1, a + 1, a + sides + 2, a + sides + 1);
    }
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'tuinslang';
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3((SPOUT.x + layout.hose.end.x) / 2, 0.4, (SPOUT.z + layout.hose.end.z) / 2), 3);
    this.draw();
  }

  /** Het eind van de slang, en de kant op waar hij wijst. */
  tip(at: THREE.Vector3, toward: THREE.Vector3): void {
    at.copy(this.points.at(-1)!);
    toward.copy(at).sub(this.points.at(-2)!).normalize();
  }

  /** `tip` is waar het eind nu hoort, `toward` waar het water heen gaat en `power` de druk. Zonder water ligt hij stil. */
  update(tip: THREE.Vector3 | null, toward: THREE.Vector3, power: number, dt: number): void {
    if (tip) this.settling = 1.2;
    else if ((this.settling -= dt) <= 0) return;
    this.owed = Math.min(0.1, this.owed + dt);
    while (this.owed >= SUBSTEP) {
      this.owed -= SUBSTEP;
      this.step(tip, toward, power);
    }
    this.draw();
  }

  private step(tip: THREE.Vector3 | null, toward: THREE.Vector3, power: number): void {
    const { points, before, piece } = this;
    this.time += SUBSTEP;
    points.forEach((point, i) => {
      const old = before[i]!;
      const lies = point.y < this.ground(point.x, point.z) + HOSE_RADIUS * 1.6;
      // Over het gras slepen remt, en in de lucht zwiept hij door.
      const keep = lies ? 0.72 : 0.985;
      const [vx, vy, vz] = [(point.x - old.x) * keep, (point.y - old.y) * 0.985, (point.z - old.z) * keep];
      old.copy(point);
      point.set(point.x + vx, point.y + vy - GRAVITY * SUBSTEP * SUBSTEP, point.z + vz);
      // De druk stuurt golven door de slang, het hardst bij het losse eind.
      const loose = (i / (COUNT - 1)) ** 2 * power;
      const wave = Math.sin(this.time * 21 - i * 0.55) * loose * 0.0021;
      point.x += wave * toward.z;
      point.z -= wave * toward.x;
      point.y += Math.max(0, Math.sin(this.time * 13 - i * 0.4)) * loose * 0.0016;
    });
    const gap = new THREE.Vector3();
    for (let round = 0; round < 12; round++) {
      points[0]!.copy(SPOUT);
      points[1]!.set(SPOUT.x, SPOUT.y - piece, SPOUT.z + 0.004);
      if (tip) for (let i = 0; i < STIFF; i++) points[COUNT - 1 - i]!.lerp(gap.copy(tip).addScaledVector(toward, -i * piece), Math.min(1, power * 3));
      for (let i = 1; i < COUNT; i++) {
        const [a, b] = [points[i - 1]!, points[i]!];
        gap.copy(b).sub(a);
        const far = gap.length() || 1e-6;
        const [holdsA, holdsB] = [i <= 2, tip !== null && power > 0.3 && i >= COUNT - STIFF];
        gap.multiplyScalar((far - piece) / far / (holdsA || holdsB ? 1 : 2));
        if (!holdsA) a.add(gap);
        if (!holdsB) b.sub(gap);
      }
      // Rubber knikt niet: een paar stukjes verder is altijd een eindje weg.
      for (const [apart, share] of [[2, 1.92], [5, 4]] as const) {
        const least = piece * share;
        for (let i = apart; i < COUNT; i++) {
          const [a, b] = [points[i - apart]!, points[i]!];
          gap.copy(b).sub(a);
          const far = gap.length() || 1e-6;
          if (far >= least) continue;
          gap.multiplyScalar(((far - least) / far) * 0.3);
          if (i > apart + 1) a.add(gap);
          b.sub(gap);
        }
      }
      for (const point of points) point.y = Math.max(point.y, this.ground(point.x, point.z) + HOSE_RADIUS);
    }
    // De slang ligt om de plant en de stoel heen, niet erdoorheen. Bij de muur en het vaste eind klopt het al.
    for (let i = 5; i < COUNT - STIFF; i++) {
      const point = points[i]!;
      const { x, z } = resolveCollisions(point.x, point.z, HOSE_RADIUS, this.around, point.y);
      if (x === point.x && z === point.z) continue;
      point.x = x;
      point.z = z;
    }
  }

  private draw(): void {
    const { rings, sides, curve, mesh } = this;
    const { position, normal } = mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
    const [at, along, right, back] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(1, 0, 0), new THREE.Vector3()];
    const around = Array.from({ length: sides + 1 }, (_, s) => [Math.cos((s / sides) * Math.PI * 2), Math.sin((s / sides) * Math.PI * 2)] as const);
    for (let i = 0; i < rings; i++) {
      const t = i / (rings - 1);
      // Het midden tussen twee punten vlak naast elkaar is de plek, en het verschil de richting. Dat scheelt een derde van het rekenen.
      curve.getPoint(Math.max(0, t - 0.0001), at);
      curve.getPoint(Math.min(1, t + 0.0001), along);
      along.sub(at);
      at.addScaledVector(along, 0.5);
      along.normalize();
      // Draait de ring zo min mogelijk ten opzichte van de vorige.
      right.addScaledVector(along, -right.dot(along)).normalize();
      back.copy(along).cross(right);
      for (let s = 0; s <= sides; s++) {
        const [c, d] = around[s]!;
        const corner = i * (sides + 1) + s;
        const [nx, ny, nz] = [right.x * c + back.x * d, right.y * c + back.y * d, right.z * c + back.z * d];
        normal!.setXYZ(corner, nx, ny, nz);
        position!.setXYZ(corner, at.x + nx * HOSE_RADIUS, at.y + ny * HOSE_RADIUS, at.z + nz * HOSE_RADIUS);
      }
    }
    position!.needsUpdate = normal!.needsUpdate = true;
  }
}
