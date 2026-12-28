import { block, collidersOf, type Part, type Thing } from './thing';
import type { Collider } from './types';

/** De tuinset onder het schaduwdoek in de Zeiltuin: een tafel met zes stoelen. Het beeld staat in src/render/sailSeating.ts. */
export const seating = {
  x: 3.7, z: 8.15,
  table: { width: 2.1, depth: 0.95, top: 0.74, thick: 0.035, leg: 0.075, inset: 0.09 },
  /** `lean` is hoe ver de rugleuning naar achteren helt, in radialen. */
  chair: { width: 0.54, depth: 0.52, seat: 0.42, back: 0.92, arm: 0.63, leg: 0.045, lean: 0.14 },
  /** Vanaf het midden van de tafel. Ze zijn net niet recht aangeschoven. */
  chairs: [
    { x: -0.67, z: -0.7, turn: 0.05 }, { x: 0.01, z: -0.69, turn: -0.03 }, { x: 0.68, z: -0.78, turn: -0.16 },
    { x: -0.68, z: 0.71, turn: Math.PI + 0.04 }, { x: 0, z: 0.8, turn: Math.PI - 0.12 }, { x: 0.68, z: 0.7, turn: Math.PI + 0.02 },
  ],
} as const;

const twice = [-1, 1] as const;
const { table, chair } = seating;

function tableParts(): Part[] {
  const { width, depth, top, thick, leg, inset } = table;
  return [
    block('blad', [width, thick + 0.07, depth], [0, top - thick - 0.07, 0]),
    ...twice.flatMap((a) => twice.map((b) => block('poot', [leg, top - 0.1, leg], [a * (width / 2 - inset), 0, b * (depth / 2 - inset)]))),
  ];
}

/** Een stoel kijkt naar +z. */
function chairParts(): Part[] {
  const { width, depth, seat, back, arm, leg, lean } = chair;
  const [x, z] = [width / 2 - leg / 2, depth / 2 - leg / 2];
  return [
    block('zitting', [width, 0.11, depth], [0, seat - 0.06, 0]),
    block('rug', [width, back - seat, 0.05], [0, seat, -z - (Math.sin(lean) * (back - seat)) / 2]),
    ...twice.flatMap((a) => [
      block('leuning', [0.055, 0.03, depth], [a * x, arm - 0.03, 0]),
      block('voorpoot', [leg, arm - 0.03, leg], [a * x, 0, z]),
      block('achterpoot', [leg, seat, leg], [a * x, 0, -z]),
    ]),
  ];
}

const things: Thing[] = [
  { name: 'tuintafel', x: seating.x, z: seating.z, parts: tableParts() },
  ...seating.chairs.map(({ x, z, turn }): Thing => ({ name: 'tuinstoel', x: seating.x + x, z: seating.z + z, turn, parts: chairParts() })),
];

export const seatingColliders: Collider[] = things.flatMap((thing) => collidersOf(thing));
