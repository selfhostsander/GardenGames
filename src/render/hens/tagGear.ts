import * as THREE from 'three';
import { lerp } from '../animals/flesh';
import { merge } from '../shapes';
import { finish, plain } from '../surface';
import { TextBoard } from '../textures';
import { bundle, merged, wrap } from './ffaGear';

/** Een puntje op de omtrek: opzij (naar haar pink) en langs de hand, van de pols naar de vingertop. */
type Dot = readonly [number, number];

/** Een plat stuk schuimrubber met ronde randen, met de vingers langs min z. Vloeiend langs deze punten. */
function foam(outline: readonly Dot[], thick: number, round: number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(outline.map(([x, along]) => new THREE.Vector3(x, along, 0)), true, 'centripetal');
  const shape = new THREE.Shape(curve.getPoints(outline.length * 5).slice(0, -1).map(({ x, y }) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(shape, { depth: thick - round * 2, bevelEnabled: true, bevelSize: round, bevelOffset: -round, bevelThickness: round, bevelSegments: 4, curveSegments: 1 })
    .translate(0, 0, round - thick / 2).rotateX(-Math.PI / 2);
}

/** Zover zit de knokkel van de wijsvinger van de pols, en zo lang is de hele hand. */
export const HAND = { knuckle: 0.135, length: 0.315, side: -0.032 } as const;

export interface FoamHand {
  root: THREE.Group;
  /** Buigt los van de rest na. */
  finger: THREE.Group;
}

/** De reusachtige wijshand van schuimrubber. De pols zit in de oorsprong, de vinger wijst naar min z en de duim zit aan de kant van haar kop. */
export function foamHand(): FoamHand {
  const yellow = plain('#e9b82c', 0.96, 0, { patches: 0.08 });
  const fold = plain('#8f6410', 0.95);
  const thick = 0.052;
  const fist = foam([
    [-0.038, -0.012], [0.038, -0.012], [0.05, 0.02], [0.074, 0.055], [0.081, 0.1], [0.074, 0.14], [0.05, 0.156], [0.026, 0.152], [0.002, 0.158], [-0.03, 0.156], [-0.062, 0.15],
    [-0.07, 0.13], [-0.088, 0.122], [-0.104, 0.1], [-0.098, 0.076], [-0.078, 0.06], [-0.054, 0.024],
  ], thick, 0.016);
  // De duim ligt over de gebogen vingers heen, en die hebben elk een kootje dat iets uitsteekt.
  const curled = [0.011, 0.037, 0.061].map((x, i) => new THREE.SphereGeometry(1, 12, 8).scale(0.0145, thick / 2 + 0.004, 0.03 - i * 0.002).translate(x, 0, -0.115));
  const point = foam([[-0.026, -0.03], [0.024, -0.03], [0.025, 0.03], [0.0245, 0.1], [0.022, 0.152], [0.011, 0.174], [-0.003, 0.178], [-0.017, 0.171], [-0.0265, 0.148], [-0.0275, 0.09], [-0.027, 0.03]], thick * 0.94, 0.0165);
  // Naden: donkere groeven, aan beide kanten hetzelfde.
  const groove = (from: Dot, to: Dot, up: number) => {
    const [dx, dz] = [to[0] - from[0], to[1] - from[1]];
    const length = Math.hypot(dx, dz);
    return new THREE.CapsuleGeometry(0.0016, length, 2, 5).rotateX(Math.PI / 2).rotateY(Math.atan2(-dx, dz)).translate((from[0] + to[0]) / 2, up * (thick / 2 - 0.0002), -(from[1] + to[1]) / 2);
  };
  const lines = [-1, 1].flatMap((up) => [
    groove([-0.006, 0.09], [-0.006, 0.148], up), groove([0.024, 0.092], [0.024, 0.146], up), groove([0.049, 0.094], [0.049, 0.142], up),
    groove([-0.006, 0.09], [0.07, 0.092], up), groove([-0.07, 0.118], [-0.05, 0.092], up), groove([-0.05, 0.092], [-0.05, 0.07], up),
  ]);
  const root = bundle([merged([fist, ...curled]), yellow], [merged(lines), fold]);
  const finger = bundle([point, yellow]);
  finger.position.set(HAND.side, 0, -HAND.knuckle);
  // De print, zodat je hem van voren en van achteren leest als de vinger omhoog wijst.
  const text = new TextBoard(256, 128, '#e9b82c', '#b23a2c');
  text.write([{ text: 'TIK!', size: 0.86 }]);
  const print = finish(new THREE.MeshStandardMaterial({ map: text.texture, roughness: 0.96 }), { patches: 0.08 });
  const plate = () => new THREE.PlaneGeometry(0.084, 0.042);
  const front = plate().rotateX(Math.PI / 2).rotateY(Math.PI).translate(-0.002, -thick / 2 - 0.0007, -0.052);
  const back = plate().rotateX(-Math.PI / 2).translate(-0.002, thick / 2 + 0.0007, -0.052);
  root.add(new THREE.Mesh(merge(front, back), print), finger);
  return { root, finger };
}

/** Haar tong, die onder haar snavel uit hangt als ze buiten adem is. Hangt aan zijn oorsprong en is op maat te schalen. */
export function tongue(): THREE.Group {
  const tip = wrap(12, 9, (u, v) => {
    const a = u * Math.PI * 2;
    const wide = 0.0082 * Math.sin(Math.min(1, 0.32 + v * 0.68) * Math.PI) ** 0.5 + (v === 1 ? 0 : 0.0004);
    const bend = Math.sin(v * 1.5);
    return [Math.sin(a) * wide, lerp(0, -0.046, v) * (0.35 + 0.65 * v) + Math.cos(a) * 0.0006, -bend * 0.017 + Math.cos(a) * 0.0022];
  });
  const group = bundle([tip, plain('#d8687c', 0.4, 0, { side: THREE.DoubleSide })]);
  group.position.set(0.0015, 0.4105, -0.2);
  return group;
}
