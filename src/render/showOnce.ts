import type * as THREE from 'three';

/**
 * Laat iets zien tot het echt getekend is, ook in de schaduw. Zo heeft de videokaart de shader al klaar als het echte ding
 * tijdens het spelen verschijnt. De schaduw telt pas na het eerste beeld: daarvoor kent Three.js de lampen nog niet, en maakt
 * het een shader waar je later niets aan hebt.
 */
export function showOnce(mesh: THREE.Mesh): void {
  let [isDrawn, hasShadow] = [false, !mesh.castShadow];
  mesh.onAfterShadow = () => { hasShadow ||= isDrawn; };
  mesh.onAfterRender = () => {
    if (hasShadow) mesh.visible = false;
    isDrawn = true;
  };
}
