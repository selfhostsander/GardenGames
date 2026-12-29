import * as THREE from 'three';

/** Three.js maakt voor een plaatje een andere shader dan voor het scherm, en een schaduw is een plaatje. */
const target = new THREE.WebGLRenderTarget(1, 1);
const FLIPPED = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };

/** Het materiaal waarmee Three.js straks de schaduw tekent. Dit volgt `getDepthMaterial` in WebGLShadowMap. */
function depthOf({ side, shadowSide, map = null, alphaMap = null, alphaTest }: THREE.MeshStandardMaterial, own?: THREE.Material): THREE.Material {
  return Object.assign(own ?? new THREE.MeshDepthMaterial(), { side: shadowSide ?? FLIPPED[side], map, alphaMap, alphaTest });
}

/**
 * Laat de browser de shaders vertalen waarmee de schaduw van dit ding en alles erin getekend wordt. `compileAsync` slaat die
 * over, en dan staat het spel bij de eerste schaduw op elke shader apart te wachten.
 */
export function translateShadow(renderer: THREE.WebGLRenderer, root: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene): Promise<unknown> {
  const jobs: Promise<unknown>[] = [];
  const before = renderer.getRenderTarget();
  const { fog } = scene;
  renderer.setRenderTarget(target);
  // Een schaduw kent geen mist. Mét mist is het een andere shader, en dan is dit voor niets.
  scene.fog = null;
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || !object.castShadow) return;
    for (const material of [object.material].flat() as THREE.MeshStandardMaterial[]) {
      // Hetzelfde ding, maar dan met het materiaal van zijn schaduw.
      const standIn = Object.create(object, { material: { value: depthOf(material, object.customDepthMaterial) }, children: { value: [] } }) as THREE.Mesh;
      jobs.push(renderer.compileAsync(standIn, camera, scene));
    }
  });
  scene.fog = fog;
  renderer.setRenderTarget(before);
  return Promise.all(jobs);
}
