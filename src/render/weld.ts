import * as THREE from 'three';

/**
 * Veel vormen hebben voor elke driehoek drie eigen punten, ook als de driehoek ernaast precies dezelfde punten heeft. `weld`
 * houdt er daarvan één over. Je ziet geen verschil, maar de videokaart rekent en bewaart ongeveer de helft.
 */

const welded = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** Geeft dezelfde vorm zonder dubbele punten. Alleen wat tot op de laatste bit gelijk is telt als dubbel. */
export function weld(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  if (geometry.index) return geometry;
  const known = welded.get(geometry);
  if (known) return known;
  const all = Object.entries(geometry.attributes);
  if (all.some(([, { array }]) => !(array instanceof Float32Array)) || Object.keys(geometry.morphAttributes).length > 0) return geometry;
  const { count } = geometry.attributes.position!;
  const bits = all.map(([, { array, itemSize }]) => ({ from: new Uint32Array(array.buffer, array.byteOffset, array.length), size: itemSize }));
  /** Bij elke uitkomst van de som hieronder het punt dat we al hadden. */
  const table = new Int32Array(2 ** Math.ceil(Math.log2(count * 2))).fill(-1);
  const last = table.length - 1;
  const index = new Uint32Array(count);
  const kept = new Uint32Array(count);
  let left = 0;
  const isSame = (a: number, b: number): boolean => {
    for (const { from, size } of bits) for (let k = 0; k < size; k++) if (from[a * size + k] !== from[b * size + k]) return false;
    return true;
  };
  for (let i = 0; i < count; i++) {
    let sum = 0;
    for (const { from, size } of bits) for (let k = 0; k < size; k++) sum = Math.imul(sum ^ from[i * size + k]!, 0x9e3779b1) ^ (sum >>> 15);
    let slot = (sum ^ (sum >>> 16)) & last;
    while (table[slot] !== -1 && !isSame(kept[table[slot]!]!, i)) slot = (slot + 1) & last;
    if (table[slot] === -1) {
      table[slot] = left;
      kept[left++] = i;
    }
    index[i] = table[slot]!;
  }
  const out = new THREE.BufferGeometry();
  for (const [name, { array, itemSize }] of all) {
    const own = new Float32Array(left * itemSize);
    for (let i = 0; i < left; i++) for (let k = 0; k < itemSize; k++) own[i * itemSize + k] = array[kept[i]! * itemSize + k]!;
    out.setAttribute(name, new THREE.BufferAttribute(own, itemSize));
  }
  out.setIndex(new THREE.BufferAttribute(index, 1));
  welded.set(geometry, out);
  return out;
}
