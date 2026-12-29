import * as THREE from 'three';
import { surface, type Finish, type SurfaceOptions } from './surface';
import type { SurfaceName } from './surfaces';

/** Zo ver veert een bordje omhoog. */
const LIFT = 0.045;
/** Hoe stijf de veer is en hoe snel hij uitdempt: één keer doorschieten en dan stil. */
const [STIFFNESS, DAMPING] = [190, 13];

/** Het licht zit vooral in de randen, dus de kleur en de vorm blijven goed te zien. `amount` loopt van 0 tot 1. */
const shine = (shader: THREE.WebGLProgramParametersWithUniforms, declare: string, amount: string): void => {
  shader.fragmentShader = shader.fragmentShader
    .replace('void main() {', `${declare}\nvoid main() {`)
    .replace('#include <emissivemap_fragment>', /* glsl */`#include <emissivemap_fragment>
      float turnedAway = 1.0 - abs( dot( normalize( vViewPosition ), normal ) );
      totalEmissiveRadiance += diffuseColor.rgb * vec3( 1.0, 0.86, 0.66 ) * ${amount} * ( 0.55 + 2.2 * turnedAway * turnedAway );`);
};

interface Bowl {
  /** Het bordje met zijn tekst en schroeven. De palen blijven staan. */
  board: { part: THREE.Object3D; y: number }[];
  glow: { value: number };
  /** Wat er in een rij mee oplicht. */
  lamps: ((amount: number) => void)[];
  near: number;
  height: number;
  speed: number;
}

/** De voerbak of kooi waar je staat licht op, en het bordje van een voerbak veert omhoog. Alleen beeld, en alleen voor jezelf. */
export class BowlGlow {
  private readonly bowls = new Map<string, Bowl>();

  /** Verf of glazuur dat oplicht als je bij deze bak staat. */
  paint(id: string, name: SurfaceName, options: SurfaceOptions): THREE.MeshStandardMaterial {
    const { glow } = this.bowl(id);
    return surface(name, {
      ...options,
      key: 'voerbak',
      extend: (shader) => {
        shader.uniforms.bowlGlow = glow;
        shine(shader, 'uniform float bowlGlow;', 'bowlGlow');
      },
    });
  }

  /**
   * Hetzelfde voor een hele rij die in één keer getekend wordt. Welke van de rij het is, staat per hoekpunt (of per
   * exemplaar) in `lamp`: de plek in `ids`.
   */
  row(ids: readonly string[]): Pick<Finish, 'extend' | 'key'> {
    const glows = { value: new Float32Array(ids.length) };
    ids.forEach((id, i) => this.bowl(id).lamps.push((amount) => { glows.value[i] = amount; }));
    return {
      key: `rij van ${ids.length}`,
      extend: (shader) => {
        shader.uniforms.rowGlow = glows;
        shader.vertexShader = shader.vertexShader
          .replace('void main() {', `attribute float lamp;\nuniform float rowGlow[ ${ids.length} ];\nvarying float vGlow;\nvoid main() {\nvGlow = rowGlow[ int( lamp + 0.5 ) ];`);
        // Een kooi is maar een dun geraamte, dus dat mag wat feller.
        shine(shader, 'varying float vGlow;', 'vGlow * 1.6');
      },
    };
  }

  /** Dit deel van het bordje veert mee omhoog. */
  lifts(id: string, part: THREE.Object3D): void {
    this.bowl(id).board.push({ part, y: part.position.y });
  }

  /** Alles wat beweegt, en dus niet met de rest van de tuin samengevoegd mag worden. */
  get moving(): THREE.Object3D[] {
    return [...this.bowls.values()].flatMap(({ board }) => board.map(({ part }) => part));
  }

  /** `calm` is voor wie liever weinig beweging ziet: dan licht de bak alleen op. */
  update(near: string | null, dt: number, calm: boolean): void {
    for (const [id, bowl] of this.bowls) {
      const wanted = Number(id === near);
      if (bowl.near === wanted && bowl.height === wanted && bowl.speed === 0) continue;
      bowl.near += (wanted - bowl.near) * Math.min(1, dt * 12);
      if (Math.abs(wanted - bowl.near) < 0.01) bowl.near = wanted;
      // In kleine stapjes, anders slaat de veer op hol als het beeld hapert.
      const steps = Math.ceil(dt / 0.01);
      for (let i = 0; i < steps; i++) {
        bowl.speed += ((wanted - bowl.height) * STIFFNESS - bowl.speed * DAMPING) * (dt / steps);
        bowl.height += bowl.speed * (dt / steps);
      }
      if (Math.abs(wanted - bowl.height) < 0.002 && Math.abs(bowl.speed) < 0.02) [bowl.height, bowl.speed] = [wanted, 0];
      bowl.glow.value = bowl.near;
      for (const lamp of bowl.lamps) lamp(bowl.near);
      for (const { part, y } of bowl.board) part.position.y = y + (calm ? 0 : bowl.height * LIFT * part.scale.y);
    }
  }

  private bowl(id: string): Bowl {
    let bowl = this.bowls.get(id);
    if (!bowl) this.bowls.set(id, (bowl = { board: [], glow: { value: 0 }, lamps: [], near: 0, height: 0, speed: 0 }));
    return bowl;
  }
}
