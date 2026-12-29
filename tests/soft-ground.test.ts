import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { closeMiddles, ORDER, softGround } from '../src/render/softGround';
import { fakeCanvas } from './fakeCanvas';

const SIZE = 4;
/** Een vierkant stuk grond. `x` is waar het begint, `lift` hoe hoog het ligt. */
function piece(x: number, lift: number, order = ORDER): THREE.Mesh {
  const area = { minX: x, maxX: x + SIZE, minZ: 0, maxZ: SIZE };
  const inward = (px: number, pz: number) => Math.min(px - area.minX, area.maxX - px, pz - area.minZ, area.maxZ - pz);
  const mesh = softGround('aarde', { ...area, step: 0.2, terrain: () => 0, inward, lift: () => lift }, { soft: 0.1, wild: 0.2 });
  mesh.renderOrder = order;
  return mesh;
}
const close = (...pieces: THREE.Mesh[]) => {
  const before = pieces.map(({ geometry }) => geometry.index!.count);
  const soil = new THREE.Group().add(...pieces);
  closeMiddles(soil);
  const middles = pieces.map((mesh) => mesh.children[0] as THREE.Mesh | undefined);
  return { before, middles };
};
const corners = ({ geometry: { index, attributes } }: THREE.Mesh) => Array.from({ length: index!.count }, (_, i) => {
  const at = index!.getX(i);
  return { x: attributes.position!.getX(at), inward: attributes.inward!.getX(at) };
});

describe('zachte grond', () => {
  beforeAll(fakeCanvas);

  it('krijgt een dicht midden, en raakt geen driehoek kwijt', () => {
    const mesh = piece(0, 0.01);
    const { before, middles: [middle] } = close(mesh);
    expect(mesh.geometry.index!.count + middle!.geometry.index!.count).toBe(before[0]);
    // Voorbij 2,5 keer `soft` en de helft van `wild` is het overal dicht.
    expect(Math.min(...corners(middle!).map(({ inward }) => inward))).toBeGreaterThan(0.35);
    expect(Math.max(...corners(mesh).map(({ inward }) => inward))).toBeLessThan(0.65);
  });

  it('houdt voor het midden dezelfde shader', () => {
    const mesh = piece(0, 0.01);
    const { middles: [middle] } = close(mesh);
    const [edge, inner] = [mesh.material, middle!.material] as THREE.Material[];
    expect(inner!.customProgramCacheKey()).toBe(edge!.customProgramCacheKey());
    expect([edge!.depthWrite, inner!.depthWrite]).toEqual([false, true]);
  });

  it('laat grond die op andere grond ligt zoals hij was', () => {
    const { middles: [low, high] } = close(piece(0, 0.01), piece(2, 0.02, ORDER + 0.1));
    expect(Math.min(...corners(high!).map(({ x }) => x))).toBeGreaterThanOrEqual(SIZE);
    expect(Math.max(...corners(low!).map(({ x }) => x))).toBeGreaterThan(SIZE - 0.7);
  });

  it('laat grond open waar iets overheen komt dat lager ligt', () => {
    const { middles: [high] } = close(piece(0, 0.02), piece(2, 0.01, ORDER + 0.1));
    expect(Math.max(...corners(high!).map(({ x }) => x))).toBeLessThanOrEqual(2);
  });
});
