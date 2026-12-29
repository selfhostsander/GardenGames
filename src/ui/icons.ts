/** Kleine lijntekeningen van 24 bij 24. Ze staan nooit alleen: een knop heeft een naam en een teken staat uitgelegd in het menu. */
const LINES = {
  // De knoppen van Safari, zodat je ze herkent.
  lines: 'M3 6h18M3 12h18M3 18h12',
  share: 'M12 15V2M7 7l5-5 5 5M8 10H5v12h14V10h-3',
  down: 'M4 8l8 8 8-8',
  // Knoppen in beeld.
  menu: 'M4 6h16M4 12h16M4 18h16',
  jump: 'M12 16V3M6 9l6-6 6 6M5 21h14',
  emote: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M8 9v.01M16 9v.01M7.5 14c2 3.5 7 3.5 9 0',
  next: 'M4 12h14M12 5l7 7-7 7',
  // Tijdens een ronde en in de lijst.
  people: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M16 3.5a4 4 0 0 1 0 7M18.5 14.5A5 5 0 0 1 22 19v2',
  check: 'M4 13l5 5L20 6',
  cup: 'M7 4h10v5a5 5 0 0 1-10 0zM7 5H3v1a4 4 0 0 0 4 4M17 5h4v1a4 4 0 0 1-4 4M12 14v4M8 21h8',
  leaf: 'M5 20C3 10 9 3 21 3c0 12-6 18-14 16M4 22C7 15 11 11 15 9',
  child: 'M12 9a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M12 9v7M5 8l7 4 7-4M8 22l4-6 4 6',
  run: 'M14 5a2 2 0 1 0 0-.1M12 9l-4 2-1 3M12 9l3 3 4 0M12 9l-1 6 4 2 0 5M11 15l-2 4-5 0',
  tag: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8M12 12v.01',
  hidden: 'M4 21V10a8 8 0 0 1 16 0v11l-3-2-2.5 2L12 19l-2.5 2L7 19zM9 10v1M15 10v1',
  hand: 'M7 14V6.5a1.5 1.5 0 0 1 3 0V11M10 11V4.5a1.5 1.5 0 0 1 3 0V11M13 11V5.5a1.5 1.5 0 0 1 3 0V12M16 9.5a1.5 1.5 0 0 1 3 0V15a7 7 0 0 1-13 3.5L3.2 14a1.6 1.6 0 0 1 2.6-1.8L7 14',
  flag: 'M5 22V3M5 4h14l-3.5 4.5L19 13H5',
  eye: 'M2 12c5-8 15-8 20 0-5 8-15 8-20 0M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6',
  wait: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 7v5l3 2',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M3 12h18M12 3c4 5 4 13 0 18M12 3c-4 5-4 13 0 18',
  // In de race: de auto, het stuur, de items en een leeg vakje.
  car: 'M3 16v-4l3-1 2-5h8l2 5 3 1v4zM7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4M17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4',
  // Een smal gaspedaal, een breed rempedaal en een stuur.
  gas: 'M9 2h6a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2M10 6h4M10 10.5h4M10 15h4M12 19v3',
  brake: 'M4 5h16a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2M7 8.5v4M12 8.5v4M17 8.5v4M12 16v6',
  wheel: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M2.3 10.5l7.3.8M21.7 10.5l-7.3.8M12 14.5V22',
  box: 'M4 10l8-7 8 7M6 9v12h12V9M12 16.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5',
  accu: 'M6 6h12v15H6zM10 6V3h4v3M13.5 9L10 14h4l-3.5 4',
  pot: 'M5 21h14v-5H5zM7 16L9 3h6l2 13M10 10h4',
  laken: 'M4 2v20M4 4c5-3 11 3 16 0v11c-5 3-11-3-16 0',
  slak: 'M3 20h15a3 3 0 0 0 3-3v-4M18.5 12l-1-3M21 12l1-3M10 20a6 6 0 1 1 6-6M10 16.5a2.5 2.5 0 1 1 2.5-2.5',
  kabouter: 'M12 2L6.5 11h11zM8 11v2a4 4 0 0 0 8 0v-2M5 22c0-3.5 2-5 4-5.5M19 22c0-3.5-2-5-4-5.5M5 22h14',
  mol: 'M2 21c1.5-8 5-12 10-12s8.5 4 10 12zM9 14v.01M15 14v.01M11 17.5h2M4 6l2 2M20 6l-2 2M12 3v2.5',
  // Menu en instellingen.
  name: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1',
  sound: 'M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 5.5a9 9 0 0 1 0 13',
  turn: 'M20 12a8 8 0 1 1-3-6M20 2v5h-5',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
  shoulder: 'M8 4L3 9l5 5M3 9h18M16 10l5 5-5 5',
  picture: 'M3 4h18v16H3zM3 16l5-5 4 4 3-3 6 6M16 9h.01',
  gear: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6M8 20a3 3 0 1 0 0-6 3 3 0 0 0 0 6',
  full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  help: 'M8.5 9a3.5 3.5 0 1 1 5 3.2c-1 .5-1.5 1.2-1.5 2.3M12 18.5v.01',
  home: 'M3 12l9-8 9 8M6 10v10h12V10',
  stop: 'M5 5h14v14H5z',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
};
/** Een vogelkop met zijn snavel naar de grond, en twee kruimels. Dit teken is gevuld. */
const PECK = 'M22 22V10.5A7.5 7.5 0 0 0 7.6 7.6L1.5 15l7.7-.4c.9 2.4 2.6 3.4 2.8 7.4zM14 7.7a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2zM3.5 19a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM7.7 20a1 1 0 1 0 0 2 1 1 0 0 0 0-2z';

export type IconName = keyof typeof LINES | 'peck';

const SVG = 'http://www.w3.org/2000/svg';

export function icon(name: IconName, className = ''): SVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `icon ${name === 'peck' ? 'solid ' : ''}${className}`.trim());
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', name === 'peck' ? PECK : LINES[name]);
  svg.append(path);
  return svg;
}
