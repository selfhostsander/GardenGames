import { packPigeon, parseHostMessage, type PigeonEntry } from '../src/net/protocol';
import type { PigeonState } from '../src/sim/pigeon';

/** De plek van elk getal in een ingepakt dier. Wat hier niet bij staat, zit in het stukje aan het eind. */
const COUNTS = ['id', 'marks', 'pecks', 'life', 'attacks', 'emotes', 'emote'];
const DECIMALS = ['x', 'z', 'y', 'yaw', 'head', 'vx', 'vz', 'vy', 'peckLeft', 'slowLeft', 'emoteTime'];

/** Een bericht met één dier waar aan geknoeid is. Kommagetallen gaan maal tienduizend over de lijn, de rest gaat zoals het hier staat. */
export function tampered(state: PigeonState, change: Record<string, unknown>) {
  const packed: unknown[] = [...packPigeon(1, state)];
  const whole = (value: unknown) => (typeof value === 'number' ? Math.round(value * 1e4) : value);
  for (const [name, value] of Object.entries(change)) {
    const at = [...COUNTS, ...DECIMALS].indexOf(name);
    if (at >= 0) packed[at] = DECIMALS.includes(name) ? whole(value) : value;
    else packed[18] = { ...(packed[18] as object | undefined), [name]: name === 'wet' ? whole(value) : value };
  }
  return { type: 'positions', ack: 0, stamina: null, pigeons: [packed] };
}

/** Hoe een dier bij een gast aankomt, na de reis als tekst. */
export function received(state: PigeonState): PigeonEntry | null {
  const message = parseHostMessage(JSON.parse(JSON.stringify({ type: 'positions', ack: 0, stamina: null, pigeons: [packPigeon(1, state)] })));
  return message?.type === 'positions' ? message.pigeons[0]! : null;
}
