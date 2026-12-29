import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { familyOf, together } from '../surface';

/** Een vorm met alleen wat een effen materiaal nodig heeft, zodat alles bij elkaar past. */
function bare(shape: THREE.BufferGeometry): THREE.BufferGeometry {
  const geometry = shape.clone();
  for (const name of Object.keys(geometry.attributes)) if (name !== 'position' && name !== 'normal') geometry.deleteAttribute(name);
  geometry.clearGroups();
  return geometry.index ? geometry : geometry.setIndex(Array.from({ length: geometry.attributes.position!.count }, (_, i) => i));
}

/**
 * Losse vormen van effen materialen samen in één keer te tekenen. Kleur, glans en metaal gaan mee in de hoekpunten. Bij negen kippen
 * op een telefoon is het aantal tekenopdrachten wat telt, en niet het aantal driehoeken. Alles moet van `plain` komen, zonder gloed. `receives` is of er schaduw op valt.
 */
export function pooled(parts: readonly (readonly [THREE.BufferGeometry, THREE.MeshStandardMaterial])[], receives = true): THREE.Mesh {
  if (parts.some(([, material]) => familyOf(material) === null)) throw new Error('Alleen effen materialen zonder gloed kunnen samen.');
  // Een lap die je van twee kanten ziet, maakt het geheel tweezijdig. Bij dichte vormen zie je daar niets van.
  const { side } = parts.find(([, { side }]) => side === THREE.DoubleSide)?.[1] ?? parts[0]![1];
  let shared = parts[0]![1];
  const shapes = parts.map(([shape, material]) => {
    const geometry = bare(shape);
    const known = together(material, geometry);
    if (material.side === side) shared = known;
    return geometry;
  });
  const mesh = new THREE.Mesh(mergeGeometries(shapes), shared);
  mesh.castShadow = true;
  mesh.receiveShadow = receives;
  return mesh;
}
