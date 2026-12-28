import { placeOn, spotAt, type RaceTrack, type TrackSpot } from '../maps/track';

/** Alles wat een race van de baan moet weten. Elke tuin met een baan werkt, want hier staat geen enkele plek vast. */

/** Zoveel rijen nestkastjes staan er per ronde. */
const ROWS = 3;
/** Zo ver blijft iets wat je neerlegt van de start en van de nestkastjes. */
export const DROP_ROOM = 5;
/** Een doorgang is zoveel meter breder dan de baan, aan elke kant. */
const GATE_ROOM = 1.2;
/** Zo ver vóór je laatste controlepunt ben je verdwaald: je sneed een groot stuk af of rijdt de verkeerde kant op. */
const TOO_FAR_BACK = 12;
/** Losse accu's per ronde. */
const ACCUS = 4;

export interface Pickup { x: number; z: number; at: number; isAccu: boolean }

const between = (from: number, to: number, length: number) => (((to - from) % length) + length) % length;
/** Hoe ver twee plekken op de baan uit elkaar liggen, de kortste kant op. */
const apart = (a: number, b: number, length: number) => Math.min(between(a, b, length), between(b, a, length));

/** De drie rijen die het best verdeeld zijn over de ronde. */
export function chooseRows(rows: readonly number[], length: number, count = ROWS): number[] {
  let best: number[] = [];
  let widest = -1;
  const pick = (from: number, chosen: number[]) => {
    if (chosen.length === count) {
      const gap = Math.min(...chosen.map((at, i) => between(at, chosen[(i + 1) % count]!, length) || length));
      if (gap > widest) [best, widest] = [chosen, gap];
      return;
    }
    for (let i = from; i < rows.length; i++) pick(i + 1, [...chosen, rows[i]!]);
  };
  pick(0, []);
  return best;
}

const pickups = new WeakMap<RaceTrack, readonly Pickup[]>();
/** Eerst de nestkastjes, rij voor rij, en dan de losse accu's. Het nummer in deze lijst is overal hetzelfde. */
export function pickupsOf(track: RaceTrack): readonly Pickup[] {
  let list = pickups.get(track);
  if (!list) {
    const { length, line } = track;
    const rows = track.items.map((row) => ({ row, at: placeOn(track, row[1]!.x, row[1]!.z).at })).sort((a, b) => a.at - b.at);
    const chosen = chooseRows(rows.map(({ at }) => at), length);
    const boxes = rows.filter(({ at }) => chosen.includes(at)).flatMap(({ row, at }) => row.map(({ x, z }): Pickup => ({ x, z, at, isAccu: false })));
    const accus = Array.from({ length: ACCUS }, (_, i): Pickup => {
      const wanted = ((i + 0.5) * length) / ACCUS;
      // De dichtstbijzijnde plek met genoeg ruimte tot de kastjes en de finish.
      let at = wanted;
      for (let step = 0; step < length; step++) {
        at = between(0, wanted + (step % 2 ? 1 : -1) * Math.ceil(step / 2), length);
        if (apart(at, 0, length) > 9 && chosen.every((row) => apart(at, row, length) > 7)) break;
      }
      // De snelste lijn zit in de binnenbocht, dus de accu ligt aan de andere kant.
      const here = spotAt(line, at);
      const bend = Math.sin(spotAt(line, Math.min(length, at + 5)).yaw - here.yaw);
      const { x, z } = spotAt(line, at, (Math.abs(bend) < 0.05 ? (i % 2 ? 1 : -1) : Math.sign(bend)) * here.width * 0.3);
      return { x, z, at, isAccu: true };
    });
    list = [...boxes, ...accus];
    pickups.set(track, list);
  }
  return list;
}

/** Of je hier iets mag neerleggen: niet vlak bij de start of een nestkastje. */
export function mayDrop(track: RaceTrack, x: number, z: number): boolean {
  const { x: startX, z: startZ } = track.checkpoints[0]!;
  return Math.hypot(x - startX, z - startZ) >= DROP_ROOM && pickupsOf(track).every((box) => box.isAccu || Math.hypot(x - box.x, z - box.z) >= DROP_ROOM);
}

/** Of je met deze stap in de rijrichting door de doorgang van een controlepunt ging. */
export function passes({ x, z, yaw, width }: TrackSpot & { width: number }, from: { x: number; z: number }, to: { x: number; z: number }): boolean {
  const ahead = (spot: { x: number; z: number }) => -Math.sin(yaw) * (spot.x - x) - Math.cos(yaw) * (spot.z - z);
  const [before, after] = [ahead(from), ahead(to)];
  if (before >= 0 || after < 0) return false;
  const share = before / (before - after);
  const side = Math.cos(yaw) * (from.x + (to.x - from.x) * share - x) - Math.sin(yaw) * (from.z + (to.z - from.z) * share - z);
  return Math.abs(side) <= width / 2 + GATE_ROOM;
}

/** Hoever iemand is: `passed` telt alle controlepunten, met de finish aan het begin als eerste. */
export interface Progress { passed: number }

export const lapOf = ({ passed }: Progress, track: RaceTrack): number => Math.ceil(passed / track.checkpoints.length);
export const nextGate = ({ passed }: Progress, track: RaceTrack) => track.checkpoints[passed % track.checkpoints.length]!;

/** Meters vanaf de eerste keer over de finish. Wie een stuk afsnijdt, komt niet verder dan het controlepunt dat hij mist. */
export function distanceOf(progress: Progress, track: RaceTrack, at: number): { metres: number; isPast: boolean } {
  const { length, checkpoints } = track;
  const { passed } = progress;
  if (passed === 0) return { metres: at > length / 2 ? at - length : 0, isPast: at > 6 && at < length / 2 };
  const last = checkpoints[(passed - 1) % checkpoints.length]!;
  const gap = between(last.at, nextGate(progress, track).at, length) || length;
  const done = between(last.at, at, length);
  const isBehind = done > (gap + length) / 2;
  return { metres: (lapOf(progress, track) - 1) * length + last.at + (isBehind ? 0 : Math.min(done, gap)), isPast: isBehind ? length - done > TOO_FAR_BACK : done > gap + 4 };
}

/** Een weg over de baan, voor een mol of een AI-rijder: op de gewone baan, of op de korte weg en daarna de gewone baan. */
export interface Route { short: boolean; from: number }

export function routeFrom(track: RaceTrack, x: number, z: number): Route & { aside: number } {
  const { at, isShortcut, aside } = placeOn(track, x, z);
  const { shortcut } = track;
  if (!isShortcut || !shortcut) return { short: false, from: at, aside };
  return { short: true, from: ((at - shortcut.from) / (shortcut.to - shortcut.from)) * shortcut.line.at(-1)!.at, aside };
}

export function alongRoute(track: RaceTrack, { short, from }: Route, metres: number, aside = 0) {
  const at = from + metres;
  const { shortcut, line, length } = track;
  if (short && shortcut) {
    const long = shortcut.line.at(-1)!.at;
    return at <= long ? spotAt(shortcut.line, at, aside) : spotAt(line, between(0, shortcut.to + at - long, length), aside);
  }
  return spotAt(line, between(0, at, length), aside);
}
