import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CLIMB, DEPTH, burstsFor, type Ceremony, type Place, type Step } from '../sim/podium';
import { board, lathe } from './joinery';
import { slab } from './metric';
import { PALETTE } from './palette';
import { quality } from './quality';
import { SUN_MAP, SUN_MAP_GLSL } from './shadows';
import { WORLD, finish, plain, surface } from './surface';
import { TextBoard, seededRandom } from './textures';
import { WEATHER } from './weatherShade';

/**
 * Het podium na een toernooi, met ballonnen, confetti en vuurwerk. Alles hangt onder `root`, met x naar rechts en z naar de
 * camera toe. Confetti en vuurwerk zijn elk één puntenwolk die de videokaart zelf laat bewegen.
 */

/** Goud, zilver en brons, zoals verf op hout. */
const PAINT: Record<Place, string> = { 1: '#d6a440', 2: '#a9adab', 3: '#b5713f' };
/** Zo ver loopt het hout onder de grond door, voor als het gras een beetje helt. */
const SUNK = 0.2;
const PARTY = ['#d8402f', '#eeb02c', '#3f8f4c', '#3a78b8', '#8a55a0', '#e07a2e', '#d9628a'] as const;

const party = (i: number) => new THREE.Color(PARTY[((i % PARTY.length) + PARTY.length) % PARTY.length]);

/** Eén trede: een geverfde kist van planken met een houten vloer erop. */
function buildStep(root: THREE.Group, { place, side, width, height }: Step, random: () => number): TextBoard {
  const add = (shapes: THREE.BufferGeometry[], material: THREE.Material) => {
    const mesh = new THREE.Mesh(mergeGeometries(shapes), material);
    mesh.position.x = side;
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    for (const shape of shapes) shape.dispose();
    return mesh;
  };
  const floor = 0.035;
  const tall = height - floor + SUNK;
  const rows = Math.max(2, Math.round(tall / 0.115));
  const each = tall / rows;
  const [wide, deep] = [width - 0.03, DEPTH - 0.05];
  const walls: THREE.BufferGeometry[] = [slab(wide - 0.03, tall, deep - 0.03).translate(0, tall / 2 - SUNK, 0)];
  walls[0]!.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(walls[0]!.attributes.position!.count * 3).fill(0.35), 3));
  for (let row = 0; row < rows; row++) {
    const y = (row + 0.5) * each - SUNK;
    const plank = (w: number) => board(w, each - 0.005, 0.022, random, 0.16, 0.005);
    for (const z of [-1, 1]) walls.push(plank(wide).rotateZ((random() - 0.5) * 0.004).translate(0, y, z * (deep / 2 - 0.011)));
    for (const x of [-1, 1]) walls.push(plank(deep - 0.045).rotateY(Math.PI / 2).translate(x * (wide / 2 - 0.011), y, 0));
  }
  add(walls, surface('geverfdHout', { tint: PAINT[place], vertexColors: true, grime: 0.5 }));

  const planks = 7;
  const deck = Array.from({ length: planks }, (_, i) => board(width, floor, DEPTH / planks - 0.006, random, 0.22, 0.005)
    .translate((random() - 0.5) * 0.008, height - floor / 2, ((i + 0.5) / planks - 0.5) * DEPTH));
  add(deck, surface('houtLicht', { vertexColors: true }));

  // Het cijfer staat op een plaat van perkament, in een houten lijst.
  const high = Math.min(0.4, height - 0.075);
  const across = Math.min(width - 0.2, high * 1.5);
  const text = new TextBoard(Math.round(256 * (across / high)), 256, PALETTE.parchment, PALETTE.espresso);
  text.write([{ text: String(place), size: 0.84 }]);
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(across, high), finish(new THREE.MeshStandardMaterial({ map: text.texture, roughness: 0.75 }), { patches: 0.05 }));
  const middle = (height - floor) / 2;
  plate.position.set(side, middle, DEPTH / 2 - 0.018);
  plate.receiveShadow = true;
  root.add(plate);
  const rail = 0.022;
  add([
    ...[-1, 1].map((y) => board(across + rail * 2, rail, 0.02, random, 0.1, 0.004).translate(0, middle + (y * (high + rail)) / 2, DEPTH / 2 - 0.013)),
    ...[-1, 1].map((x) => board(high, rail, 0.02, random, 0.1, 0.004).rotateZ(Math.PI / 2).translate((x * (across + rail)) / 2, middle, DEPTH / 2 - 0.013)),
  ], surface('hout', { tint: '#8a6242', vertexColors: true }));
  return text;
}

// --- Ballonnen ---

interface Balloon {
  /** Waar het touwtje vastzit. Een losse ballon stijgt vanaf hier op. */
  from: THREE.Vector3;
  long: number;
  lean: number;
  turn: number;
  size: number;
  /** Zoveel seconden na het begin gaat hij los, of null als hij vastzit. */
  leaves: number | null;
}

/** Zoveel seconden is een losse ballon onderweg voordat er weer een nieuwe opstijgt. */
const RISE_TIME = 13;

class Balloons {
  readonly root = new THREE.Group();
  private readonly all: Balloon[] = [];
  private readonly skins: THREE.InstancedMesh;
  private readonly strings: THREE.InstancedMesh;
  private readonly place = new THREE.Object3D();
  private readonly at = new THREE.Vector3();

  constructor(steps: readonly Step[], half: number, random: () => number) {
    const rich = quality().tier !== 'laag';
    for (const side of [-1, 1]) {
      const { height } = side < 0 ? steps[0]! : steps.at(-1)!;
      const count = rich ? 6 : 4;
      for (let i = 0; i < count; i++) this.all.push({
        from: new THREE.Vector3(side * (half - 0.05), height, -DEPTH / 2 + 0.06), long: 0.75 + (i % 3) * 0.2 + random() * 0.08,
        lean: 0.12 + (i / count) * 0.32, turn: side * (0.5 + (i / count) * 2.3), size: 0.9 + random() * 0.25, leaves: null,
      });
    }
    const loose = rich ? 9 : 5;
    for (let i = 0; i < loose; i++) this.all.push({
      from: new THREE.Vector3((i % 2 ? 1 : -1) * (half + 0.35 + random() * 1.1), 0.1, -0.9 - random() * 1.2), long: 0.42, lean: 0, turn: random() * 6,
      size: 0.9 + random() * 0.3, leaves: 0.8 + (i / loose) * RISE_TIME,
    });
    const shape = lathe([[0.001, -0.176], [0.016, -0.174], [0.011, -0.162], [0.03, -0.143], [0.068, -0.103], [0.1, -0.052], [0.118, 0], [0.12, 0.035], [0.108, 0.078], [0.078, 0.116], [0.04, 0.136], [0.001, 0.142]], rich ? 24 : 12);
    // Dun rubber: het glimt, en de zon schijnt er een beetje doorheen.
    const rubber = finish(new THREE.MeshStandardMaterial({ roughness: 0.24 }), { patches: 0, through: '#6b5548' });
    this.skins = new THREE.InstancedMesh(shape, rubber, this.all.length);
    this.strings = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0028, 0.0028, 1, 4).translate(0, 0.5, 0), plain('#d8cdb8', 0.9), this.all.length);
    this.all.forEach((_, i) => this.skins.setColorAt(i, party(i * 3 + 1)));
    for (const mesh of [this.skins, this.strings]) {
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      this.root.add(mesh);
    }
  }

  update(time: number, calm: boolean): void {
    const { place, at } = this;
    this.all.forEach(({ from, long, lean, turn, size, leaves }, i) => {
      const wind = calm ? 0.25 : 1;
      const swing = Math.sin(time * 0.9 + i * 1.9) * 0.05 * wind;
      at.copy(from);
      let shown = 1;
      if (leaves !== null) {
        const age = time < leaves ? 0 : (time - leaves) % RISE_TIME;
        // Groeit op zijn plek en is weg voordat hij opnieuw begint.
        shown = Math.min(1, age * 2.5) * Math.min(1, (RISE_TIME - age) * 1.5);
        at.y += Math.max(0, age - 0.5) * (calm ? 0.3 : 0.52);
        at.x += Math.sin(age * 0.7 + i) * 0.16 * wind + age * 0.03;
        at.z -= age * 0.05;
      }
      const tilt = lean + swing;
      const [x, z] = [Math.sin(turn) * Math.sin(tilt), Math.cos(turn) * Math.sin(tilt)];
      place.position.copy(at);
      place.rotation.set(0, 0, 0);
      place.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, at.set(x, Math.cos(tilt), z));
      place.scale.set(shown, Math.max(0.001, long * shown), shown);
      place.updateMatrix();
      this.strings.setMatrixAt(i, place.matrix);
      place.position.addScaledVector(at, (long + 0.17 * size) * shown);
      place.scale.setScalar(Math.max(0.001, size * shown));
      place.updateMatrix();
      this.skins.setMatrixAt(i, place.matrix);
    });
    this.skins.instanceMatrix.needsUpdate = this.strings.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    (this.skins.material as THREE.Material).dispose();
    for (const mesh of [this.skins, this.strings]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
  }
}

// --- Confetti en vuurwerk ---

const blended = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } as const;

function cloud(attributes: Record<string, readonly [number[], number]>, material: THREE.ShaderMaterial): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const geometry = new THREE.BufferGeometry();
  for (const [name, [values, size]] of Object.entries(attributes)) geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 955;
  return points;
}

/** Zo hoog boven de grond begint de confetti te vallen. */
const CONFETTI_TOP = 3.8;

/** Papiertjes die dwarrelend naar beneden komen, en steeds opnieuw van boven beginnen. */
function createConfetti(half: number, calm: boolean, random: () => number) {
  const count = Math.round(430 * quality().detail ** 1.1 * (calm ? 0.4 : 1));
  const [position, odd, tint]: [number[], number[], number[]] = [[], [], []];
  for (let i = 0; i < count; i++) {
    position.push((random() * 2 - 1) * (half + 1.3), random() * CONFETTI_TOP, -1.9 + random() * 4.3);
    odd.push(random());
    tint.push(...party(i).toArray());
  }
  return cloud({ position: [position, 3], odd: [odd, 1], tint: [tint, 3] }, new THREE.ShaderMaterial({
    ...blended,
    uniforms: { ...SUN_MAP, sunColor: WORLD.sunColor, worldAir: WEATHER.worldAir, tall: { value: 900 }, clock: { value: 0 }, pace: { value: calm ? 0.5 : 1 } },
    vertexShader: /* glsl */`
      attribute float odd;
      attribute vec3 tint;
      uniform float tall;
      uniform float clock;
      uniform float pace;
      varying vec3 vTint;
      varying vec3 vAt;
      varying vec3 vTurn;
      void main() {
        float seed = odd * 61.0;
        float t = clock * pace;
        float fallen = t * ( 0.42 + 0.3 * fract( odd * 7.7 ) );
        vec3 at = position;
        // Het eerste papiertje komt van boven, niet uit het niets.
        float shown = step( position.y, fallen );
        at.y = mod( position.y - fallen, ${CONFETTI_TOP.toFixed(1)} );
        at.x += sin( t * 1.7 + seed ) * 0.12 + sin( t * 0.6 + seed * 1.7 ) * 0.2;
        at.z += cos( t * 1.4 + seed * 2.3 ) * 0.12;
        vec4 place = modelMatrix * vec4( at, 1.0 );
        vec4 seen = viewMatrix * place;
        gl_Position = projectionMatrix * seen;
        float far = - seen.z;
        gl_PointSize = clamp( 0.021 * projectionMatrix[ 1 ][ 1 ] * tall / max( far, 0.05 ), 2.0, 40.0 );
        // Vlak voor de camera zou een snipper reusachtig zijn.
        if ( shown < 0.5 || far < 0.9 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
        vTurn = vec3( seed + t * 1.9, cos( t * ( 2.6 + 2.0 * odd ) + seed ), sin( t * 2.1 + seed * 3.0 ) );
        vTint = tint;
        vAt = place.xyz;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 sunColor;
      uniform vec3 worldAir;
      varying vec3 vTint;
      varying vec3 vAt;
      varying vec3 vTurn;
      ${SUN_MAP_GLSL}
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        p = mat2( cos( vTurn.x ), sin( vTurn.x ), - sin( vTurn.x ), cos( vTurn.x ) ) * p;
        // Een draaiend papiertje wordt smaller als je er van opzij tegenaan kijkt.
        if ( abs( p.x ) > 0.72 || abs( p.y ) > 0.46 * max( 0.16, abs( vTurn.y ) ) ) discard;
        vec3 light = sunColor * inSun( vAt ) * ( 0.09 + 0.17 * abs( vTurn.z ) ) + vec3( 0.34, 0.41, 0.5 ) * max( worldAir, vec3( 0.25 ) );
        gl_FragColor = vec4( vTint * light, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
}

/** Zo lang zie je de sterretjes van één vuurpijl. */
const GLOW_TIME = 1.9;

/** Alle vuurpijlen in één puntenwolk. Hij staat op volgorde van tijd, dus alleen het stuk dat nu brandt wordt getekend. */
class Fireworks {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly bursts;
  private readonly each: number;

  constructor(calm: boolean, random: () => number) {
    this.bursts = burstsFor(calm);
    const rich = quality().tier !== 'laag';
    const [stars, tail, trail] = rich ? [96, 5, 14] : [40, 4, 8];
    this.each = 1 + trail + stars * tail;
    const [position, fly, born, tint]: [number[], number[], number[], number[]] = [[], [], [], []];
    this.bursts.forEach(({ side, up, front, at, size, tone }) => {
      const main = party(Math.floor(tone * PARTY.length));
      const other = party(Math.floor(tone * PARTY.length) + 2);
      const add = (way: readonly [number, number, number], kind: number, lag: number, color: THREE.Color) => {
        position.push(side, up, front);
        fly.push(...way);
        born.push(at, kind, lag, random());
        tint.push(...color.toArray());
      };
      // Eerst een gekleurd rookwolkje. Daar steken de sterretjes overdag goed tegen af.
      add([0, 0, 0], 2, size, main);
      for (let i = 0; i < trail; i++) add([(random() - 0.5) * 0.05, 0, (random() - 0.5) * 0.05], 1, i / trail, new THREE.Color('#f3c46a'));
      const turn = random() * 6;
      for (let i = 0; i < stars; i++) {
        // Netjes verdeeld over een bol, met elke derde ster in de tweede kleur dichter bij het midden.
        const y = 1 - (2 * (i + 0.5)) / stars;
        const angle = i * 2.39996 + turn;
        const out = Math.sqrt(1 - y * y);
        const inner = i % 3 === 0;
        const far = size * (inner ? 0.55 : 0.92 + random() * 0.16);
        for (let j = 0; j < tail; j++) add([Math.cos(angle) * out * far, y * far, Math.sin(angle) * out * far], 0, j * (rich ? 0.04 : 0.05), inner ? other : main);
      }
    });
    this.points = cloud({ position: [position, 3], fly: [fly, 3], born: [born, 4], tint: [tint, 3] }, new THREE.ShaderMaterial({
      ...blended,
      uniforms: { tall: { value: 900 }, clock: { value: 0 }, calm: { value: calm ? 1 : 0 } },
      vertexShader: /* glsl */`
        attribute vec3 fly;
        attribute vec4 born;
        attribute vec3 tint;
        uniform float tall;
        uniform float clock;
        uniform float calm;
        varying vec4 vColor;
        varying float vKind;
        void main() {
          float kind = born.y;
          float age = clock - born.x;
          float size = 0.0, cover = 0.0;
          vec3 at = position;
          vec3 color = tint;
          if ( kind < 0.5 ) {
            // Een ster met zijn staart: elk volgend punt loopt iets achter.
            age -= born.z;
            float share = age / ${GLOW_TIME.toFixed(1)};
            at += fly * ( 1.0 - exp( - 3.4 * age ) ) / 0.97;
            at.y -= 0.3 * age * age;
            float fresh = 1.0 - born.z * 4.0;
            size = 0.056 * ( 1.0 - 0.5 * share ) * ( 0.4 + 0.6 * fresh );
            float twinkle = 1.0 - ( 1.0 - calm ) * 0.35 * smoothstep( 0.4, 0.8, share ) * ( 0.5 + 0.5 * sin( clock * 11.0 + born.w * 40.0 ) );
            cover = smoothstep( 0.0, 0.1 + 0.3 * calm, age ) * ( 1.0 - smoothstep( 0.55, 1.0, share ) ) * twinkle * ( 0.35 + 0.65 * fresh );
            color = mix( tint, vec3( 1.0, 0.86, 0.6 ), 0.4 * ( 1.0 - smoothstep( 0.0, 0.35, age ) ) );
          } else if ( kind < 1.5 ) {
            // Het spoor van de pijl op weg naar boven.
            float climb = clamp( ( age + ${CLIMB.toFixed(1)} ) / ${CLIMB.toFixed(1)} - born.z * 0.22, 0.0, 1.0 );
            at += fly;
            at.y *= climb * ( 2.0 - climb );
            size = 0.036 * ( 1.0 - 0.6 * born.z );
            cover = step( - ${CLIMB.toFixed(1)}, age ) * ( 1.0 - smoothstep( - 0.05, 0.1, age ) ) * ( 1.0 - born.z ) * step( 0.01, climb );
          } else {
            float share = clamp( age / 2.6, 0.0, 1.0 );
            at.y -= 0.05 * age;
            size = born.z * ( 0.5 + 0.75 * sqrt( share ) );
            cover = 0.42 * smoothstep( 0.0, 0.3, age ) * ( 1.0 - share ) * ( 1.0 - share );
            color = mix( tint, vec3( 0.8 ), 0.45 );
          }
          vec4 seen = modelViewMatrix * vec4( at, 1.0 );
          gl_Position = projectionMatrix * seen;
          gl_PointSize = max( size * projectionMatrix[ 1 ][ 1 ] * tall / max( - seen.z, 0.05 ), kind < 1.5 ? 2.2 : 1.0 );
          if ( cover < 0.004 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
          vColor = vec4( color, cover );
          vKind = kind;
        }`,
      fragmentShader: /* glsl */`
        varying vec4 vColor;
        varying float vKind;
        void main() {
          float r = length( gl_PointCoord * 2.0 - 1.0 );
          float cover = vColor.a * ( vKind > 1.5 ? pow( max( 0.0, 1.0 - r * r ), 1.6 ) : smoothstep( 1.0, 0.45, r ) );
          if ( cover < 0.004 ) discard;
          // De kern gloeit, zodat de kleur ook tegen een lichte lucht vol blijft.
          vec3 light = vKind > 1.5 ? vColor.rgb * 0.9 : vColor.rgb * ( 2.2 + 2.2 * smoothstep( 0.7, 0.0, r ) );
          gl_FragColor = vec4( light, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4( gl_FragColor.rgb * cover, cover );
        }`,
    }));
  }

  update(time: number): void {
    const first = this.bursts.findIndex(({ at }) => at + 2.6 > time);
    const last = this.bursts.findIndex(({ at }) => at - CLIMB > time);
    const [from, to] = [first < 0 ? this.bursts.length : first, last < 0 ? this.bursts.length : last];
    this.points.geometry.setDrawRange(from * this.each, Math.max(0, to - from) * this.each);
    this.points.material.uniforms.clock!.value = time;
  }
}

export class PodiumView {
  readonly root = new THREE.Group();
  private readonly numbers: TextBoard[];
  private readonly balloons: Balloons;
  private readonly confetti;
  private readonly fireworks: Fireworks;

  constructor({ spot, ground, steps, half }: Ceremony, private readonly calm: boolean) {
    const random = seededRandom(41);
    this.root.name = 'podium';
    this.root.position.set(spot.x, ground, spot.z);
    this.root.rotation.y = spot.yaw + Math.PI;
    this.numbers = steps.map((step) => buildStep(this.root, step, random));
    this.balloons = new Balloons(steps, half, random);
    this.confetti = createConfetti(half, calm, random);
    this.fireworks = new Fireworks(calm, random);
    this.root.add(this.balloons.root, this.confetti, this.fireworks.points);
    this.update(0, 900);
  }

  /** `tall` is de hoogte van het beeld in beeldpunten. */
  update(time: number, tall: number): void {
    this.balloons.update(time, this.calm);
    this.confetti.material.uniforms.clock!.value = time;
    this.fireworks.update(time);
    for (const { material } of [this.confetti, this.fireworks.points]) material.uniforms.tall!.value = tall;
  }

  /** Geeft alles terug aan de videokaart. Hout en verf zijn van het hele spel, dus die blijven. */
  dispose(): void {
    this.root.removeFromParent();
    this.balloons.dispose();
    for (const { material } of [this.confetti, this.fireworks.points]) material.dispose();
    this.root.traverse((part) => {
      if (!(part instanceof THREE.Mesh || part instanceof THREE.Points)) return;
      part.geometry.dispose();
      const { map } = part.material as THREE.MeshStandardMaterial;
      if (this.numbers.some(({ texture }) => texture === map)) (part.material as THREE.Material).dispose();
    });
    for (const { texture } of this.numbers) texture.dispose();
  }
}
