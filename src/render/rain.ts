import * as THREE from 'three';
import { quality } from './quality';
import { WORLD } from './surface';
import { seededRandom } from './textures';
import { WEATHER } from './weatherShade';

/** Zoveel druppels, spetters en waaiende blaadjes zijn er tegelijk om de camera heen. */
const AMOUNT = {
  laag: { drops: 800, splashes: 170, leaves: 14 },
  middel: { drops: 1900, splashes: 420, leaves: 26 },
  hoog: { drops: 3000, splashes: 700, leaves: 34 },
} as const;
/** Wie liever weinig beweging ziet, krijgt dit deel van de druppels. */
const CALM_SHARE = 0.35;
/** Zo snel valt regen, in meters per seconde, en zoveel van de wind krijgt hij mee. */
const FALL = 8.6;
const CARRIED = 1.35;
/** De blokken lucht waar druppels in vallen: vlakbij veel, en verderop minder en groter. Gaat er een onderuit, dan begint hij weer bovenaan. */
const [NEAR, WIDE] = [{ size: 9, tall: 7 }, { size: 27, tall: 14 }];
/** Na zoveel meter begint elk blok opnieuw, dus dan mag ook de teller terug naar nul. */
const LOOP = { across: 27 * 9, down: 14 * 7 };

const blended = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } as const;

const LANDS_GLSL = /* glsl */`
uniform sampler2D rainMap;
uniform vec4 rainPlace;
float landsAt( vec2 at ) { return textureLod( rainMap, ( at + rainPlace.xy ) * rainPlace.zw, 0.0 ).r; }`;
/** Een druppel vangt licht van de hemel, en 's nachts of in een flits evenveel minder of meer als de rest. */
const DROP_LIGHT = 'vec3( 0.8, 0.86, 0.92 ) * worldAir';

/** Heel vaak dezelfde kleine vorm, met vier willekeurige getallen per stuk. */
function many(count: number, seed: number, material: THREE.ShaderMaterial, name: string): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  const geometry = new THREE.InstancedBufferGeometry();
  const { attributes, index } = new THREE.PlaneGeometry(2, 2);
  const random = seededRandom(seed);
  geometry.setAttribute('position', attributes.position!);
  geometry.setIndex(index);
  geometry.setAttribute('odd', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, () => random()), 4));
  geometry.instanceCount = count;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.renderOrder = 952;
  return mesh;
}

/** Vallende regen, spetters op alles waar hij neerkomt, en blaadjes in de storm. Alles beweegt op de videokaart. */
export class Rain {
  readonly root = new THREE.Group();
  private readonly amount = AMOUNT[quality().tier];
  private readonly fallen = { value: new THREE.Vector3() };
  private readonly speed = { value: new THREE.Vector3(0, -FALL, 0) };
  private readonly blown = { value: new THREE.Vector2() };
  private readonly shared = { worldAir: WEATHER.worldAir, worldTime: WORLD.time, rainMap: WEATHER.rainMap, rainPlace: WEATHER.rainPlace };

  private readonly drops = many(this.amount.drops, 301, new THREE.ShaderMaterial({
    ...blended,
    uniforms: { ...this.shared, fallen: this.fallen, speed: this.speed },
    vertexShader: /* glsl */`
      attribute vec4 odd;
      uniform vec3 fallen;
      uniform vec3 speed;
      varying vec2 vSpot;
      varying float vShow;
      ${LANDS_GLSL}
      void main() {
        vec3 box = odd.w < 0.62 ? vec3( ${NEAR.size.toFixed(1)}, ${NEAR.tall.toFixed(1)}, ${NEAR.size.toFixed(1)} ) : vec3( ${WIDE.size.toFixed(1)}, ${WIDE.tall.toFixed(1)}, ${WIDE.size.toFixed(1)} );
        vec3 middle = cameraPosition + vec3( 0.0, box.y * 0.22, 0.0 );
        vec3 place = mod( odd.xyz * box + fallen - middle, box ) - box * 0.5 + middle;
        vSpot = position.xy;
        gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
        vShow = 0.0;
        if ( place.y < landsAt( place.xz ) ) return;
        vec4 seen = viewMatrix * vec4( place, 1.0 );
        float far = - seen.z;
        if ( far < 0.25 ) return;
        // Tijdens het kijken valt een druppel verder: je ziet een streepje.
        vec2 streak = ( viewMatrix * vec4( speed, 0.0 ) ).xy * ( 0.011 + 0.012 * fract( odd.w * 37.0 ) );
        float size = 0.0018 + 0.002 * fract( odd.w * 91.0 );
        float least = far * 0.0009;
        vShow = min( 1.0, size / least ) * smoothstep( 0.25, 1.1, far );
        vShow *= 1.0 - smoothstep( 0.36, 0.5, max( abs( place.x - cameraPosition.x ), abs( place.z - cameraPosition.z ) ) / box.x );
        size = max( size, least );
        vec2 along = normalize( streak + vec2( 0.0, 1e-5 ) );
        seen.xy += streak * position.y + vec2( along.y, - along.x ) * position.x * size;
        gl_Position = projectionMatrix * seen;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 worldAir;
      varying vec2 vSpot;
      varying float vShow;
      void main() {
        float cover = vShow * ( 1.0 - vSpot.x * vSpot.x ) * smoothstep( 1.0, 0.2, abs( vSpot.y ) ) * 0.62;
        gl_FragColor = vec4( ${DROP_LIGHT}, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor = vec4( gl_FragColor.rgb * cover, cover );
      }`,
  }), 'regen');

  private readonly splashes = many(this.amount.splashes, 302, new THREE.ShaderMaterial({
    ...blended,
    uniforms: { ...this.shared },
    vertexShader: /* glsl */`
      attribute vec4 odd;
      uniform float worldTime;
      varying vec2 vSpot;
      varying vec3 vAge;
      varying float vOdd;
      ${LANDS_GLSL}
      vec2 random( vec2 p ) { return fract( sin( vec2( dot( p, vec2( 127.1, 311.7 ) ), dot( p, vec2( 269.5, 183.3 ) ) ) ) * 43758.5453 ); }
      void main() {
        float life = worldTime * 2.6 + odd.w * 9.0, turn = mod( floor( life ), 512.0 );
        const float BOX = 11.0;
        vec2 at = ( random( odd.xy * 61.0 + turn * 0.37 ) + odd.zx ) * BOX;
        at = mod( at - cameraPosition.xz, BOX ) - BOX * 0.5 + cameraPosition.xz;
        vec3 place = vec3( at.x, landsAt( at ) + 0.004, at.y );
        vAge = vec3( life - floor( life ), odd.w, 1.0 );
        vOdd = fract( odd.w * 17.0 + turn * 0.137 );
        vSpot = position.xy;
        vec4 seen = viewMatrix * vec4( place, 1.0 );
        float size = 0.02 + 0.02 * odd.x;
        if ( odd.y < 0.35 ) {
          // Een kring, plat op de grond.
          vAge.z = 0.0;
          seen = viewMatrix * vec4( place + vec3( position.x, 0.0, position.y ) * size * 1.5, 1.0 );
        } else seen.xyz += viewMatrix[ 1 ].xyz * ( position.y + 0.9 ) * size + vec3( position.x * size, 0.0, 0.01 );
        gl_Position = projectionMatrix * seen;
        vAge.y = smoothstep( 0.3, 0.9, - seen.z ) * ( 1.0 - smoothstep( BOX * 0.32, BOX * 0.5, - seen.z ) );
        if ( vAge.y <= 0.0 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 worldAir;
      varying vec2 vSpot;
      varying vec3 vAge;
      varying float vOdd;
      void main() {
        float cover = 0.0;
        if ( vAge.z < 0.5 ) {
          float r = length( vSpot ) - 0.15 - 0.75 * vAge.x;
          cover = smoothstep( 0.14, 0.0, abs( r ) ) * ( 1.0 - vAge.x ) * 0.4;
        } else {
          // Een paar druppels die opspringen en weer vallen, elk op hun eigen manier, met een zuiltje in het midden.
          for ( int i = 0; i < 4; i ++ ) {
            vec2 own = fract( vec2( 0.37, 0.61 ) * float( i + 1 ) + vOdd * vec2( 7.0, 13.0 ) );
            vec2 at = vec2( ( own.x - 0.5 ) * 2.0 * ( 0.15 + 0.75 * vAge.x ), - 0.9 + ( 1.6 + 2.4 * own.y ) * vAge.x * ( 1.1 - vAge.x ) );
            cover = max( cover, smoothstep( 0.05 + 0.07 * own.y, 0.0, length( ( vSpot - at ) * vec2( 1.0, 0.7 ) ) ) );
          }
          float column = 0.7 * smoothstep( 0.22, 0.0, abs( vSpot.x ) ) * smoothstep( 0.1 - vAge.x, - 0.9, vSpot.y ) * ( 1.0 - smoothstep( 0.0, 0.5, vAge.x ) );
          cover = max( cover, column ) * ( 1.0 - vAge.x * vAge.x ) * 0.75;
        }
        cover *= vAge.y;
        if ( cover < 0.01 ) discard;
        gl_FragColor = vec4( ${DROP_LIGHT}, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor = vec4( gl_FragColor.rgb * cover, cover );
      }`,
  }), 'spetters');

  private readonly leaves = many(this.amount.leaves, 303, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...this.shared, blown: this.blown, power: { value: 0 } },
    vertexShader: /* glsl */`
      attribute vec4 odd;
      uniform vec2 blown;
      uniform float worldTime;
      uniform float power;
      varying vec2 vSpot;
      varying vec4 vTint;
      ${LANDS_GLSL}
      void main() {
        const vec3 BOX = vec3( 17.0, 3.6, 17.0 );
        float t = worldTime * ( 1.0 + odd.x ) + odd.w * 40.0;
        vec3 place = odd.xyz * BOX;
        place.xz += blown * ( 0.7 + 0.6 * odd.w ) + vec2( sin( t * 1.3 ), cos( t * 1.1 ) ) * 0.5;
        place.y = mod( place.y + sin( t * 0.9 ) * 0.7 + sin( t * 2.3 ) * 0.2, BOX.y );
        place.xz = mod( place.xz - cameraPosition.xz, BOX.xz ) - BOX.xz * 0.5 + cameraPosition.xz;
        vec3 spin = vec3( t * 4.1, t * 2.7, t * 3.3 );
        vec3 side = normalize( vec3( cos( spin.x ), sin( spin.y ) * 0.8, sin( spin.x ) ) ), way = normalize( cross( side, vec3( sin( spin.z ), 0.7, cos( spin.z ) ) ) );
        vec3 corner = ( side * position.x * 0.017 + way * position.y * 0.03 ) * ( 0.8 + 0.6 * odd.z ) * power;
        vSpot = position.xy;
        vTint = vec4( mix( vec3( 0.42, 0.17, 0.03 ), mix( vec3( 0.12, 0.2, 0.03 ), vec3( 0.45, 0.33, 0.06 ), step( 0.5, odd.y ) ), step( 0.45, odd.w ) ), 0.6 + 0.4 * abs( cross( side, way ).y ) );
        gl_Position = projectionMatrix * viewMatrix * vec4( place + corner, 1.0 );
        if ( power <= 0.0 || place.y < landsAt( place.xz ) || distance( place, cameraPosition ) < 1.2 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 worldAir;
      varying vec2 vSpot;
      varying vec4 vTint;
      void main() {
        // Een blaadje: spits aan beide kanten, met een nerf.
        if ( abs( vSpot.x ) > 1.0 - vSpot.y * vSpot.y ) discard;
        gl_FragColor = vec4( vTint.rgb * vTint.a * ( 1.0 - 0.3 * smoothstep( 0.12, 0.0, abs( vSpot.x ) ) ) * vec3( 1.3 ) * worldAir, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }), 'waaiende blaadjes');

  constructor() {
    this.leaves.renderOrder = 0;
    this.root.add(this.drops, this.splashes, this.leaves);
  }

  /** `rain` en `storm` lopen van 0 tot 1. Achter de sluier wordt alles één keer getekend, dan hapert het straks niet. */
  update(dt: number, rain: number, storm: number, wind: THREE.Vector2, calm: boolean, isVeiled: boolean): void {
    const { drops, splashes, leaves, amount, fallen: { value: fallen }, speed: { value: speed }, blown: { value: blown } } = this;
    speed.set(wind.x * CARRIED, -FALL, wind.y * CARRIED);
    fallen.addScaledVector(speed, dt);
    fallen.set(fallen.x % LOOP.across, fallen.y % LOOP.down, fallen.z % LOOP.across);
    blown.addScaledVector(wind, dt * 1.7);
    const share = rain * (calm ? CALM_SHARE : 1);
    drops.geometry.instanceCount = isVeiled ? 1 : Math.ceil(amount.drops * share);
    splashes.geometry.instanceCount = isVeiled ? 1 : Math.ceil(amount.splashes * share);
    drops.visible = splashes.visible = isVeiled || share > 0;
    leaves.visible = isVeiled || (storm > 0 && !calm);
    leaves.material.uniforms.power!.value = storm;
  }
}
