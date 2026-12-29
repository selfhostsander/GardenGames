import * as THREE from 'three';
import { expect, it } from 'vitest';
import { bake } from '../src/render/bake';
import { weld } from '../src/render/weld';

/** Alles van elk hoekpunt, in de volgorde waarin het getekend wordt. */
function drawn({ attributes, index }: THREE.BufferGeometry): number[] {
  const count = index?.count ?? attributes.position!.count;
  return Array.from({ length: count }, (_, i) => Object.keys(attributes).sort().flatMap((name) => {
    const own = attributes[name]!;
    return Array.from({ length: own.itemSize }, (_, k) => own.getComponent(index?.getX(i) ?? i, k));
  })).flat();
}

it('houdt van dezelfde punten er één over en tekent precies hetzelfde', () => {
  const loose = new THREE.BoxGeometry(1, 2, 3, 4, 4, 4).toNonIndexed();
  const tight = weld(loose);
  expect(loose.attributes.position!.count).toBe(6 * 16 * 6);
  expect(tight.attributes.position!.count).toBe(6 * 25);
  expect(drawn(tight)).toEqual(drawn(loose));
});

it('laat punten los die alleen in richting of kleur verschillen', () => {
  // De hoeken van een doos horen bij drie kanten, die elk een andere kant op wijzen.
  expect(weld(new THREE.BoxGeometry().toNonIndexed()).attributes.position!.count).toBe(24);
});

it('voegt vormen met en zonder volgorde samen, en vult aan wat ontbreekt', () => {
  const material = new THREE.MeshBasicMaterial();
  const bare = new THREE.PlaneGeometry().toNonIndexed().deleteAttribute('uv');
  const root = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(), material), new THREE.Mesh(bare, material));
  const [whole] = bake(root).children as [THREE.Mesh];
  const { position, uv } = whole.geometry.attributes as Record<string, THREE.BufferAttribute>;
  expect(position!.count).toBe(24 + 4);
  expect(whole.geometry.index!.count).toBe(36 + 6);
  expect(Array.from(uv!.array.slice(24 * 2))).toEqual(Array(8).fill(0));
});
