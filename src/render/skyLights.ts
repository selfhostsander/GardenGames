import * as THREE from 'three';
import type { Weather } from '../sim/weather';
import { skyMaterial } from './sky';
import { LOOKS } from './weather';

/**
 * Het licht van de hemel bij elk weer, als omgeving voor alle materialen. Elk weer wordt één keer gemaakt. Tijdens het
 * overgaan mengen we twee daarvan: dat zijn kleine plaatjes, dus het kost bijna niets.
 */
export class SkyLights {
  private readonly generator: THREE.PMREMGenerator;
  private readonly scene = new THREE.Scene();
  private readonly dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly made = new Map<Weather, THREE.WebGLCubeRenderTarget>();
  /** Hierin komt het mengsel. Er zijn er twee, want wie onderweg van gedachten verandert begint bij een mengsel. */
  private readonly mixed: THREE.WebGLCubeRenderTarget[];
  private now: THREE.Texture;
  private from: THREE.Texture;
  private readonly box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.ShaderMaterial({
    name: 'hemellicht mengen', side: THREE.BackSide, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
    uniforms: { before: { value: null }, after: { value: null }, share: { value: 0 }, lod: { value: 0 } },
    vertexShader: 'varying vec3 way;\nvoid main() { way = position; gl_Position = projectionMatrix * mat4( mat3( modelViewMatrix ) ) * vec4( position, 1.0 ); }',
    fragmentShader: /* glsl */`
      varying vec3 way;
      uniform samplerCube before;
      uniform samplerCube after;
      uniform float share;
      uniform float lod;
      void main() {
        gl_FragColor = mix( textureLod( before, way, lod ), textureLod( after, way, lod ), share );
      }`,
  }));

  constructor(private readonly renderer: THREE.WebGLRenderer, clouds: THREE.Texture, first: Weather) {
    this.generator = new THREE.PMREMGenerator(renderer);
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), skyMaterial(clouds, false));
    this.dome.frustumCulled = this.box.frustumCulled = false;
    this.scene.add(this.dome);
    this.now = this.from = this.of(first);
    // Alvast één keer mengen, tijdens het laden. Dan hapert het straks niet.
    this.mixed = [this.shoot(first), this.shoot(first)];
    this.at(first, 0);
    this.now = this.from;
  }

  private shoot(weather: Weather): THREE.WebGLCubeRenderTarget {
    (this.dome.material.uniforms.skyWeather!.value as THREE.Vector4).fromArray(LOOKS[weather].sky);
    return this.generator.fromScene(this.scene, 0, 0.1, 100);
  }

  private of(weather: Weather): THREE.Texture {
    let target = this.made.get(weather);
    if (!target) this.made.set(weather, (target = this.shoot(weather)));
    return target.texture;
  }

  /** Vanaf nu op weg naar ander weer. Maakt alvast wat daarvoor nodig is. */
  leave(weather: Weather): void {
    this.from = this.now;
    this.of(weather);
  }

  /** Het licht op dit moment. Bij `share` 1 is dat gewoon dat van `weather`. */
  at(weather: Weather, share: number): THREE.Texture {
    if (share >= 1) return (this.now = this.from = this.of(weather));
    const { renderer, box, from } = this;
    const into = this.mixed.find(({ texture }) => texture !== from)!;
    const { before, after, share: part, lod } = box.material.uniforms as Record<'before' | 'after' | 'share' | 'lod', THREE.IUniform>;
    [before.value, after.value, part.value] = [from, this.of(weather), share];
    const eye = new THREE.CubeCamera(0.1, 10, into);
    for (let level = 0; level < into.texture.mipmaps!.length; level++) {
      // Three.js past dit niet zelf aan de maat van de kleinere plaatjes aan.
      into.viewport.set(0, 0, into.width >> level, into.height >> level);
      lod.value = level;
      eye.activeMipmapLevel = level;
      eye.update(renderer, box as unknown as THREE.Scene);
    }
    into.viewport.set(0, 0, into.width, into.height);
    return (this.now = into.texture);
  }

  dispose(): void {
    for (const target of [...this.made.values(), ...this.mixed]) target.dispose();
    this.generator.dispose();
    this.dome.geometry.dispose();
    this.dome.material.dispose();
    this.box.geometry.dispose();
    this.box.material.dispose();
  }
}
