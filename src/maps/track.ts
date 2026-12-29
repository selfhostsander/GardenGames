/**
 * Een racebaan door een tuin. Elke tuin geeft een lijstje bochten op (`TrackPlan`); `buildTrack` maakt daar een gesloten
 * baan van en `placeOn` zegt van elke plek hoever je in de ronde bent. Alleen gegevens en rekenwerk, zonder beeld.
 *
 * Alles langs de baan wordt gemeten in meters vanaf de finish, in de rijrichting.
 */

/** `zand` remt een auto af, `hout` zijn planken. */
export type Ground = 'gewoon' | 'zand' | 'hout';

/** Een punt waar de baan een andere kant op gaat. */
export interface Corner {
  x: number;
  z: number;
  /** Straal van de bocht, gemeten over het midden van de baan. 0 is alleen goed als de baan hier rechtdoor gaat. */
  r: number;
  /** Hoe breed de baan hier is. Tot het volgende punt verloopt dat vloeiend. */
  width?: number;
}

export interface TrackPlan {
  width: number;
  /** In de rijrichting. Het eerste punt is de finish, midden op een recht stuk. */
  corners: readonly Corner[];
  /** Stukken met een andere ondergrond. */
  grounds: readonly { ground: Ground; minX: number; maxX: number; minZ: number; maxZ: number }[];
  /** Een kortere, smallere weg. Begint en eindigt op het midden van de baan. */
  shortcut?: { width: number; corners: readonly Corner[] };
  /** In zoveel stukken verdelen de controlepunten de ronde. Waar de korte weg langs gaat, vervalt een punt. */
  checkpoints: number;
  /** Zoveel meter na de finish staat een rij van drie itemdozen. */
  items: readonly number[];
}

export interface TrackPoint {
  x: number;
  z: number;
  /** Meters vanaf het begin van deze lijn. */
  at: number;
  width: number;
}

/** Een plek met een richting. `yaw` werkt zoals bij een dier: 0 kijkt naar -z. */
export interface TrackSpot { x: number; z: number; yaw: number }

export interface Checkpoint extends TrackSpot {
  at: number;
  width: number;
}

export interface RaceTrack {
  /** Eén ronde in meters. */
  length: number;
  /** Het midden van de baan. Het laatste punt is weer de finish. */
  line: readonly TrackPoint[];
  /** `from` en `to`: waar de korte weg de baan verlaat en er weer op komt, in meters langs de baan. */
  shortcut?: { line: readonly TrackPoint[]; from: number; to: number };
  grounds: TrackPlan['grounds'];
  /** Op volgorde; de eerste is de finish. Wie van de baan raakt, komt hier terug, met de neus in de rijrichting. */
  checkpoints: readonly Checkpoint[];
  /** Startvak voor 8 auto's, achter de finish. De eerste staat vooraan. */
  slots: readonly TrackSpot[];
  /** Rijen van drie itemdozen. */
  items: readonly (readonly { x: number; z: number }[])[];
}

export interface TrackPlace {
  /** Hoever in de ronde, in meters. Op de korte weg loopt dit sneller op. */
  at: number;
  /** Hetzelfde als deel van een ronde, van 0 tot 1. */
  share: number;
  /** Meters rechts van het midden; links is negatief. */
  aside: number;
  /** Meters tot de rand. Naast de baan is dat negatief. */
  room: number;
  isOn: boolean;
  isShortcut: boolean;
  /** Welke kant je hier op moet. */
  yaw: number;
  ground: Ground;
}

/** Afstand tussen twee punten van de lijn. */
const STEP = 0.25;
/** Het startvak: rijen van twee. */
const GRID = { cars: 8, first: 1.1, row: 1.45, aside: 0.72 };

const headingOf = (dx: number, dz: number) => Math.atan2(-dx, -dz);

/** Rijgt rechte stukken en bochten aan elkaar. Bij een gesloten lijn is het laatste punt weer het eerste. */
function lineThrough(corners: readonly Corner[], plain: number, closed: boolean): TrackPoint[] {
  const line: TrackPoint[] = [];
  const add = (x: number, z: number, width: number) => {
    const last = line.at(-1);
    const step = last ? Math.hypot(x - last.x, z - last.z) : 0;
    if (!last || step > 1e-6) line.push({ x, z, at: last ? last.at + step : 0, width });
  };
  const straight = (x: number, z: number, width: number) => {
    const from = line.at(-1)!;
    const count = Math.max(1, Math.ceil(Math.hypot(x - from.x, z - from.z) / STEP));
    for (let i = 1; i <= count; i++) add(from.x + ((x - from.x) * i) / count, from.z + ((z - from.z) * i) / count, from.width + ((width - from.width) * i) / count);
  };
  const [first] = corners as [Corner];
  add(first.x, first.z, first.width ?? plain);
  corners.forEach((corner, i) => {
    if (i === 0) return;
    const { x, z, r, width = plain } = corner;
    const before = corners[i - 1]!;
    const after = corners[i + 1] ?? (closed ? first : undefined);
    if (!after || r === 0) return straight(x, z, width);
    const [inX, inZ] = unit(x - before.x, z - before.z);
    const [outX, outZ] = unit(after.x - x, after.z - z);
    const turn = Math.atan2(inX * outZ - inZ * outX, inX * outX + inZ * outZ);
    const reach = r * Math.tan(Math.abs(turn) / 2);
    straight(x - inX * reach, z - inZ * reach, width);
    // Het midden van de bocht ligt haaks op de rijrichting.
    const side = Math.sign(turn);
    const [middleX, middleZ] = [x - inX * reach - inZ * r * side, z - inZ * reach + inX * r * side];
    const start = Math.atan2(z - inZ * reach - middleZ, x - inX * reach - middleX);
    const count = Math.max(1, Math.ceil((Math.abs(turn) * r) / STEP));
    for (let k = 1; k <= count; k++) {
      const angle = start + (turn * k) / count;
      add(middleX + Math.cos(angle) * r, middleZ + Math.sin(angle) * r, width);
    }
  });
  if (closed) straight(first.x, first.z, first.width ?? plain);
  return line;
}

function unit(x: number, z: number): [number, number] {
  const size = Math.hypot(x, z);
  return [x / size, z / size];
}

/** De plek op zoveel meter langs de lijn, `aside` meter naar rechts. */
export function spotAt(line: readonly TrackPoint[], at: number, aside = 0): Checkpoint {
  const i = Math.min(line.length - 1, Math.max(1, line.findIndex((point) => point.at >= at)));
  const [a, b] = [line[i - 1]!, line[i]!];
  const share = (at - a.at) / (b.at - a.at);
  const [dx, dz] = unit(b.x - a.x, b.z - a.z);
  return { x: a.x + (b.x - a.x) * share - dz * aside, z: a.z + (b.z - a.z) * share + dx * aside, yaw: headingOf(dx, dz), at, width: a.width + (b.width - a.width) * share };
}

/** Een lijn in groepjes van zoveel stukjes. */
const GROUP = 8;
interface Group { /** Het eerste stukje, en het eerste van het volgende groepje. */ from: number; to: number; x: number; z: number; /** Zo ver van dat midden komt het groepje hooguit. */ size: number }
const groups = new WeakMap<readonly TrackPoint[], Group[]>();

function groupsOf(line: readonly TrackPoint[]): Group[] {
  let known = groups.get(line);
  if (!known) {
    known = [];
    for (let from = 1; from < line.length; from += GROUP) {
      const to = Math.min(line.length, from + GROUP);
      const { x, z } = line[(from + to - 1) >> 1]!;
      known.push({ from, to, x, z, size: Math.max(...line.slice(from - 1, to).map((point) => Math.hypot(point.x - x, point.z - z))) });
    }
    groups.set(line, known);
  }
  return known;
}

/** Het dichtstbijzijnde punt op een lijn. */
export function nearestOn(line: readonly TrackPoint[], x: number, z: number) {
  const parts = groupsOf(line);
  // Het midden van een groepje ligt op de lijn, dus verder weg dan het dichtste midden is het nooit. Wat verder ligt, slaan we over.
  let most = Infinity;
  for (const part of parts) most = Math.min(most, (part.x - x) ** 2 + (part.z - z) ** 2);
  most = Math.sqrt(most) + 1e-6;
  let best = { at: 0, away: Infinity, aside: 0, width: 0, yaw: 0 };
  for (const part of parts) {
    const reach = most + part.size;
    if ((part.x - x) ** 2 + (part.z - z) ** 2 > reach * reach) continue;
    for (let i = part.from; i < part.to; i++) {
      const a = line[i - 1]!;
      const b = line[i]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const long = b.at - a.at;
      const share = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / long ** 2));
      const offX = x - a.x - dx * share;
      const offZ = z - a.z - dz * share;
      const away = Math.hypot(offX, offZ);
      if (away < best.away) best = { at: a.at + long * share, away, aside: Math.sign(dx * offZ - dz * offX) * away, width: a.width + (b.width - a.width) * share, yaw: headingOf(dx, dz) };
    }
  }
  return best;
}

/** Hoever je op deze plek in de ronde bent, en of je op de baan zit. */
export function placeOn({ line, shortcut, length, grounds }: Pick<RaceTrack, 'line' | 'shortcut' | 'length' | 'grounds'>, x: number, z: number): TrackPlace {
  const main = nearestOn(line, x, z);
  const short = shortcut && nearestOn(shortcut.line, x, z);
  const roomOf = ({ width, away }: typeof main) => width / 2 - away;
  const isShortcut = short !== undefined && roomOf(short) > roomOf(main);
  const here = isShortcut ? short : main;
  const at = isShortcut ? shortcut!.from + (here.at / shortcut!.line.at(-1)!.at) * (shortcut!.to - shortcut!.from) : here.at % length;
  const room = roomOf(here);
  const area = grounds.find(({ minX, maxX, minZ, maxZ }) => x > minX && x < maxX && z > minZ && z < maxZ);
  return { at, share: at / length, aside: here.aside, room, isOn: room >= 0, isShortcut, yaw: here.yaw, ground: area?.ground ?? 'gewoon' };
}

export function buildTrack({ width, corners, grounds, shortcut: short, checkpoints, items }: TrackPlan): RaceTrack {
  const line = lineThrough(corners, width, true);
  const length = line.at(-1)!.at;
  const cut = short && lineThrough(short.corners, short.width, false);
  const shortcut = cut && { line: cut, from: nearestOn(line, cut[0]!.x, cut[0]!.z).at, to: nearestOn(line, cut.at(-1)!.x, cut.at(-1)!.z).at };
  return {
    length, line, grounds, ...(shortcut && { shortcut }),
    checkpoints: Array.from({ length: checkpoints }, (_, i) => (i * length) / checkpoints)
      .filter((at) => !shortcut || at < shortcut.from || at > shortcut.to).map((at) => spotAt(line, at)),
    slots: Array.from({ length: GRID.cars }, (_, i) => {
      const { x, z, yaw } = spotAt(line, length - GRID.first - Math.floor(i / 2) * GRID.row, (i % 2 ? 1 : -1) * GRID.aside);
      return { x, z, yaw };
    }),
    items: items.map((at) => [-1, 0, 1].map((side) => {
      const { x, z } = spotAt(line, at, side * spotAt(line, at).width * 0.3);
      return { x, z };
    })),
  };
}
