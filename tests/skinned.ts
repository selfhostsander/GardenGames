import * as THREE from 'three';

/** Alle punten van een model zoals het er nu bij zit, met de botten meegerekend. In wereldmaten. */
export function skinnedPoints(root: THREE.Object3D): THREE.Vector3[] {
  // Botten kunnen naast het model hangen, dus alles vanaf de bovenkant bijwerken.
  let top = root;
  while (top.parent) top = top.parent;
  top.updateMatrixWorld(true);
  const points: THREE.Vector3[] = [];
  const visit = (part: THREE.Object3D) => {
    if (!part.visible) return;
    // Van een dier is er een fijne en een eenvoudige versie. De eenvoudige heeft dezelfde omtrek.
    if (part instanceof THREE.LOD) return visit(part.levels.at(-1)!.object);
    if (part instanceof THREE.Mesh) {
      const { count } = part.geometry.attributes.position!;
      if (part instanceof THREE.SkinnedMesh) part.skeleton.update();
      for (let i = 0; i < count; i++) points.push(part.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(part.matrixWorld));
    }
    part.children.forEach(visit);
  };
  visit(root);
  return points;
}
