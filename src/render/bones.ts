import * as THREE from 'three';

/** De skeletten die voor dit beeld al op de videokaart staan. Wat hier niet bij zit, rekent Three.js gewoon zelf uit. */
const ready = new Set<THREE.Skeleton>();

/**
 * Het skelet van een dier. Three.js rekent het uit zodra het dier getekend wordt, en stuurt het dan pas naar de
 * videokaart: midden in het tekenen van de schaduw, en nog een keer voor het spiegelbeeld in de vijver. Zo'n kaart tekent
 * in stukjes en moet dan alles wegschrijven en weer ophalen, voor elk dier opnieuw. `readyBones` doet het vooraf.
 */
export class Bones extends THREE.Skeleton {
  /** Waar elk bot was toen het skelet voor het laatst is uitgerekend. */
  private readonly before = new Float64Array(this.bones.length * 16).fill(NaN);

  override update(): void {
    if (!ready.has(this) && this.hasMoved()) super.update();
  }

  /** Een kip die stilzit in haar kooi hoeft niet elk beeld opnieuw naar de videokaart. */
  private hasMoved(): boolean {
    const { bones, before } = this;
    let moved = false;
    for (let i = 0, at = 0; i < bones.length; i++) {
      const { elements } = bones[i]!.matrixWorld;
      for (let k = 0; k < 16; k++, at++) {
        if (before[at] === elements[k]) continue;
        before[at] = elements[k]!;
        moved = true;
      }
    }
    return moved;
  }
}

const known = new WeakMap<THREE.Object3D, readonly THREE.Skeleton[]>();

function bonesOf(root: THREE.Object3D): readonly THREE.Skeleton[] {
  const before = known.get(root);
  if (before) return before;
  const found = new Set<THREE.Skeleton>();
  root.traverse((part) => { if (part instanceof THREE.SkinnedMesh) found.add(part.skeleton); });
  const bones = [...found];
  known.set(root, bones);
  return bones;
}

/** Een dier dat niet meer terugkomt. De rest van een dier wordt gedeeld, maar zijn skelet is van hem alleen. */
export function forgetBones(root: THREE.Object3D): void {
  for (const bones of bonesOf(root)) bones.dispose();
}

/** Tekent een beeld terwijl alle botten van `roots` al op de videokaart staan. Hun plek in de wereld moet al kloppen. */
export function withBones(renderer: THREE.WebGLRenderer, roots: Iterable<THREE.Object3D>, draw: () => void): void {
  for (const root of roots) for (const bones of bonesOf(root)) {
    bones.update();
    if (!bones.boneTexture) bones.computeBoneTexture();
    renderer.initTexture(bones.boneTexture!);
    ready.add(bones);
  }
  try {
    draw();
  } finally {
    ready.clear();
  }
}
