import { loadSettings, type QualityChoice } from '../settings';
import { COMPUTER_SLOW, COMPUTER_STEPS, PHONE_SLOW, PHONE_STEPS, type Step } from './sharpness';

/** Hoe rijk het beeld is. Een telefoon krijgt `laag`, een computer met een eenvoudige videokaart `middel`, en de rest `hoog`. Zie `tierFor`. */
export type Tier = 'laag' | 'middel' | 'hoog';

export interface Quality {
  readonly tier: Tier;
  /** Beeldpunten langs de zijde van een oppervlak uit src/render/surfaces. */
  readonly texture: number;
  readonly shadow: number;
  /** Zoveel metingen neemt de rand van een schaduw. Meer is zachter. */
  readonly shadowTaps: number;
  /** Eerst naar een beeld met hoog contrast tekenen, met nabewerking zoals gloed en omgevingsschaduw. */
  readonly post: boolean;
  /** Deel van het gras, de blaadjes en andere kleine dingen dat er staat. */
  readonly detail: number;
  /** Van mooi naar snel, voor als het beeld hapert. Zie `Sharpness`. */
  readonly steps: readonly Step[];
  /** Zoveel seconden mag een beeld hoogstens duren voordat we het haperen noemen. */
  readonly slowFrame: number;
}

const TIERS: Record<Tier, Quality> = {
  laag: { tier: 'laag', texture: 512, shadow: 1536, shadowTaps: 5, post: false, detail: 0.35, steps: PHONE_STEPS, slowFrame: PHONE_SLOW },
  middel: { tier: 'middel', texture: 1024, shadow: 2048, shadowTaps: 10, post: true, detail: 0.65, steps: COMPUTER_STEPS.slice(1), slowFrame: COMPUTER_SLOW },
  hoog: { tier: 'hoog', texture: 1024, shadow: 4096, shadowTaps: 16, post: true, detail: 1, steps: COMPUTER_STEPS, slowFrame: COMPUTER_SLOW },
};

interface Card {
  name: string;
  /** Kan hij naar kommagetallen tekenen? Zonder dat is er geen nabewerking. */
  floats: boolean;
}
let card: Card | null = null;
/** Vraagt één keer welke videokaart het spel krijgt, met een tekening die daarna weer weggaat. */
export function videoCard(): Card {
  if (card) return card;
  // Een laptop met twee videokaarten geeft anders de zuinige, terwijl het spel de snelle krijgt.
  const gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' });
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  const floats = !gl || Boolean(gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float'));
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return (card = { name, floats });
}

/** Geen videokaart: dan tekent de processor alles. Of de videokaart van een telefoon, zoals in een Chromebook. */
const FEEBLE = /SwiftShader|llvmpipe|softpipe|Basic Render|\bMali\b|PowerVR|Adreno/i;
/**
 * Een videokaart die in de processor zit, of een heel kleine losse. Die redt de rijkste tuin niet. Een losse Arc heet
 * naar een letter met cijfers (A770, B580), een ingebouwde heet gewoon Arc of eindigt op een V of T.
 */
const MODEST = [
  /Intel(?!.*\bArc\b.*\b[AB]\d{2,3}M?\b)/i,
  /Radeon(\(TM\))?( RX)?( Vega (\d|1[01])| R\d| \d{3}M)? Graphics/i,
  /GeForce (MX ?\d|GT 1030|9[1-4]0M)/i,
  // Laptops met een processor van Snapdragon. De rest van Adreno zit in telefoons.
  /Adreno\D*(X\d|6[89]0)/i,
];

/** Wat past bij de videokaart met deze naam. Een kaart die we niet kennen, krijgt het rijkste beeld. */
export function tierFor(name: string): Tier {
  if (MODEST.some((cards) => cards.test(name))) return 'middel';
  return FEEBLE.test(name) ? 'laag' : 'hoog';
}

let automatic: Tier | null = null;

/** Wat het spel zelf bij dit apparaat vindt passen. */
export function automaticTier(): Tier {
  // In de tests is er geen scherm. Daar controleren we de rijkste tuin.
  if (typeof matchMedia === 'undefined' || typeof location === 'undefined') return 'hoog';
  return (automatic ??= matchMedia('(pointer: coarse)').matches ? 'laag' : tierFor(videoCard().name));
}

/** Wat je met deze keuze te zien krijgt. */
export const tierOf = (choice: QualityChoice): Tier => (choice === 'auto' ? automaticTier() : choice);

/** Vraagt deze keuze meer van het apparaat dan het spel zelf zou doen? */
export const isDaring = (choice: QualityChoice): boolean => TIERS[tierOf(choice)].detail > TIERS[automaticTier()].detail;

function choose(): Tier {
  const wanted = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('beeld');
  if (wanted !== null && Object.hasOwn(TIERS, wanted)) return wanted as Tier;
  return tierOf(loadSettings().settings.quality);
}

let chosen: Quality | null = null;

/**
 * Staat vast zolang de pagina open is, want de tuinen worden er één keer voor gebouwd. Wat in het adres staat, gaat voor
 * de instelling: uitproberen kan met `?beeld=laag`, `middel` of `hoog`.
 */
export const quality = (): Quality => (chosen ??= TIERS[choose()]);
