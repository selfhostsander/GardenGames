import * as THREE from 'three';
import type { Strike } from './lightning';

/** Zo ver weg tekenen we de schicht, net voor het einde van wat de camera ziet, en zo groot. */
const [AWAY, WIDE, TALL] = [80, 26, 46];

/** Een bliksemschicht aan de horizon. Je ziet hem een halve tel, achter de huizen en bomen. */
export class Bolt {
  readonly mesh = new THREE.Mesh(new THREE.PlaneGeometry(WIDE, TALL), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { power: { value: 0 }, seed: { value: 0 } },
    vertexShader: 'varying vec2 at;\nvoid main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
    fragmentShader: /* glsl */`
      varying vec2 at;
      uniform float power;
      uniform float seed;
      float hash( float n ) { return fract( sin( n * 91.7 + seed * 517.0 ) * 43758.5453 ); }
      /** Een lijn met hoeken, van grof naar fijn. */
      float crooked( float y, float n ) {
        float x = 0.0, size = 0.5;
        for ( float k = 0.0; k < 4.0; k ++ ) {
          float q = y * ( 5.0 + k * k * 7.0 ), i = floor( q );
          x += ( mix( hash( i + n + k * 40.0 ), hash( i + 1.0 + n + k * 40.0 ), q - i ) - 0.5 ) * size;
          size *= 0.45;
        }
        return x;
      }
      void main() {
        float x = ( at.x - 0.5 ) * 2.0;
        float main_ = abs( x - crooked( at.y, 0.0 ) * 0.7 );
        float fork = 0.35 + 0.4 * hash( 3.0 );
        float branch = abs( x - crooked( at.y, 0.0 ) * 0.7 - ( fork - at.y ) * ( hash( 9.0 ) > 0.5 ? 1.1 : - 1.1 ) - ( crooked( at.y, 200.0 ) - crooked( fork, 200.0 ) ) * 0.5 );
        float light = 0.006 / ( main_ + 0.002 ) + ( at.y < fork ? 0.0025 / ( branch + 0.002 ) * smoothstep( fork - 0.3, fork, at.y ) : 0.0 );
        light *= smoothstep( 0.0, 0.05, at.y ) * smoothstep( 1.0, 0.75, at.y ) * smoothstep( 1.0, 0.7, abs( x ) ) * power;
        gl_FragColor = vec4( vec3( 0.7, 0.78, 1.0 ) * min( light, 3.0 ), 1.0 );
        float cover = clamp( light * 0.8, 0.0, 1.0 );
        if ( cover < 0.01 ) discard;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor = vec4( gl_FragColor.rgb * cover, cover );
      }`,
  }));

  constructor() {
    this.mesh.name = 'bliksem';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 901;
  }

  update(shown: { strike: Strike; age: number } | null, camera: THREE.Vector3, isVeiled: boolean): void {
    const { mesh } = this;
    mesh.visible = isVeiled || shown !== null;
    mesh.material.uniforms.power!.value = shown ? Math.max(0, 1 - shown.age / 0.5) ** 1.5 : 0;
    if (!shown) return;
    const { turn, seed } = shown.strike;
    mesh.material.uniforms.seed!.value = seed;
    mesh.position.set(camera.x + Math.sin(turn) * AWAY, TALL / 2 - 2, camera.z + Math.cos(turn) * AWAY);
    mesh.rotation.y = turn + Math.PI;
  }
}
