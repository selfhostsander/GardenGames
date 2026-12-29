import * as THREE from 'three';
import { expect, it } from 'vitest';
import { Bones, forgetBones, withBones } from '../src/render/bones';

const joint = () => new THREE.Object3D() as THREE.Bone;
const wearer = (bones: Bones) => {
  const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  mesh.bind(bones, new THREE.Matrix4());
  return new THREE.Group().add(mesh);
};
const renderer = { initTexture: () => {} } as unknown as THREE.WebGLRenderer;
const at = (bones: Bones) => bones.boneMatrices![12];

it('rekent een skelet één keer per beeld uit, en elk beeld opnieuw', () => {
  const bone = joint();
  const bones = new Bones([bone]);
  const root = wearer(bones);
  for (const x of [1, 2]) {
    bone.matrixWorld.makeTranslation(x, 0, 0);
    withBones(renderer, [root], () => {
      expect(at(bones)).toBe(x);
      // Three.js vraagt hier nog een keer om, voor de schaduw en voor het spiegelbeeld.
      bone.matrixWorld.makeTranslation(9, 0, 0);
      bones.update();
      expect(at(bones)).toBe(x);
    });
  }
});

it('laat een skelet dat niet meegegeven is gewoon bewegen', () => {
  const bone = joint();
  const stranger = new Bones([bone]);
  bone.matrixWorld.makeTranslation(3, 0, 0);
  withBones(renderer, [], () => stranger.update());
  expect(at(stranger)).toBe(3);
});

it('laat na een fout in het tekenen niets vaststaan', () => {
  const bone = joint();
  const bones = new Bones([bone]);
  expect(() => withBones(renderer, [wearer(bones)], () => { throw new Error('kapot'); })).toThrow('kapot');
  bone.matrixWorld.makeTranslation(4, 0, 0);
  bones.update();
  expect(at(bones)).toBe(4);
});

it('stuurt een skelet dat stilstaat niet opnieuw naar de videokaart', () => {
  const bone = joint();
  const bones = new Bones([bone]);
  const root = wearer(bones);
  const draw = () => withBones(renderer, [root], () => {});
  draw();
  const { version } = bones.boneTexture!;
  draw();
  expect(bones.boneTexture!.version).toBe(version);
  bone.matrixWorld.makeTranslation(0.001, 0, 0);
  draw();
  expect(bones.boneTexture!.version).toBeGreaterThan(version);
  expect(at(bones)).toBeCloseTo(0.001);
});

it('ruimt het plaatje op van een dier dat weg is', () => {
  const bones = new Bones([joint()]);
  const root = wearer(bones);
  withBones(renderer, [root], () => {});
  let gone = 0;
  bones.boneTexture!.addEventListener('dispose', () => gone++);
  forgetBones(root);
  expect(gone).toBe(1);
});
