/** Waar de roep van het kindje in petryk.mp3 begint, en hoe lang hij duurt, in seconden. Er zitten twee keer roepen in. */
export const CALL_START = 0.31;
export const CALL_LENGTH = 4.75;
/** Stilte tussen twee keer afspelen. */
const CALL_PAUSE = 0.4;

/** Hoe hard er op elk moment geroepen wordt, elke 0,08 seconde. Nagemeten aan `petryk.mp3`, vanaf `CALL_START`. */
const SHOUT = '01687414972100000000000000000000000000000034158417415876410';
export const shoutAt = (since: number): number => {
  const at = since / 0.08;
  const read = (i: number) => Number(SHOUT[i] ?? 0) / 9;
  if (at < 0) return 0;
  const [now, next] = [read(Math.floor(at)), read(Math.floor(at) + 1)];
  return now + (next - now) * (at % 1);
};

/** Wanneer het fragment in een ronde begint als het kindje zoveel seconden wacht. Het klinkt nog een keer als het dan helemaal past. */
export function callsWithin(waiting: number): number[] {
  const starts: number[] = [];
  for (let at = 0; at + CALL_LENGTH <= waiting; at += CALL_LENGTH + CALL_PAUSE) starts.push(at);
  return starts;
}
