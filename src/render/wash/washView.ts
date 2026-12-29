import * as THREE from 'three';
import { alongLine, lineHeight, pegShare, washline, washPost } from '../../maps/washline';
import { layout } from '../../maps/layout';
import { missing, type WashState } from '../../sim/washing';
import type { AnimalKind } from '../../sim/animals';
import { WEATHERS, type Weather } from '../../sim/weather';
import type { AnimalModel } from '../animals/animal';
import { bake } from '../bake';
import type { BowlGlow } from '../bowlGlow';
import { craft, stand } from '../joinery';
import { markLoose } from '../loose';
import { drum, inMetres, slab } from '../metric';
import { showOnce } from '../showOnce';
import { surface } from '../surface';
import { BREEZE, hangingFabric, wornFabric, type Fabric } from './fabric';
import { cut, HANGING } from './patterns';
import { dress, sewAhead } from './tailor';

/** Zo heet een kledingstuk voor `BowlGlow`: daar licht het op als je ernaar kijkt. */
export const glowOf = (weather: Weather): string => `was ${weather}`;

/** Zoveel seconden vliegt een kledingstuk van de lijn naar een dier, of terug. */
const FLIGHT = 0.42;
/** Zoveel milliseconden per beeld naaien we alvast, terwijl het onderweg is. */
const SEWING = 5;
/** Zoveel groter dan op maat voor een dier hangt alles aan de lijn. Anders zie je vanaf het kleed niet wat het is. */
const LARGE = 1.3;
/** Een slinger aan de lijn: hoe snel hij heen en weer gaat, en hoe snel hij uitdempt. */
const [PULL, DRAG] = [62, 2.6];
/** Verder dan dit zwaait er niets over de lijn heen. */
const MOST_SWING = 1.25;

interface Piece {
  /** Hangt aan de lijn. Hier draait alles omheen. */
  hook: THREE.Group;
  mesh: THREE.Mesh;
  /** Naar voren en achteren, en opzij. */
  swing: { x: number; z: number; vx: number; vz: number };
  flight: { from: THREE.Vector3; home: boolean; time: number } | null;
}

/** Een wasknijper die van boven over de lijn zit: twee latjes met een veertje. */
function peg(add: ReturnType<typeof craft>['add'], x: number, y: number): void {
  const wood = surface('hout', { tint: '#f3cf94', rough: 0.8 });
  for (const side of [-1, 1]) add(slab(0.011, 0.062, 0.0065, 'up', 0.002).rotateX(side * -0.13).translate(x, y + 0.004, side * 0.0068), wood);
  add(drum(0.0044, 0.0044, 0.0125, 8).rotateZ(Math.PI / 2).translate(x, y + 0.008, 0), surface('zink'));
}

/** De palen, de lijn en de knijpers. Beweegt nooit, dus het is in een paar keer tekenen klaar. */
function frame(): THREE.Group {
  const posts = new THREE.Group();
  posts.name = 'paal van de waslijn';
  const { height, radius, line: tied } = washPost;
  const wood = surface('hout', { tint: '#ead6b4', grime: 0.25 });
  const sides = cut(18);
  for (const [at, side] of [[layout.washline.left, -1], [layout.washline.right, 1]] as const) {
    const post = craft('paal van de waslijn');
    post.add(inMetres(new THREE.CylinderGeometry(radius * 0.9, radius, height + 0.03, sides, 1, true), 'up'), wood, 0, height / 2 - 0.035);
    post.add(new THREE.SphereGeometry(radius * 0.9, sides, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.6, 1), wood, 0, height - 0.021);
    // Een oogje aan de binnenkant, waar de lijn aan vastzit, en een touwtje eromheen.
    post.add(new THREE.TorusGeometry(0.012, 0.0028, 6, 12).translate(-side * (radius + 0.008), tied, 0), surface('zink'));
    for (const y of [-0.012, -0.005, 0.002, 0.009]) post.add(new THREE.TorusGeometry(radius * 0.97, 0.0036, 6, sides).rotateX(Math.PI / 2 + 0.05).translate(0, tied + y, 0), surface('touw'));
    posts.add(stand(post.root, { ...at, turn: washline.turn }));
  }
  const rope = craft('waslijn');
  const inner = 0.5 - (radius + 0.008) / washline.length;
  const points = Array.from({ length: 25 }, (_, i) => {
    const share = (i / 12 - 1) * inner;
    return new THREE.Vector3(share * washline.length, lineHeight(share), 0);
  });
  rope.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 48, 0.0055, 6), surface('touw', { tint: '#fff4dc' }));
  for (const weather of WEATHERS) for (const x of HANGING[weather].clips) {
    const share = pegShare(weather) + (x * LARGE) / washline.length;
    peg(rope.add, share * washline.length, lineHeight(share));
  }
  const [solid, line] = [bake(posts), bake(stand(rope.root, washline))];
  for (const mesh of [...solid.children, ...line.children]) {
    mesh.castShadow = true;
    mesh.name = mesh.parent!.name;
  }
  for (const mesh of line.children) markLoose(mesh, 'wash');
  return new THREE.Group().add(solid, line);
}

/** Weer uit. De vleugels mogen dan weer open. */
function takeOff({ mesh, model }: { mesh: THREE.Object3D; model: AnimalModel }): void {
  mesh.removeFromParent();
  model.coated = false;
}

/** De waslijn in de lobbytuin, en het kledingstuk dat iemand aanheeft. Alleen beeld. */
export class WashView {
  readonly root = new THREE.Group();
  private readonly pieces = {} as Record<Weather, Piece>;
  private shown: WashState | null = null;
  /** Wat er nu aan een dier zit. */
  private worn: { mesh: THREE.SkinnedMesh; model: AnimalModel; weather: Weather } | null = null;
  private time = 0;
  /** Hoe hard het stormt, van 0 tot 1. Loopt rustig op. */
  private storm = 0;
  private readonly spot = new THREE.Vector3();
  private readonly turn = new THREE.Euler();
  private readonly lean = new THREE.Matrix4();

  constructor(glow: BowlGlow) {
    this.root.name = 'waslijn';
    this.root.add(frame());
    const lights = glow.row(WEATHERS.map(glowOf));
    const fabrics = { glad: hangingFabric('glad', lights), wol: hangingFabric('wol', lights) } satisfies Record<Fabric, THREE.Material>;
    WEATHERS.forEach((weather, i) => {
      const { make, fabric } = HANGING[weather];
      const shape = make().build().scale(LARGE, LARGE, LARGE);
      shape.setAttribute('lamp', new THREE.BufferAttribute(new Float32Array(shape.attributes.position!.count).fill(i), 1));
      const mesh = markLoose(new THREE.Mesh(shape, fabrics[fabric]), 'wash');
      mesh.name = glowOf(weather);
      mesh.castShadow = mesh.receiveShadow = true;
      const hook = new THREE.Group();
      const { x, z } = alongLine(pegShare(weather));
      hook.position.set(x, lineHeight(pegShare(weather)), z);
      hook.matrixAutoUpdate = false;
      hook.add(mesh);
      this.root.add(hook);
      this.pieces[weather] = { hook, mesh, swing: { x: 0, z: 0, vx: 0, vz: 0 }, flight: null };
    });
    this.root.add(this.warmUp());
  }

  /** Eén onzichtbaar driehoekje per stof, zodat de shader van gedragen kleren al klaar is voor iemand iets pakt. */
  private warmUp(): THREE.Group {
    const group = new THREE.Group();
    const bone = new THREE.Bone();
    const skeleton = new THREE.Skeleton([bone]);
    group.add(bone);
    for (const fabric of ['wol', 'glad'] as const) {
      const shape = new THREE.BufferGeometry();
      for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['uv', 2], ['gloss', 4], ['loose', 1], ['skinWeight', 4]] as const) shape.setAttribute(name, new THREE.Float32BufferAttribute(new Float32Array(3 * size), size));
      shape.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(new Uint8Array(12), 4));
      const mesh = markLoose(new THREE.SkinnedMesh(shape, wornFabric(fabric)), 'wash');
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.bind(skeleton);
      showOnce(mesh);
      group.add(mesh);
    }
    return group;
  }

  /** Duwt iets aan de lijn, in meters per seconde langs x en z. */
  push(weather: Weather, x: number, z: number): void {
    const { swing } = this.pieces[weather];
    const [sin, cos] = [Math.sin(washline.turn), Math.cos(washline.turn)];
    // Naar de rand toe duwt het steeds minder, zodat er niets over de kop slaat.
    const room = Math.max(0, 1 - Math.hypot(swing.x, swing.z) / MOST_SWING);
    swing.vx -= (x * sin + z * cos) * room;
    swing.vz += (x * cos - z * sin) * room;
  }

  /**
   * Bij elk beeld, na de dieren. `wearerOf` geeft het dier van een speler, of null als dat er nog niet staat.
   * Geeft terug wat er net aan de lijn is teruggekomen.
   */
  update(state: WashState, wearerOf: (id: number) => { model: AnimalModel; kind: AnimalKind } | null, dt: number, calm: boolean): Weather[] {
    const before = this.shown ?? state;
    this.shown = { ...state };
    this.time += dt;
    const isStorm = state.weather === 'storm';
    this.storm += (Number(isStorm) - this.storm) * Math.min(1, dt * 1.5);
    BREEZE.value = calm ? 0.15 : 1 + this.storm * 1.7;

    const wearer = state.wearer === null ? null : wearerOf(state.wearer);
    const [gone, was] = [missing(state), missing(before)];
    if (was && (was !== gone || state.wearer !== before.wearer)) this.fly(was, true, before.wearer === null ? null : wearerOf(before.wearer)?.model ?? null, calm);
    if (gone && (was !== gone || state.wearer !== before.wearer)) this.fly(gone, false, null, calm);
    const flying = gone ? this.pieces[gone].flight : null;
    const isComing = flying !== null && !flying.home;
    if (wearer && gone && isComing) sewAhead(wearer.model, wearer.kind, gone, SEWING);
    this.wear(wearer && gone && !isComing ? { ...wearer, weather: gone } : null);

    const home: Weather[] = [];
    // In een andere tuin zwaait en vliegt er niets.
    if (this.root.parent?.visible === false) return home;
    WEATHERS.forEach((weather, i) => {
      const piece = this.pieces[weather];
      this.sway(piece, i, dt, calm);
      const { hook, mesh, flight, swing } = piece;
      hook.visible = weather !== gone || (flight !== null && !flight.home);
      if (!flight) return;
      flight.time += dt;
      const t = Math.min(1, flight.time / FLIGHT);
      const ease = t * t * (3 - 2 * t);
      // De plek van het dier, gezien vanaf het haakje.
      hook.updateWorldMatrix(true, false);
      if (!flight.home && wearer) flight.from.copy(wearer.model.root.position).setY(wearer.model.root.position.y + 0.32);
      const share = flight.home ? 1 - ease : ease;
      hook.worldToLocal(this.spot.copy(flight.from));
      mesh.position.copy(this.spot).multiplyScalar(share);
      mesh.position.y += Math.sin(share * Math.PI) * 0.22;
      mesh.rotation.set(0, share * Math.PI * (flight.home ? -2 : 1), 0);
      mesh.scale.setScalar(1 - 0.5 * share);
      if (t < 1) return;
      this.hang(piece);
      if (flight.home) {
        swing.vx += 3.4;
        home.push(weather);
      } else hook.visible = false;
    });
    return home;
  }

  /** Voor een andere tuin: niemand heeft nog iets aan, en wat er mist, is meteen weg. */
  clear(): void {
    this.wear(null);
    this.shown = null;
    for (const piece of Object.values(this.pieces)) {
      this.hang(piece);
      Object.assign(piece.swing, { x: 0, z: 0, vx: 0, vz: 0 });
    }
  }

  /** Weer gewoon aan de lijn. */
  private hang(piece: Piece): void {
    piece.flight = null;
    piece.mesh.position.set(0, 0, 0);
    piece.mesh.rotation.set(0, 0, 0);
    piece.mesh.scale.setScalar(1);
  }

  /** Laat een kledingstuk van de lijn naar een dier vliegen, of naar huis. De twee knijpers springen even op. */
  private fly(weather: Weather, home: boolean, model: AnimalModel | null, calm: boolean): void {
    const piece = this.pieces[weather];
    const last = model ?? (this.worn?.weather === weather ? this.worn.model : null);
    if (calm) piece.flight = null;
    else piece.flight = { from: last ? last.root.position.clone().setY(last.root.position.y + 0.32) : piece.hook.position.clone().setY(0.4), home, time: 0 };
  }

  private wear(wanted: { model: AnimalModel; kind: AnimalKind; weather: Weather } | null): void {
    const { worn } = this;
    if (worn && wanted && worn.model === wanted.model && worn.weather === wanted.weather) return;
    if (worn) takeOff(worn);
    this.worn = null;
    if (!wanted) return;
    const { model, kind, weather } = wanted;
    const mesh = dress(model, kind, weather);
    this.worn = { mesh, model, weather };
  }

  /** De slinger: hij hangt naar waar de wind hem duwt, en komt vanzelf tot rust. */
  private sway({ hook, swing }: Piece, i: number, dt: number, calm: boolean): void {
    const { storm, time } = this;
    const air = calm ? 0.15 : 1;
    const gust = Math.sin(time * 1.1 + i * 0.9) * 0.6 + Math.sin(time * 2.7 + i * 2.1) * 0.4;
    const restX = air * (0.05 * gust + storm * (0.26 + 0.2 * Math.sin(time * 3.9 + i * 1.7)));
    const restZ = calm ? storm * 0.2 : 0.025 * Math.sin(time * 0.9 + i * 1.3) + storm * (0.5 + 0.13 * gust);
    // In kleine stapjes, anders slaat de slinger op hol als het beeld hapert.
    const steps = Math.ceil(dt / 0.01);
    const step = dt / Math.max(1, steps);
    for (let n = 0; n < steps; n++) {
      swing.vx += ((restX - swing.x) * PULL - swing.vx * DRAG) * step;
      swing.vz += ((restZ - swing.z) * PULL - swing.vz * DRAG) * step;
      swing.x += swing.vx * step;
      swing.z += swing.vz * step;
    }
    const within = (angle: number) => Math.max(-MOST_SWING, Math.min(MOST_SWING, angle));
    // Opzij schuift alleen de onderkant: aan de lijn houden de knijpers alles op zijn plek.
    hook.matrix.makeRotationFromEuler(this.turn.set(within(swing.x), washline.turn, 0, 'YXZ')).multiply(this.lean.makeShear(0, 0, -Math.tan(within(swing.z) * 0.8), 0, 0, 0)).setPosition(hook.position);
    hook.matrixWorldNeedsUpdate = true;
  }
}
