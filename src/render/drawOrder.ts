import type * as THREE from 'three';

/**
 * In welke volgorde gewone dingen getekend worden. Het beeld wordt er niet anders van: wat vooraan staat, zie je toch wel.
 * Maar een videokaart slaat een beeldpunt over als er al iets dichterbij getekend is. Daarom eerst wat dicht is, van
 * dichtbij naar ver weg, dan het gras, en dan pas blad en haar: daarvan weet de videokaart pas laat waar de gaten zitten.
 * Huid komt na de vacht die erop ligt, want daar zie je bijna niets van.
 * De grond komt als laatste, want daar staat bijna overal iets voor. Eerst de paden, dan het gazon dat eronder doorloopt.
 */
const PLACES = { gras: 1, huid: 3, pad: 4, grond: 5 } as const;
const [SOLID, HOLED] = [0, 2];
const places = new WeakMap<THREE.Material, number>();

/** Zet een materiaal op een eigen plek in de volgorde. */
export function drawAs<M extends THREE.Material>(material: M, place: keyof typeof PLACES): M {
  places.set(material, PLACES[place]);
  return material;
}

/** Per nummer van een materiaal de plek. Een lijst is sneller dan een `WeakMap`, en dit gebeurt duizenden keren per beeld. */
const known: number[] = [];
function placeOf(material: THREE.Material): number {
  const place = places.get(material) ?? (material.alphaTest > 0 || material.alphaToCoverage ? HOLED : SOLID);
  return (known[material.id] = place);
}

/** Wat Three.js van elk ding in de rij weet. `z` is de afstand tot de camera. */
interface Item { id: number; groupOrder: number; renderOrder: number; material: THREE.Material; z: number }

export function byDepth(a: Item, b: Item): number {
  if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
  if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
  if (a.material !== b.material) {
    const apart = (known[a.material.id] ?? placeOf(a.material)) - (known[b.material.id] ?? placeOf(b.material));
    if (apart !== 0) return apart;
  }
  return a.z - b.z || a.id - b.id;
}
