import * as THREE from 'three';
import type { Glow } from './lampField';

/** Een lamp in de tuin, ten opzichte van het voorwerp waar hij in zit. */
type Own = Glow;

/** Onthoudt dat hier 's nachts licht vandaan komt. `facing` is de kant op waar een raam naar kijkt. */
export function shines(object: THREE.Object3D, at: THREE.Vector3, strength: number, facing?: THREE.Vector3): void {
  const own = (object.userData.shines ?? []) as Own[];
  own.push({ at, strength, ...(facing && { facing }) });
  object.userData.shines = own;
}

/** Zet alle lampen in `root` op een rij, met hun plek in de tuin. Doe dit voordat de losse voorwerpen verdwijnen. */
export function keepLights(root: THREE.Object3D): void {
  const all: Glow[] = [];
  root.traverse(({ userData, matrixWorld }) => {
    for (const { at, strength, facing } of (userData.shines ?? []) as Own[]) {
      all.push({ at: at.clone().applyMatrix4(matrixWorld), strength, ...(facing && { facing: facing.clone().transformDirection(matrixWorld) }) });
    }
    delete userData.shines;
  });
  root.userData.lights = [...((root.userData.lights ?? []) as Glow[]), ...all];
}

/** Alle lampen in de tuinen die nu te zien zijn. */
export function lightsIn(root: THREE.Object3D): Glow[] {
  keepLights(root);
  const all: Glow[] = [];
  root.traverseVisible(({ userData }) => all.push(...((userData.lights ?? []) as Glow[])));
  delete root.userData.lights;
  return all;
}
