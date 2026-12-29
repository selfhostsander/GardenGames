// Berekent de geluiden van de kooien en hun kippen naast het spel, zodat het beeld niet hapert.
import { recordHens } from './henTakes';
import type { HenRecording } from './henSounds';

onmessage = ({ data: { rate } }: MessageEvent<{ rate: number }>) => {
  recordHens(rate, Math.random, (sounds) => {
    const message: HenRecording = { sounds };
    postMessage(message, { transfer: Object.values(sounds).flat().map(({ buffer }) => buffer) });
  });
  // Alles is opgestuurd, dus de worker en zijn geheugen kunnen weg.
  close();
};
