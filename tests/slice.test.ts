import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { asOne } from '../src/render/patchwork';
import { slice } from '../src/render/yard/kit';
import { fakeCanvas } from './fakeCanvas';

/** Een grote lap van 40 bij 40 meter met 20.000 driehoeken. */
const sheet = () => new THREE.PlaneGeometry(40, 40, 100, 100).rotateX(-Math.PI / 2);
const triangles = (mesh: THREE.Mesh) => mesh.geometry.index!.count / 3;

function cut(whole: THREE.Mesh): THREE.Mesh[] {
  const root = new THREE.Group().add(whole);
  slice(root);
  return root.children as THREE.Mesh[];
}

describe('grote vormen in stukken', () => {
  beforeAll(fakeCanvas);

  it('knipt samengevoegd blad per hoek van de tuin, net als een gewone vorm', () => {
    const plain = cut(new THREE.Mesh(sheet(), new THREE.MeshBasicMaterial()));
    const leaves = cut(asOne(sheet(), new THREE.MeshBasicMaterial()));
    expect(plain.length).toBeGreaterThan(1);
    expect(leaves.map(triangles)).toEqual(plain.map(triangles));
    expect(leaves.reduce((sum, part) => sum + triangles(part), 0)).toBe(20_000);
    for (const part of leaves) expect(part.geometry.boundingSphere!.radius).toBeLessThan(28);
  });

  it('houdt daarbij dezelfde shader, plek en kleur', () => {
    const whole = asOne(sheet(), new THREE.MeshBasicMaterial());
    whole.setMatrixAt(0, new THREE.Matrix4().makeTranslation(3, 0, 0));
    whole.setColorAt(0, new THREE.Color(1, 0.5, 0));
    for (const part of cut(whole) as THREE.InstancedMesh[]) {
      expect(part).toBeInstanceOf(THREE.InstancedMesh);
      expect(part.count).toBe(1);
      expect(part.instanceMatrix.array[12]).toBe(3);
      expect([...part.instanceColor!.array]).toEqual([1, 0.5, 0]);
    }
  });
});
