import * as THREE from 'three';

/**
 * Hoe nat een dier is, voor de shader. Alle dieren van een soort delen hun materiaal, dus een gewone uniform kan niet. Wel
 * eigen is `bindMatrixInverse` van elke vorm met botten. Daarvan doet de onderste rij niets, dus daar past één getal in.
 */
export const SOAKED_GLSL = { declare: 'varying float vWet;\nvarying vec3 vWetAt;', clump: /* glsl */`
  float wetHash( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
  /** Natte plukken, langer dan breed, met zachte overgangen: 1 is boven op een pluk en 0 ertussen. */
  float wetClump( vec3 at ) {
    vec3 p = at * vec3( 190.0, 48.0, 130.0 ) + sin( at.zxy * 47.0 ) * 1.2, i = floor( p ), f = p - i;
    f = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 );
    vec2 o = vec2( 0.0, 1.0 );
    return mix(
      mix( mix( wetHash( i ), wetHash( i + o.yxx ), f.x ), mix( wetHash( i + o.xyx ), wetHash( i + o.yyx ), f.x ), f.y ),
      mix( mix( wetHash( i + o.xxy ), wetHash( i + o.yxy ), f.x ), mix( wetHash( i + o.xyy ), wetHash( i + o.yyy ), f.x ), f.y ), f.z );
  }`, read: /* glsl */`
  vWetAt = position;
  #ifdef USE_SKINNING
    vWet = bindMatrixInverse[ 0 ].w;
  #else
    vWet = 0.0;
  #endif` };

const known = new WeakMap<THREE.Object3D, { value: number }>();

/** Maakt een dier nat, van 0 tot 1. */
export function soakAnimal(root: THREE.Object3D, amount: number): void {
  let wet = known.get(root);
  if (!wet) {
    if (amount === 0) return;
    const own = (wet = { value: 0 });
    known.set(root, own);
    root.traverse((part) => {
      if (!(part instanceof THREE.SkinnedMesh)) return;
      const before = part.onBeforeRender;
      // Three.js rekent deze matrix elk beeld opnieuw uit, dus pas vlak voor het tekenen.
      part.onBeforeRender = function (...args) {
        before.apply(this, args);
        part.bindMatrixInverse.elements[3] = own.value;
      };
    });
  }
  wet.value = amount;
}
