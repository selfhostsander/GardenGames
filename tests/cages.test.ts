import * as THREE from 'three';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { garden, layout } from '../src/maps/garden';
import { CAGE } from '../src/maps/layout';
import { BowlGlow } from '../src/render/bowlGlow';
import { Cage, DOOR, FREE, cageRow, type CageRow, type CageSound } from '../src/render/cages';
import { HENS } from '../src/render/hens/coop';
import { Lawn } from '../src/render/lawn';
import { CHOICES } from '../src/sim/modes';
import { fakeCanvas } from './fakeCanvas';
import { HenTest } from './henWorld';

beforeAll(() => void vi.stubGlobal('document', { createElement: fakeCanvas }));
beforeEach(() => void vi.stubGlobal('document', { createElement: fakeCanvas }));
afterAll(() => vi.unstubAllGlobals());

/** Een kooi zonder beeld, die onthoudt wat hij liet horen. */
class CageTest {
  readonly cage = new Cage();
  readonly sounds: { time: number; sound: CageSound }[] = [];
  time = 0;

  constructor(private readonly calm = false, private readonly dt = 1 / 60) {
    this.cage.update(0, calm, () => expect.fail('het eerste beeld is stil'));
  }

  run(seconds: number, each: (cage: Cage) => void = () => {}): this {
    for (let left = Math.round(seconds / this.dt); left > 0; left--) {
      this.time += this.dt;
      this.cage.update(this.dt, this.calm, (sound) => this.sounds.push({ time: this.time, sound }));
      each(this.cage);
    }
    return this;
  }

  get heard(): string {
    return this.sounds.map(({ sound }) => sound).join(' ');
  }
}

describe('het deurtje', () => {
  it.each([[false, 1 / 60], [false, 1 / 144], [false, 1 / 20], [true, 1 / 60], [true, 1 / 20]])('is op tijd open voor de kip (rustig: %s, stap %d)', (calm, dt) => {
    const test = new CageTest(calm, dt);
    test.cage.wants = true;
    let free = 0;
    test.run(3, ({ open }) => { if (!free && open > 0.7) free = test.time; });
    expect(free).toBeGreaterThanOrEqual(0.35);
    expect(free).toBeLessThanOrEqual(0.51);
    expect(test.cage.open).toBe(1);
  });

  it('laat eerst het slotje opspringen en komt dan pas in beweging', () => {
    const test = new CageTest();
    test.cage.wants = true;
    test.run(0.08);
    expect(test.cage.lock).toBeGreaterThan(0.8);
    expect(test.cage.open).toBe(0);
    test.run(2);
    test.cage.wants = false;
    test.run(0.5, ({ lock }) => expect(lock).toBe(1));
    test.run(5);
    expect(test.cage).toMatchObject({ open: 0, lock: 0, sway: 0 });
    expect(test.heard).toBe('slot deur-open deur-dicht slot');
  });

  it('slaat op een vast moment op het dak, want daar hoort een tik bij', () => {
    const test = new CageTest();
    test.cage.wants = true;
    let landed = 0;
    test.run(3, ({ open }) => { if (!landed && open > 0.995) landed = test.time; });
    const { time } = test.sounds.find(({ sound }) => sound === 'deur-open')!;
    expect(landed - time).toBeCloseTo(0.9, 1);
  });

  it('stuitert na als het dichtvalt, behalve voor wie rust wil', () => {
    const turns = (calm: boolean) => {
      const test = new CageTest(calm);
      test.cage.wants = true;
      test.run(3);
      test.cage.wants = false;
      let [last, back, highest] = [test.cage.open, 0, 0];
      test.run(3, ({ open }) => {
        if (open > last + 1e-9) {
          back++;
          highest = Math.max(highest, open);
        }
        last = open;
      });
      expect(test.cage.open).toBe(0);
      return { back, highest };
    };
    expect(turns(false).back).toBeGreaterThan(3);
    expect(turns(false).highest).toBeLessThan(0.15);
    expect(turns(true).back).toBe(0);
  });

  it('staat voor wie later binnenkomt meteen open, zonder geluid', () => {
    for (const first of [(cage: Cage) => cage.snap(), (cage: Cage) => cage.update(1 / 60, false, () => expect.fail('stil'))]) {
      const cage = new Cage();
      cage.wants = true;
      first(cage);
      expect(cage).toMatchObject({ open: 1, lock: 1 });
      for (let i = 0; i < 60; i++) cage.update(1 / 60, false, () => expect.fail('stil'));
      expect(cage.open).toBe(1);
    }
  });

  it('verspringt nooit bij snel wisselen, en eindigt altijd goed', () => {
    for (const calm of [false, true]) {
      const test = new CageTest(calm);
      let last = 0;
      const smooth = ({ angle }: Cage) => {
        expect(Math.abs(angle - last)).toBeLessThan(0.22);
        last = angle;
      };
      for (let i = 0; i < 120; i++) {
        test.cage.wants = !test.cage.wants;
        test.run(0.05 + ((i * 7) % 11) * 0.09, smooth);
      }
      test.cage.wants = true;
      test.run(3, smooth);
      expect(test.cage.open).toBe(1);
      test.cage.wants = false;
      test.run(3, smooth);
      expect(test.cage).toMatchObject({ open: 0, lock: 0 });
    }
  });

  it.each(CHOICES)('raakt de kip van %s nooit, ook niet bij snel wisselen', (id) => {
    const { world } = new HenTest(id);
    const cage = new Cage();
    const hen = new HENS[id](cage);
    hen.settle(world, false);
    const { x, z, turn } = layout.cages[id];
    let [chosen, time, passed] = [false, 0, 0];
    const run = (seconds: number) => {
      for (let left = Math.round(seconds * 60); left > 0; left--) {
        time += 1 / 60;
        cage.update(1 / 60, false, () => {});
        hen.update({ ...world, dt: 1 / 60, time }, chosen);
        const [dx, dz] = [hen.walker.x - x, hen.walker.z - z];
        const [right, front] = [dx * Math.cos(turn) - dz * Math.sin(turn), dx * Math.sin(turn) + dz * Math.cos(turn)];
        // Vanaf waar haar snavel door de opening steekt, tot waar het deurtje niet meer langs zwaait.
        if (Math.abs(right) > CAGE.width / 2 || front < CAGE.depth / 2 - 0.2 || front > CAGE.depth / 2 + 0.7) continue;
        passed++;
        expect(cage.angle, `${hen.where} op ${front.toFixed(2)} na ${time.toFixed(2)} s`).toBeGreaterThan(Math.PI / 2);
      }
    };
    run(2);
    for (const seconds of [6, 9, 0.5, 0.4, 0.9, 1.4, 0.7, 2.2, 0.3, 1.1, 1.7, 8]) {
      chosen = !chosen;
      run(seconds);
    }
    expect(passed).toBeGreaterThan(20);
  });
});

describe('de rij kooien', () => {
  let row: CageRow;
  let glow: BowlGlow;
  beforeAll(() => {
    glow = new BowlGlow();
    row = cageRow(glow);
    row.root.updateMatrixWorld(true);
  });
  const doors = () => row.moving.find(({ userData }) => userData.loose === 'hatch') as THREE.InstancedMesh;

  /** De hoekpunten van het deurtje van een kooi, in de maten van die kooi. */
  function doorOf(i: number): THREE.Vector3[] {
    const [mesh, place] = [doors(), new THREE.Matrix4()];
    mesh.getMatrixAt(i, place);
    const { x, z, turn } = layout.cages[CHOICES[i]!];
    const home = new THREE.Matrix4().makeRotationY(turn).setPosition(x, garden.terrain(x, z), z).invert();
    const { position } = mesh.geometry.attributes;
    return Array.from({ length: position!.count }, (_, n) => new THREE.Vector3().fromBufferAttribute(position as THREE.BufferAttribute, n).applyMatrix4(place).applyMatrix4(home));
  }

  it('heeft dichte deurtjes die de hele opening afsluiten', () => {
    const points = doorOf(4);
    expect(Math.min(...points.map(({ y }) => y))).toBeLessThan(CAGE.tray + 0.025);
    expect(Math.max(...points.map(({ x }) => x))).toBeGreaterThan(DOOR.width / 2);
    for (const { z } of points) expect(Math.abs(z - CAGE.depth / 2)).toBeLessThan(0.04);
  });

  it('legt een open deurtje op het dak: vrij van het bordje, de kip en de spelers', () => {
    CHOICES.forEach((id, i) => {
      row.cages[id].wants = true;
      row.cages[id].snap();
      for (const { x, y, z } of doorOf(i)) {
        expect(y).toBeGreaterThan(CAGE.height - 0.005);
        expect(y).toBeLessThan(CAGE.height + 0.13);
        expect(z).toBeLessThan(CAGE.depth / 2 + 0.03);
        expect(Math.abs(x)).toBeLessThan(CAGE.width / 2);
      }
      row.cages[id].wants = false;
      row.cages[id].snap();
    });
  });

  it('geeft de kip de ruimte zodra ze mag', () => {
    // De onderrand van het deurtje hangt dan hoger dan het scharnier, en dat zit boven haar kop.
    expect(FREE).toBeGreaterThan(Math.PI / 2);
    expect(DOOR.hinge).toBeGreaterThan(CAGE.tray + 0.6);
  });

  it('tekent alles wat beweegt in drie keer, en het geverfde hout in één keer', () => {
    expect(row.moving).toHaveLength(3);
    const materials = new Set<THREE.Material>();
    row.root.traverse((part) => { if (part instanceof THREE.Mesh && (part.material as THREE.Material).name === 'geverfdHout') materials.add(part.material as THREE.Material); });
    expect(materials.size).toBe(1);
  });

  it('laat alleen de kooi oplichten waar je bij staat', () => {
    const uniforms: Record<string, { value: Float32Array }> = {};
    row.root.traverse((part) => {
      if (uniforms.rowGlow || !(part instanceof THREE.Mesh) || (part.material as THREE.Material).name !== 'geverfdHout') return;
      const shader = { uniforms, vertexShader: 'void main() {', fragmentShader: 'void main() {' };
      (part.material as THREE.Material).onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
    });
    const { value } = uniforms.rowGlow!;
    for (let i = 0; i < 60; i++) glow.update('race', 1 / 60, false);
    expect([...value]).toEqual(CHOICES.map((id) => Number(id === 'race')));
    for (let i = 0; i < 60; i++) glow.update(null, 1 / 60, false);
    expect(Math.max(...value)).toBe(0);
  });

  it('staat op vlakke grond, zonder gras door de bodem', async () => {
    const { buildGardenParts } = await import('../src/render/garden');
    const lawns: Lawn[] = [];
    buildGardenParts().root.traverse((part) => { if (part instanceof Lawn) lawns.push(part); });
    for (const { x, z, turn } of Object.values(layout.cages)) {
      const ground = garden.terrain(x, z);
      // Tot aan de planken van de bak.
      for (let right = -0.31; right <= 0.32; right += 0.03) {
        for (let front = -0.37; front <= 0.38; front += 0.03) {
          const [px, pz] = [x + Math.cos(turn) * right + Math.sin(turn) * front, z - Math.sin(turn) * right + Math.cos(turn) * front];
          expect(Math.abs(garden.terrain(px, pz) - ground)).toBeLessThan(0.02);
          expect(lawns[0]!.map.densityAt(px, pz)).toBe(0);
        }
      }
    }
  }, 30000);
});
