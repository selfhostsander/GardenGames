/** De vaste kleuren van het spel, voor borden en voerbakken. Voor de vlakken in beeld staan dezelfde kleuren boven in src/style.css. */
export const PALETTE = {
  parchment: '#f5efe6',
  espresso: '#2e2218',
  terracotta: '#c84b3c',
  mustard: '#d9a13b',
  purple: '#825b8c',
  pink: '#c46d7e',
  steel: '#4c7a96',
  sage: '#5a875e',
  orange: '#c97a3a',
  burgundy: '#7a2e3e',
  teal: '#2f7f7a',
  olive: '#7c7d33',
  navy: '#3d4b7c',
} as const;

/** Voor borden en vlakken samen. Zolang het lettertype nog laadt, of voor tekens die er niet in zitten, neemt de browser het volgende. */
export const FONT = 'Fredoka, "Trebuchet MS", "Segoe UI", Verdana, sans-serif';
