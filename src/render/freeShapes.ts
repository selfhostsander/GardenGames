import * as THREE from 'three';

/** Geeft het geheugen op de videokaart van alle vormen in `root` terug. Teken je hem later weer, dan gaan ze er vanzelf weer heen. */
export function freeShapes(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (object instanceof THREE.InstancedMesh) object.dispose();
    (object as Partial<THREE.Mesh>).geometry?.dispose();
  });
}
