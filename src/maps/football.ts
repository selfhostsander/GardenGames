import type { GardenLook } from './gardenThings';
import { layout } from './layout';
import { block, type Thing } from './thing';

/** Het voetbalveldje in de lobbytuin: twee omgevallen bloempotten als doel en een krijtbord met de stand. */

/**
 * Een bloempot op zijn kant. `mouth` en `foot` zijn de buitenste straal aan de open kant en bij de bodem. De
 * onderkant van de wand is een drempel: daar rolt de bal overheen, maar een dier moet erover springen. Achter `hollow` zit
 * de pot vol oude potgrond.
 */
export const pot = { mouth: 0.34, foot: 0.25, length: 0.6, wall: 0.04, hollow: 0.37 } as const;

export interface Goal {
  /** Het midden van de opening. */
  x: number;
  z: number;
  /** De open kant wijst naar `sin(turn)`, `cos(turn)`. */
  turn: number;
}

const { pitch } = layout;

/** Links en rechts, in die volgorde. Een omgevallen pot ligt nooit precies recht. */
export const goals: readonly [Goal, Goal] = [
  { x: pitch.x - pitch.length / 2, z: pitch.z, turn: Math.PI / 2 - 0.07 },
  { x: pitch.x + pitch.length / 2, z: pitch.z, turn: -Math.PI / 2 - 0.05 },
];

const { mouth, foot, length, wall, hollow } = pot;
const slant = Math.atan((mouth - foot) / length);
/** De pot rust op zijn hele zijkant. Zo hoog ligt de bovenkant dan, op zoveel meter achter de opening. */
const top = (deep: number) => 2 * (mouth - Math.tan(slant) * deep);

const potThings = goals.map((goal): Thing<GardenLook> => ({
  name: 'omgevallen bloempot',
  ...goal,
  shadow: [1, 1],
  // Een botsvorm staat rechtop, dus de ronding bestaat uit twee wanden, een dak en een volle achterkant.
  parts: [
    ...[-1, 1].map((side) => block('terracotta', [wall + 0.012, 0.5, length], [side * ((mouth + foot - wall) / 2), 0, -length / 2], { turn: side * slant, hidden: true })),
    // Onderin loopt de ronding naar binnen.
    ...[-1, 1].map((side) => block('terracotta', [0.08, 0.14, hollow], [side * 0.27, 0, -hollow / 2], { turn: side * slant, hidden: true })),
    block('terracotta', [0.52, 0.1, hollow], [0, top(hollow / 2) - 0.1, -hollow / 2], { hidden: true }),
    block('terracotta', [0.56, wall, hollow], [0, 0, -hollow / 2], { hidden: true }),
    block('terracotta', [0.48, top(hollow), length - hollow], [0, 0, -(length + hollow) / 2], { hidden: true }),
  ],
}));

/** Een stoepbord: twee lijsten tegen elkaar, met een leitje aan de voorkant. */
export const slate = { width: 0.52, height: 0.64, depth: 0.3 } as const;

const scoreboard: Thing<GardenLook> = {
  name: 'krijtbord',
  ...layout.scoreboard,
  shadow: [0.8, 0.6],
  parts: [block('wood', [slate.width, slate.height, slate.depth], [0, 0, 0], { hidden: true })],
};

export const footballThings: readonly Thing<GardenLook>[] = [...potThings, scoreboard];
