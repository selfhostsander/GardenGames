import type * as THREE from 'three';
import { DoubleSide } from 'three';
import type { Finish } from '../surface';
import { plain, surface } from '../surface';

/** De stof van de was: glad (rubber, doek, plastic) of gebreid. */
export type Fabric = 'glad' | 'wol';

/** Hoe hard het waait bij de waslijn. In een storm wappert alles, en wie weinig beweging wil zien, heeft windstil weer. */
export const BREEZE = { value: 1 };

const flutter = (shader: THREE.WebGLProgramParametersWithUniforms): void => {
  shader.uniforms.breeze = BREEZE;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float loose;\nuniform float breeze;\nuniform float worldTime;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      float gust = worldTime * ( 2.2 + breeze * 1.6 );
      transformed += loose * breeze * 0.009 * vec3( sin( gust + position.y * 26.0 + position.z * 9.0 ), sin( gust * 1.3 + position.x * 21.0 ) * 0.6, cos( gust * 0.9 + position.y * 19.0 + position.x * 13.0 ) );`);
};

const make = (fabric: Fabric, finish: Finish): THREE.MeshStandardMaterial => {
  const options = { ...finish, side: DoubleSide, vertexColors: true, pooled: true } as const;
  return fabric === 'wol' ? surface('wol', { ...options, relief: 1.4 }) : plain('#ffffff', 1, 0, options);
};

const worn = new Map<Fabric, THREE.MeshStandardMaterial>();

/** Kleren aan een dier. Ze lossen net als het dier zelf op als de camera er bijna in zit. */
export function wornFabric(fabric: Fabric): THREE.MeshStandardMaterial {
  const known = worn.get(fabric) ?? make(fabric, { alive: 'lijf', key: `kleren ${fabric}`, extend: flutter });
  worn.set(fabric, known);
  return known;
}

/** Kleren aan de lijn. Waar je naar kijkt, licht op: zie `BowlGlow.row`. */
export const hangingFabric = (fabric: Fabric, { key, extend }: Pick<Finish, 'key' | 'extend'>): THREE.MeshStandardMaterial =>
  make(fabric, { outdoors: true, key: `was ${fabric} ${key}`, extend: (shader) => { flutter(shader); extend?.(shader); } });
