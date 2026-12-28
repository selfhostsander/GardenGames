import { raceLayout } from './raceLayout';
import { raceTrack } from './raceTrack';
import { block, round, type Part, type Thing } from './thing';
import { placeOn, spotAt, type TrackSpot } from './track';

/** Namen van de materialen. In src/render/raceObjects.ts staat hoe ze eruitzien. */
export type RaceLook = 'rubber' | 'geel' | 'zwart' | 'paal' | 'plank' | 'verf' | 'staal' | 'klei' | 'zand' | 'kussen' | 'rood' | 'blauw' | 'steen';
export type RaceThing = Thing<RaceLook>;

const { pool, trampoline, sandbox, bridge, trees, saplings } = raceLayout;
const { line, length } = raceTrack;
const twice = [-1, 1] as const;

/** Links of rechts van de baan, gezien in de rijrichting. */
type Side = 1 | -1;

/** Een plek naast de baan: `out` meter buiten de rand. */
export function beside(at: number, side: Side, out: number): TrackSpot {
  const where = ((at % length) + length) % length;
  return spotAt(line, where, side * (spotAt(line, where).width / 2 + out));
}
/** Hoeveel meter na de finish deze plek ligt. */
const along = (x: number, z: number) => placeOn(raceTrack, x, z).at;
/** Of hier iets met straal `r` kan staan zonder in de weg te staan. */
const isClear = ({ x, z }: { x: number; z: number }, r: number) => placeOn(raceTrack, x, z).room < -r - 0.06;

/** Een rij langs de rand, `reach` meter voor en na een plek op de baan. Waar de baan te dichtbij komt, valt er een gat. */
function row(at: number, reach: number, side: Side, out: number, every: number, r: number): TrackSpot[] {
  const count = Math.round((2 * reach) / every);
  return Array.from({ length: count + 1 }, (_, i) => beside(at - reach + i * every, side, out)).filter((spot) => isClear(spot, r));
}

/** De twee haarspeldbochten, halverwege. */
const [north, south] = [along(-8.6, -15.9), along(-5.4, 6.4)];

export const tire = { r: 0.3, height: 0.19 } as const;
/** Oude autobanden langs de buitenbochten. Om en om liggen er twee op elkaar. */
export const tires = [
  ...row(along(-18, 13.6), 4.4, -1, 0.38, 0.72, tire.r), ...row(north, 5.6, -1, 0.38, 0.72, tire.r),
  ...row(south, 5.6, 1, 0.38, 0.72, tire.r), ...row(along(13.5, -8), 3.6, -1, 0.38, 0.72, tire.r),
].map((spot, i) => ({ ...spot, stack: i % 3 ? 1 : 2 }));

const POST = { r: 0.035, height: 0.55 };
/** Paaltjes met touw ertussen. */
export const ropes: readonly (readonly TrackSpot[])[] = [
  row(along(-15.8, 4.9), 5, -1, 0.3, 1.25, POST.r),
  row(along(13.4, -1), 4, -1, 0.3, 1.33, POST.r),
  row(along(10, 7.4), 2.6, -1, 0.3, 1.3, POST.r),
  row(along(-5, 14.4), 9, -1, 0.3, 2, POST.r),
  ...twice.map((side) => row(along((bridge.minX + bridge.maxX) / 2, bridge.z), 2.8, side, 0.2, 1.12, POST.r)),
];
export const ropeHeight = POST.height - 0.06;

/** Een tuinslang als rand. Hij ligt zo plat dat je er gewoon overheen rijdt. */
export const hoses: readonly { from: number; to: number; side: Side }[] = [
  { from: along(-18.8, 11), to: along(-13, 2), side: 1 },
  { from: along(-6.3, -10.4), to: along(-7.7, 1), side: -1 },
  { from: along(10, 5.2), to: along(10, 11), side: 1 },
];

/** Een geel bord met zwarte pijlen, recht voor je neus aan de buitenkant van een bocht. `to` is waar je heen moet. */
function arrow(x: number, z: number, to: Side): RaceThing {
  const at = along(x, z);
  // Kijkt naar wie eraan komt.
  const { yaw } = spotAt(line, Math.max(0.1, at - 3));
  const spot = [1.05, 1.25, 1.5].map((out) => beside(at, to === 1 ? -1 : 1, out)).find((one) => isClear(one, 0.55)) ?? beside(at, to === 1 ? -1 : 1, 1.05);
  return {
    name: 'pijlbord', x: spot.x, z: spot.z, turn: yaw, whole: true, shadow: [1.4, 0.5],
    parts: [
      ...twice.map((side) => block<RaceLook>('paal', [0.06, 0.78, 0.05], [side * 0.36, 0, -0.045])),
      block('geel', [1.1, 0.42, 0.03], [0, 0.4, 0]),
      ...[-0.32, 0, 0.32].flatMap((dx) => twice.map((up) => block<RaceLook>('zwart', [0.21, 0.07, 0.012], [dx, 0.575 + up * 0.066, 0.017], { tilt: [0, -up * to * 0.8] }))),
    ],
  };
}

const board = ({ x, z, yaw }: TrackSpot): RaceThing => ({
  name: 'boarding', x, z, turn: yaw + Math.PI / 2, whole: true, shadow: [1.4, 0.4],
  parts: [
    ...[0.02, 0.17].map((y) => block<RaceLook>('plank', [1.12, 0.14, 0.03], [0, y, 0])),
    ...twice.map((side) => block<RaceLook>('paal', [0.05, 0.36, 0.05], [side * 0.42, 0, 0])),
  ],
});

const pot = ({ x, z }: { x: number; z: number }, size = 1): RaceThing => ({
  name: 'bloempot', x, z, size, turn: x * 3, shadow: [1, 1],
  parts: [round('klei', [0.26, 0.19, 0.36], [0, 0, 0]), round('klei', [0.29, 0.29, 0.07], [0, 0.31, 0])],
});
/** Bloempotten in de binnenbochten van de chicane. */
const pots = ([[-6.9, -8.6, 1], [-9, -5.4, -1], [-8, -1.4, 1]] as const).flatMap(([x, z, side]) =>
  [-0.75, 0, 0.75].map((off, i) => pot(beside(along(x, z) + off, side, 0.4), i === 1 ? 1 : 0.8)));

const finish = spotAt(line, 0);
const ARCH = { half: 2.05, low: 1.75, tall: 0.46 };
export const archBanner = { ...finish, wide: ARCH.half * 2 - 0.12, y: ARCH.low + ARCH.tall / 2, tall: ARCH.tall };
const arch: RaceThing = {
  name: 'finishboog', x: finish.x, z: finish.z, turn: finish.yaw,
  parts: [
    ...twice.flatMap((side) => [
      block<RaceLook>('paal', [0.11, 2.3, 0.11], [side * ARCH.half, 0, 0]),
      // In een oude band, zodat hij niet omwaait.
      round<RaceLook>('rubber', [0.3, 0.3, 0.19], [side * (ARCH.half + 0.05), 0, 0], { hidden: true }),
    ]),
    block('verf', [ARCH.half * 2 - 0.1, ARCH.tall, 0.04], [0, ARCH.low, 0]),
  ],
};
export const archTires = twice.map((side) => beside(0.0001, side, ARCH.half + 0.05 - finish.width / 2));

/** De planken om de zandbak, met een grote opening waar de baan erdoorheen gaat. */
function sandboxPlanks(): RaceThing[] {
  const { minX, maxX, minZ, maxZ, plank, height } = sandbox;
  const planks: RaceThing[] = [{
    name: 'zandbakrand', x: minX, z: (minZ + maxZ) / 2, turn: Math.PI / 2,
    parts: [block('plank', [maxZ - minZ + plank, height, plank], [0, 0, 0])],
  }];
  for (const z of [minZ, maxZ]) {
    let end = minX;
    while (end < maxX && isClear({ x: end + 0.1, z }, 0.1)) end += 0.1;
    planks.push({ name: 'zandbakrand', x: (minX + end) / 2, z, parts: [block('plank', [end - minX, height, plank], [0, 0, 0])] });
  }
  return planks;
}

const toys: readonly RaceThing[] = [
  {
    name: 'zandkasteel', x: -18.9, z: -7.7, turn: 0.3,
    parts: [
      round('zand', [0.34, 0.5, 0.16], [0, 0, 0], { sides: 14 }),
      ...[[-0.2, -0.16], [0.21, -0.12], [0.02, 0.2]].map(([x, z]) => round<RaceLook>('zand', [0.09, 0.12, 0.2], [x!, 0.16, z!])),
      round('zand', [0.11, 0.14, 0.32], [0, 0.16, 0]),
    ],
  },
  { name: 'emmertje', x: -18.2, z: -6.6, parts: [round('rood', [0.12, 0.09, 0.19], [0, 0, 0]), round('rood', [0.13, 0.13, 0.02], [0, 0.18, 0])] },
  { name: 'emmertje', x: -19.3, z: -5.1, parts: [round('blauw', [0.09, 0.12, 0.19], [0, 0, 0])] },
  {
    name: 'speelgoedkiepwagen', x: -18.4, z: -4.9, turn: 0.8,
    parts: [
      block('geel', [0.5, 0.05, 0.22], [0, 0.07, 0]), block('rood', [0.15, 0.16, 0.21], [0.17, 0.12, 0]), block('geel', [0.3, 0.12, 0.23], [-0.09, 0.13, 0]),
      ...[-0.16, 0.16].flatMap((x) => twice.map((side) => block<RaceLook>('zwart', [0.12, 0.12, 0.05], [x, 0.005, side * 0.12]))),
    ],
  },
];

const lounger = (x: number): RaceThing => ({
  name: 'ligbed', x, z: -10.2, turn: Math.PI / 2, whole: true, shadow: [0.9, 2.1],
  parts: [
    // Tot en met de schuine rug.
    block('kussen', [0.6, 0.64, 1.86], [0, 0, 0], { hidden: true }),
    ...Array.from({ length: 9 }, (_, i) => block<RaceLook>('plank', [0.6, 0.025, 0.11], [0, 0.22, -0.8 + i * 0.125])),
    ...twice.map((side) => block<RaceLook>('plank', [0.04, 0.07, 1.75], [side * 0.29, 0.17, 0])),
    ...twice.flatMap((a) => twice.map((b) => block<RaceLook>('plank', [0.05, 0.19, 0.05], [a * 0.27, 0, b * 0.75]))),
    block('kussen', [0.54, 0.07, 1.15], [0, 0.245, -0.24]),
    block('kussen', [0.54, 0.06, 0.6], [0, 0.36, 0.55], { tilt: [-0.55, 0] }),
  ],
});

/** De trap van het zwembad: twee stangen over de rand heen. */
export const ladder = { x: -19.2, z: pool.maxZ, wide: 0.5, height: 0.62 } as const;

/** Alles wat los in de tuin staat. Zet er iets bij en het is meteen te zien én solide. */
export const raceThings: readonly RaceThing[] = [
  ...[...trees, ...saplings].map(({ x, z, size }): RaceThing => ({ name: 'boom', x, z, size, shadow: [1.3, 1.3], parts: [
    // Een boompje begint laag met zijn takken.
    ...(size < 1 ? [round<RaceLook>('paal', [0.62, 0.3, 2.3], [0, 1.9, 0], { hidden: true })] : []),
    round('paal', [0.2, 0.24, 2.6 / size], [0, 0, 0], { hidden: true }),
  ] })),
  ...tires.map(({ x, z, stack }): RaceThing => ({ name: 'autoband', x, z, shadow: [0.85, 0.85], parts: [round('rubber', [tire.r, tire.r, tire.height * stack], [0, 0, 0], { hidden: true })] })),
  ...ropes.flat().map(({ x, z }): RaceThing => ({ name: 'paaltje', x, z, parts: [round('paal', [POST.r * 0.9, POST.r, POST.height], [0, 0, 0], { sides: 8 })] })),
  // Eén per bocht. De richting staat erbij, dus -1 is links en 1 is rechts.
  arrow(-18, 13.6, 1), arrow(-18.2, 6.6, 1), arrow(-13.4, 3.4, -1), arrow(-15.4, -6.4, 1), arrow(-10.2, -15.2, 1),
  arrow(-7, 5.7, -1), arrow(-2.2, -8, 1), arrow(13.4, -8, 1), arrow(13.6, -1.2, 1), arrow(10.4, 3, -1), arrow(9.2, 13.6, 1),
  ...row(along(9.2, 13.6), 2.9, -1, 0.25, 1.24, 0.1).map(board), ...row(along(-2.2, -8), 2.9, -1, 0.25, 1.24, 0.1).map(board),
  ...pots,
  arch,
  ...sandboxPlanks(),
  ...toys,
  lounger(-19.4), lounger(-16.9),
  { name: 'bal', x: -20.9, z: 3.4, parts: [round('rood', [0.17, 0.17, 0.34], [0, 0, 0], { hidden: true })] },
  {
    name: 'zwembadtrap', x: ladder.x, z: ladder.z + 0.05,
    parts: [block('staal', [ladder.wide + 0.05, ladder.height, 0.62], [0, 0, 0], { hidden: true })],
  },
  {
    name: 'trampoline', x: trampoline.x, z: trampoline.z, shadow: [4.6, 4.6],
    parts: [
      round('staal', [trampoline.r + 0.07, trampoline.r + 0.07, trampoline.net - trampoline.low], [0, trampoline.low, 0], { hidden: true, sides: 32 }),
      ...Array.from({ length: 8 }, (_, i): Part<RaceLook> => {
        const angle = ((i + 0.5) * Math.PI) / 4;
        return round('staal', [0.03, 0.03, trampoline.low], [Math.sin(angle) * trampoline.r, 0, Math.cos(angle) * trampoline.r], { hidden: true });
      }),
    ],
  },
];
