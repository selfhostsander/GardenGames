import type { JoinProblem } from '../net/guestRoom';
import { CODE_LENGTH } from '../net/code';
import type { Trip } from '../net/travel';

/** Wat de speler ziet als meedoen niet lukt of als een tuin wegvalt. */
export const problems: Record<JoinProblem, string> = {
  'bad-code': `Dat is geen kamercode. Een code heeft ${CODE_LENGTH} letters en cijfers, zonder 0, O, 1, I of L.`,
  'own-code': 'Dat is de code van je eigen tuin. Vul de code van een vriend in.',
  'not-found': 'Er is geen tuin met deze code. Controleer de code en vraag of je vriend het spel open heeft.',
  offline: 'Geen verbinding met de PeerJS-server. Controleer je internet en probeer het zo opnieuw.',
  failed: 'De tuin bestaat, maar verbinden lukt niet. Probeer het opnieuw of gebruik een ander netwerk.',
  lost: 'De verbinding met de host is weggevallen. Je bent terug in je eigen tuin.',
  version: 'Jullie hebben een andere versie van het spel. Ververs allebei de pagina voor de nieuwste.',
  full: 'Deze tuin is vol.',
  'host-away': 'Deze speler is op bezoek in een andere tuin. Vraag de code van die tuin.',
  'host-gone': 'De host is weg. Je bent terug in je eigen tuin.',
  'host-stopped': 'De host heeft zijn tuin gesloten. Je bent terug in je eigen tuin.',
  removed: 'De host heeft je uit de tuin gezet.',
  'not-open': 'Deze tuin staat niet meer open. Kies een andere.',
  replaced: 'Je bent opnieuw binnengekomen in deze tuin.',
};

export const BAD_INVITE = 'Deze uitnodiging klopt niet. Vraag je vriend om een nieuwe link.';

/** Waarom je niet aankwam. Je staat dan al in je eigen tuin. */
export function tripProblem(problem: JoinProblem, { kind, host }: Trip): string {
  if (problem === 'own-code') return 'Dit is de link naar je eigen tuin. Stuur hem naar een vriend.';
  if (problem === 'offline') return `${problems.offline} Je bent in je eigen tuin.`;
  if (problem === 'not-found' && kind === 'invite') return 'De tuin van deze uitnodiging is nu niet open. Vraag of je vriend het spel open heeft. Je bent in je eigen tuin.';
  if (kind !== 'invite' && ['not-found', 'failed', 'lost', 'host-gone'].includes(problem)) return `${host ?? 'De host'} is niet teruggekomen. Je bent in je eigen tuin.`;
  return problems[problem];
}

/** "jij, Sander en Thomas" */
export const together = (names: readonly string[]) => `${names.slice(0, -1).join(', ')} en ${names.at(-1)}`;

export const SEARCHING = { title: 'Op zoek naar een open tuin…', note: 'Je vliegt er zo vanzelf heen.' };

/** Wat er in beeld staat zolang je onderweg bent. */
export function tripText({ kind, host }: Trip): { title: string; note: string } {
  if (kind === 'invite') return { title: `Op weg naar ${host ? `de tuin van ${host}` : 'de tuin van je vriend'}…`, note: 'Je vliegt er zo vanzelf heen.' };
  if (kind === 'return') return { title: `Terug naar de tuin van ${host ?? 'je vriend'}…`, note: 'Je vliegt er zo vanzelf heen.' };
  return { title: 'De host is even weg', note: `Is ${host ?? 'de host'} terug, dan vlieg je er vanzelf weer heen.` };
}

/** Op een telefoon: hoe een melding korter kan. Leeg betekent dat je het al ergens anders in beeld ziet. */
const SHORTER: readonly (readonly [RegExp, string])[] = [
  [/^Au! Je hebt nog .*/, ''],
  [/^Tip: draai je telefoon.*/, 'Draai je telefoon'],
  [/^Gamemode: (.+)\. Iedereen moet .*/, '$1 gekozen'],
  [/^(Kort|Lang) toernooi met .*/, '$1 toernooi gekozen'],
  [/^(?:Oefenronde: jij|Jij) bestuurt nu je dier\. (.+)/, '$1'],
  [/^(.+) landt in de tuin$/, '$1 is er'],
  [/^(.+) is weggevlogen$/, '$1 is weg'],
  [/^(.+) kijkt mee en speelt .*/, '$1 kijkt mee'],
  [/^(.+) kijkt mee\. Stop je oefenronde .*/, '$1 is er: stop je oefenronde'],
  [/^(?:Een toernooi|Tikkertje) speel je met minstens .*/, 'Je hebt 2 spelers nodig'],
  [/^Je ligt eruit\. .*/, 'Je ligt eruit'],
  // Petryk
  [/^Jij hebt het slablaadje! .*/, 'Houd het vast!'],
  [/^(.+) pikte het slablaadje van je af!$/, '$1 heeft je blaadje!'],
  [/^(\d+) extra punten! .*/, '+$1 punten!'],
  [/^(.+) krijgt (\d+) punten\. Het kindje verhuist\.$/, '$1 krijgt $2 punten'],
  // Red light, green light
  [/^Je bewoog bij rood\. .*/, 'Je bent af'],
  [/^Je bent (\d+)e over de finish! .*/, 'Je bent $1e!'],
  // Parkour
  [/^Je bent (\d+)e op de speeltoren! .*/, 'Je bent $1e!'],
  [/^Je bent er! .*/, 'Je bent er!'],
  [/^(.+) is als eerste binnen\. .*/, '$1 is 1e'],
  // De race
  [/^Je bent (\d+)e! .*/, 'Je bent $1e!'],
  [/^Gas geven! .*/, 'Gas geven!'],
  [/^Hier kun je niets neerleggen: .*/, 'Leg het iets verderop'],
  // Hide & seek
  [/^(.+) is de zoeker\. Ren het huis in .*/, '$1 zoekt: verstop je!'],
  [/^Zoeken maar! .*/, 'Zoeken maar!'],
  [/^Je was nog buiten\. .*/, 'Je bent op een plek gezet'],
  [/^.+ komt eraan\. Blijf stil zitten!$/, 'Blijf stil zitten!'],
  [/^Je bent gevonden\. .*/, 'Je bent gevonden'],
  [/^(.+ (?:is|zijn) gevonden)\..*/, '$1'],
  [/^Gevonden! .*/, 'Gevonden!'],
  // Free for All en Tikkertje
  [/^Verstoppen helpt niet meer: .*/, 'Volg de pijl!'],
  [/^Je hebt .+ getikt\. Ren weg!$/, 'Raak! Ren weg!'],
  [/^Sta even stil voor een emote\.$/, 'Sta even stil'],
  // Samen spelen
  [/^Je bent onderweg naar .*/, 'Je bent nog onderweg'],
  [/^Je bent nog alleen, dus het toernooi .*/, 'Het toernooi is gestopt'],
  [/^Je hebt een nieuwe kamercode\. .*/, 'Nieuwe kamercode'],
  [/^Je tuin is weer dicht\. .*/, 'Je tuin is weer dicht'],
];

/** Een melding in hooguit een paar woorden. Wat hier niet staat, blijft zoals het is. */
export function shortMessage(text: string): string {
  const found = SHORTER.find(([pattern]) => pattern.test(text));
  return found ? text.replace(found[0], found[1]) : text;
}

/** Zo lang blijft een korte melding staan. Een lange zin kost meer tijd om te lezen. */
export const readingTime = (text: string) => Math.max(2500, text.length * 70);
