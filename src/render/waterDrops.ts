import * as THREE from 'three';
import { GRAVITY } from '../sim/pigeon';
import { SUN_MAP, SUN_MAP_GLSL } from './shadows';
import { WORLD } from './surface';
import { WEATHER } from './weatherShade';

/** Eén druppel of wolkje. Na het geboortemoment rekent de videokaart zelf uit waar hij is. */
export interface Drop {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Over zoveel seconden begint hij. Onder nul is hij al even bezig. */
  wait: number;
  life: number;
  size: number;
  /** Een wolkje nevel: dat valt niet, maar zweeft en wordt groter. */
  mist?: boolean;
}

/** Licht van water in de lucht: de zon vooral van achteren, en verder wat hemel. */
const WATER_LIGHT = /* glsl */`
uniform vec3 sunColor;
uniform vec3 worldSun;
uniform vec3 worldAir;
${SUN_MAP_GLSL}
vec3 waterLight( vec3 at, float lit ) {
  float against = max( 0.0, dot( normalize( at - cameraPosition ), worldSun ) );
  return vec3( 0.42, 0.5, 0.58 ) * worldAir + sunColor * lit * ( 0.1 + 0.5 * pow( against, 6.0 ) );
}`;

const uniforms = () => ({ ...SUN_MAP, sunColor: WORLD.sunColor, worldSun: WORLD.sunDirection, worldAir: WEATHER.worldAir });
const blending = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } as const;

/** Al het losse water: druppels en nevel. Eén vaste voorraad in één tekenopdracht. */
export class WaterDrops {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly from: THREE.InstancedBufferAttribute;
  private readonly fly: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;
  private readonly clock = { value: 0 };
  private next = 0;
  private used = 0;
  private fresh = 0;
  /** Tot dit moment is er nog iets te zien. */
  private busy = 0;

  constructor(private readonly most: number) {
    const geometry = new THREE.InstancedBufferGeometry();
    const { attributes, index } = new THREE.PlaneGeometry(2, 2);
    geometry.setAttribute('position', attributes.position!);
    geometry.setIndex(index);
    const attribute = (name: string, size: number) => {
      const made = new THREE.InstancedBufferAttribute(new Float32Array(most * size), size).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, made);
      return made;
    };
    [this.from, this.fly, this.look] = [attribute('from', 4), attribute('fly', 4), attribute('look', 2)];
    geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      ...blending,
      uniforms: { ...uniforms(), clock: this.clock },
      vertexShader: /* glsl */`
        attribute vec4 from; // plek en geboortemoment
        attribute vec4 fly; // vaart en levensduur
        attribute vec2 look; // maat, en of het nevel is
        uniform float clock;
        varying vec2 vSpot;
        varying vec3 vAt;
        varying vec2 vShow;
        void main() {
          float age = clock - from.w, share = age / fly.w;
          vSpot = position.xy;
          vShow = vec2( 0.0, look.y );
          vAt = from.xyz;
          gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
          if ( age < 0.0 || share >= 1.0 ) return;
          vec3 speed = fly.xyz;
          float size = look.x;
          if ( look.y > 0.5 ) {
            vAt += speed * ( 1.0 - exp( - age * 2.0 ) ) * 0.5;
            size *= 0.45 + 0.75 * sqrt( share );
            vShow.x = min( 1.0, share * 6.0 ) * ( 1.0 - share );
          } else {
            vAt += speed * age - vec3( 0.0, ${(GRAVITY / 2).toFixed(3)} * age * age, 0.0 );
            speed.y -= ${GRAVITY.toFixed(3)} * age;
            vShow.x = 1.0;
          }
          vec4 seen = viewMatrix * vec4( vAt, 1.0 );
          vec2 corner = position.xy * size;
          if ( look.y < 0.5 ) {
            // Een vallende druppel is op een foto een streepje. Kleiner dan een beeldpunt wordt hij flauwer.
            vec2 streak = ( viewMatrix * vec4( speed, 0.0 ) ).xy * 0.011;
            float far = length( streak );
            vec2 along = far > 0.0001 ? streak / far : vec2( 0.0, 1.0 );
            float least = - seen.z * 0.0011;
            vShow.x = min( 1.0, size / least );
            size = max( size, least );
            corner = along * position.y * ( size + far ) + vec2( along.y, - along.x ) * position.x * size;
          }
          vShow.x *= smoothstep( 0.12, look.y > 0.5 ? 1.0 : 0.3, - seen.z );
          seen.xy += corner;
          vAt += ( vec4( corner, 0.0, 0.0 ) * viewMatrix ).xyz;
          gl_Position = projectionMatrix * seen;
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vSpot;
        varying vec3 vAt;
        varying vec2 vShow;
        ${WATER_LIGHT}
        void main() {
          float far = dot( vSpot, vSpot );
          if ( far > 1.0 || vShow.x < 0.01 ) discard;
          float lit = inSun( vAt );
          vec3 light = waterLight( vAt, lit ), bow = vec3( 0.0 );
          float cover;
          if ( vShow.y > 0.5 ) {
            cover = ( 1.0 - far ) * ( 1.0 - far ) * 0.1 * vShow.x;
            // Een regenboog staat altijd 42 graden rond de plek recht tegenover de zon: rood buiten, paars binnen.
            float angle = degrees( acos( clamp( dot( normalize( vAt - cameraPosition ), - worldSun ), - 1.0, 1.0 ) ) );
            float hue = ( angle - 39.4 ) / 3.6;
            if ( hue > 0.0 && hue < 1.0 ) {
              bow = max( vec3( 0.0 ), 1.0 - abs( hue - vec3( 0.8, 0.5, 0.22 ) ) * vec3( 4.4, 3.8, 4.2 ) );
              bow *= sunColor * lit * cover * 0.6;
            }
          } else {
            cover = smoothstep( 1.0, 0.3, far ) * 0.62 * vShow.x;
            // Een druppel is een bolletje: een lichtpunt bovenin en een donkere onderrand.
            light *= 0.62 + 0.5 * vSpot.y;
            light += sunColor * lit * 0.5 * smoothstep( 0.35, 0.0, length( vSpot - vec2( - 0.25, 0.35 ) ) );
          }
          gl_FragColor = vec4( light, 1.0 );
          gl_FragColor.rgb += bow / max( cover, 0.001 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4( gl_FragColor.rgb * cover, cover );
        }`,
    }));
    this.mesh.name = 'waterdruppels';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 955;
  }

  add({ x, y, z, vx, vy, vz, wait, life, size, mist = false }: Drop): void {
    const { next, clock } = this;
    this.from.setXYZW(next, x, y, z, clock.value + wait);
    this.fly.setXYZW(next, vx, vy, vz, life);
    this.look.setXY(next, size, Number(mist));
    this.next = (next + 1) % this.most;
    this.used = Math.max(this.used, next + 1);
    this.fresh++;
    this.busy = Math.max(this.busy, clock.value + wait + life);
  }

  /** Na alle `add`s van dit beeld. */
  update(dt: number): void {
    this.clock.value += dt;
    this.mesh.geometry.instanceCount = this.clock.value < this.busy ? this.used : 0;
    if (!this.fresh) return;
    const fresh = Math.min(this.fresh, this.most);
    const first = this.next - fresh;
    for (const attribute of [this.from, this.fly, this.look]) {
      attribute.clearUpdateRanges();
      const size = attribute.itemSize;
      // De voorraad is een ring, dus het nieuwe stuk kan over het einde heen lopen.
      if (first >= 0) attribute.addUpdateRange(first * size, fresh * size);
      else {
        attribute.addUpdateRange(0, this.next * size);
        attribute.addUpdateRange((this.most + first) * size, -first * size);
      }
      attribute.needsUpdate = true;
    }
    this.fresh = 0;
  }

  clear(): void {
    for (let i = 0; i < this.most; i++) this.fly.setW(i, 0.0001);
    this.fresh = this.most;
    this.busy = 0;
  }
}

/** Een plek in de straal, vanaf de slang geteld. */
export interface StreamPoint { x: number; y: number; z: number; /** Wanneer dit water uit de slang kwam. */ born: number; wide: number; cover: number }

/** Het stuk van de straal dat nog heel is, als een lint dat altijd naar je toe draait. */
export class WaterStream {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly at: THREE.BufferAttribute;
  private readonly along: THREE.BufferAttribute;
  private readonly look: THREE.BufferAttribute;

  constructor(private readonly most: number) {
    const geometry = new THREE.BufferGeometry();
    const attribute = (name: string, size: number) => {
      const made = new THREE.BufferAttribute(new Float32Array(most * 2 * size), size).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, made);
      return made;
    };
    [this.at, this.along, this.look] = [attribute('position', 3), attribute('along', 3), attribute('look', 4)];
    geometry.setIndex(Array.from({ length: most - 1 }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]).flat());
    geometry.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      ...blending,
      side: THREE.DoubleSide,
      uniforms: uniforms(),
      vertexShader: /* glsl */`
        attribute vec3 along;
        attribute vec4 look; // kant, breedte, wanneer het uit de slang kwam, dekking
        varying vec3 vAt;
        varying vec3 vLook;
        void main() {
          vec4 seen = viewMatrix * vec4( position, 1.0 );
          vec3 right = normalize( cross( ( viewMatrix * vec4( along, 0.0 ) ).xyz, - seen.xyz ) + vec3( 1e-6 ) );
          float wide = max( look.y, - seen.z * 0.0012 );
          seen.xyz += right * look.x * wide;
          vAt = position;
          vLook = vec3( look.x, look.z, look.w * min( 1.0, look.y / wide * 1.4 ) );
          gl_Position = projectionMatrix * seen;
        }`,
      fragmentShader: /* glsl */`
        varying vec3 vAt;
        varying vec3 vLook;
        ${WATER_LIGHT}
        float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
        float streaks( vec2 p ) {
          vec2 i = floor( p ), f = p - i;
          f = f * f * ( 3.0 - 2.0 * f );
          return mix( mix( hash( i ), hash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( hash( i + vec2( 0.0, 1.0 ) ), hash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
        }
        void main() {
          // De strepen zitten vast aan het water zelf, dus ze stromen mee.
          float stripe = streaks( vec2( vLook.x * 3.0 + 7.0, vLook.y * 34.0 ) ) * 0.6 + streaks( vec2( vLook.x * 7.0, vLook.y * 90.0 ) ) * 0.4;
          float edge = 1.0 - vLook.x * vLook.x;
          float cover = vLook.z * edge * smoothstep( 1.0 - vLook.z * 1.1, 1.25 - vLook.z * 0.6, stripe + 0.25 );
          if ( cover < 0.01 ) discard;
          float lit = inSun( vAt );
          vec3 light = waterLight( vAt, lit ) * ( 0.6 + 0.65 * stripe );
          light += sunColor * lit * 0.35 * smoothstep( 0.68, 0.95, stripe );
          gl_FragColor = vec4( light, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4( gl_FragColor.rgb * cover, cover );
        }`,
    }));
    this.mesh.name = 'waterstraal';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 954;
  }

  show(points: readonly StreamPoint[]): void {
    const count = Math.min(points.length, this.most);
    for (let i = 0; i < count; i++) {
      const { x, y, z, born, wide, cover } = points[i]!;
      const [a, b] = [points[Math.max(0, i - 1)]!, points[Math.min(count - 1, i + 1)]!];
      for (const side of [0, 1]) {
        this.at.setXYZ(i * 2 + side, x, y, z);
        this.along.setXYZ(i * 2 + side, b.x - a.x, b.y - a.y, b.z - a.z);
        this.look.setXYZW(i * 2 + side, side * 2 - 1, wide, born, cover);
      }
    }
    this.mesh.geometry.setDrawRange(0, Math.max(0, count - 1) * 6);
    if (count) this.at.needsUpdate = this.along.needsUpdate = this.look.needsUpdate = true;
  }
}
