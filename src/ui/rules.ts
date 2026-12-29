import { ARROW_AFTER, FIGHTERS, FIGHT_TIME, HEARTS, REFILL_PACE, SAFE_TIME, START_SAFE_TIME } from '../sim/freeForAll';
import { HIDER_RUN_TIME, HIDE_TIME, OUTSIDE_TIME, PRACTICE_ANIMALS, SEEKER_RUN_TIME, SEEK_TIME } from '../sim/hide';
import { ANGRY_TIME } from '../sim/impostor';
import { COUNT_TIME, LIGHT_TIME, TRACK } from '../sim/light';
import { roundMaps } from '../maps/rounds';
import type { GameMode } from '../sim/modes';
import { PARKOUR_COUNT, PARKOUR_LAST, PARKOUR_TIME } from '../sim/parkour';
import { BACK_TIME, LAPS, LAST_CALL, RACE_CARS } from '../sim/race';
import { ACCU_TIME, LAKEN_TIME, POT_TIME } from '../sim/raceCar';
import { REFILL, RUN_TIME } from '../sim/stamina';
import { CARRY_RUN_TIME, CALL_TIME, CHILD_POINTS, POINTS_PER_SECOND, ROUND_TIME } from '../sim/petryk';
import { ROUND_ANIMALS } from '../sim/round';
import { HEAD_START, TAGGER_RUN_TIME, TAG_BACK_WAIT, TAG_TIME, TAG_WAIT } from '../sim/tag';

/** De uitleg van elke gamemode, voor het paneel bij de kooi. */
export const rules: Record<GameMode, readonly string[]> = {
  impostor: [
    `In een grote tuin lopen ${ROUND_ANIMALS} dieren. Sommige zijn spelers, de rest is AI.`,
    'In de schuur word je een willekeurig dier. Alleen jij weet welk.',
    'Doe de AI-dieren na: loop rond, pik en kijk om je heen. Stilstaan valt op.',
    'Pik vlak bij een dier om het aan te vallen. Een speler ligt er dan uit.',
    `Was het een AI-dier? Dan achtervolgt het je ${ANGRY_TIME} seconden, en een pik maakt je trager.`,
    `Rennen kan ${RUN_TIME} seconden achter elkaar; daarna moet je even op adem komen. Alleen jij ziet je balkje. AI-dieren worden net zo moe, maar een boos dier niet.`,
    'De laatste speler die overblijft, wint.',
    'Ben je alleen? Dan is het een oefenronde zonder einde. Stoppen doe je in het menu.',
  ],
  petryk: [
    'Midden in de tuin ligt een slablaadje. Loop eroverheen om het te pakken.',
    `Elke seconde dat je het vasthoudt, krijg je ${POINTS_PER_SECOND} punt. Je loopt dan wel iets trager.`,
    'Heeft een ander het? Pik vlak bij die speler om het blaadje af te pakken. Niemand gaat dood.',
    `Roept het kindje "Petryk, kapustochka!"? Ren er binnen ${CALL_TIME} seconden met het blaadje heen voor ${CHILD_POINTS} extra punten. Je houdt het blaadje, en het kindje loopt daarna naar een andere plek.`,
    `Rennen kan ${RUN_TIME} seconden achter elkaar; daarna moet je even op adem komen. Alleen jij ziet je balkje. Met het blaadje is het na ${CARRY_RUN_TIME} seconden leeg. Afpakken geeft je een half balkje terug.`,
    'Je bent het dier dat je zelf gekozen hebt. AI-dieren lopen alleen maar rond.',
    `Na ${ROUND_TIME / 60} minuten wint de speler met de meeste punten.`,
    'Ben je alleen? Dan is het een oefenronde.',
  ],
  ffa: [
    'Ieder voor zich. Je hebt één leven, en wie als laatste overblijft, wint.',
    `Je begint met ${HEARTS} harten. Elke treffer kost er een, en harten komen niet terug.`,
    'Pik vlak bij een ander om die te raken. Blijf niet staan: na een pik ben je zelf een makkelijk doel.',
    `Wie geraakt is, knippert en kan ${SAFE_TIME} seconde niet nog eens geraakt worden. De eerste ${START_SAFE_TIME} seconden is niemand te raken.`,
    `Je bent het dier dat je zelf gekozen hebt. AI-dieren vechten mee tot er ${FIGHTERS} vechters zijn. Bij hen staat AI voor de naam.`,
    `Rennen kan ${RUN_TIME} seconden achter elkaar, ook voor AI-dieren. Een leeg balkje is pas na ${REFILL.walking / REFILL_PACE} seconden lopen of ${REFILL.standing / REFILL_PACE} seconden stilstaan weer vol. Alleen jij ziet je balkje.`,
    `Na ${ARROW_AFTER / 60} minuut wijst een pijl naar je dichtstbijzijnde tegenstander. Verstoppen helpt dan niet meer.`,
    `Na ${FIGHT_TIME / 60} minuten wint wie de meeste harten heeft. Is dat gelijk, dan tellen de treffers.`,
    'Liggen alle spelers eruit, dan winnen de AI-dieren.',
    `Ben je alleen? Dan vecht je in een oefenronde tegen ${FIGHTERS - 1} AI-dieren.`,
  ],
  tag: [
    'Eén speler is de tikker. Wie dat eerst is, wordt geloot.',
    `De anderen krijgen ${HEAD_START} seconden voorsprong. De tikker staat dan stil.`,
    'Ben jij de tikker? Pik vlak bij een ander om die te tikken. Die is dan de nieuwe tikker.',
    `Een nieuwe tikker kan ${TAG_WAIT} seconden niemand tikken, en ${TAG_BACK_WAIT} seconden lang niet degene die hem tikte.`,
    'De tikker herken je aan het rode label boven zijn kop.',
    `Rennen kan de tikker ${TAGGER_RUN_TIME} seconden achter elkaar en de rest ${RUN_TIME}; daarna moet je even op adem komen. Wie getikt wordt, begint met een vol balkje. Alleen jij ziet je balkje.`,
    `Na ${TAG_TIME / 60} minuten wint wie het kortst tikker was. Is dat gelijk, dan is het gelijkspel.`,
    'Je bent het dier dat je zelf gekozen hebt. Er doen geen AI-dieren mee.',
    'Je hebt minstens 2 spelers nodig, dus alleen oefenen kan niet.',
  ],
  light: [
    `Ren ${TRACK} meter naar het meisje aan de overkant. Na ${COUNT_TIME} seconden aftellen zakt het hek.`,
    'Groen licht: ze kijkt naar de boom en neuriet. Nu mag je rennen.',
    'Rood licht: ze draait zich om en haar ogen lichten op. Sta meteen stil!',
    'Beweeg je dan nog, dan ben je af. Lopen, springen, pikken en een emote tellen allemaal. Rondkijken mag.',
    'Niemand weet hoelang het licht groen of rood blijft.',
    'Wie als eerste over de streep is, wint. Over de streep ben je veilig, ook bij rood.',
    `Rennen kan ${RUN_TIME} seconden achter elkaar; daarna moet je even op adem komen. Bij rood licht vult je balkje niet. Alleen jij ziet je balkje.`,
    `Wie na ${LIGHT_TIME / 60} minuten nog op de baan is, is af.`,
    `Je bent het dier dat je zelf gekozen hebt. AI-dieren rennen mee tot er ${ROUND_ANIMALS} dieren zijn. Ben je alleen? Dan is het een oefenronde.`,
  ],
  race: [
    `Rijd met je RC-auto ${LAPS} rondes door de tuin. Wie als eerste over de finish is, wint. De rest heeft daarna nog ${LAST_CALL} seconden.`,
    'Je zit er als je eigen dier in. In het startvak kies je een andere auto. Ze rijden allemaal even goed.',
    'Met W geef je gas, met S rem je en rijd je achteruit, en met A en D stuur je.',
    'Op een telefoon staan er pedalen: gas onder je rechterduim, en remmen en achteruit onder je linker. Sturen doe je door je telefoon te kantelen, als een stuur. Tik op het stuurtje om het recht te zetten.',
    'Op gras rijd je veel langzamer, en door het zand iets langzamer. Tussen de bomen door kun je een stuk afsnijden.',
    `Sta je vast of rijd je verkeerd? Druk op Spatie of op de knop Terug, dan sta je weer op de baan. Na ${BACK_TIME} seconden gaat het vanzelf.`,
    'Rijd door een nestkastje voor een item, en gebruik het met E, een klik of de itemknop. Een losse accu op de baan werkt meteen.',
    `Volle accu: ${ACCU_TIME} seconden heel snel. Wapperlaken: ${LAKEN_TIME} seconden wind in de rug. Bloempot: vangt ${POT_TIME} seconden lang één treffer op.`,
    'Slakkenspoor en Boze kabouter leg je achter je neer. Mollengang stuurt een mol vooruit over de baan.',
    'Wie geraakt is, knippert en is even niet te raken. Je item houd je altijd.',
    `AI-dieren rijden mee tot er ${RACE_CARS} auto's zijn. Ben je alleen? Dan is het een oefenronde.`,
  ],
  parkour: [
    `Spring over de spullen in de tuin naar de speeltoren. Na ${PARKOUR_COUNT} seconden aftellen zakt het hek.`,
    `Onderweg staan ${roundMaps.parkour.course.checkpoints.length} rode vlaggen: de controlepunten. Die moet je allemaal hebben, op volgorde.`,
    'Val je op de grond, dan sta je zo weer op je laatste controlepunt. Een tuinstoel, de tafel en het schaduwdoek tellen ook als grond.',
    'Witte pijlen wijzen de veilige weg. Een gele pijl is een verre sprong: daar moet je voor rennen.',
    'Rennen en springen kosten kracht. Sta even stil, dan vult je balkje weer bij.',
    'Spelers botsen niet met elkaar, en pikken doet hier niets.',
    `Wie als eerste op de speeltoren staat, wint. De rest heeft dan nog ${PARKOUR_LAST} seconden. Na ${PARKOUR_TIME / 60} minuten stopt de ronde altijd.`,
    'Daarna telt wie de meeste controlepunten heeft. Is dat gelijk, dan wie daar het eerst was.',
    'Je bent het dier dat je zelf gekozen hebt. Ben je alleen? Dan speel je tegen je eigen beste tijd.',
  ],
  hide: [
    'Iedereen begint op het kleed. Eén speler is de zoeker. Wie dat is, wisselt elke ronde.',
    `De anderen rennen het huis in en verstoppen zich. Daar hebben ze ${HIDE_TIME} seconden voor. De zoeker ziet dan niets.`,
    'De binnendeur is open: er is een hal, een woonkamer, een slaapkamer en een badkamer. Kruip onder, achter, in of boven op iets.',
    'Ben je te laat binnen? Dan kom je op een willekeurige vrije verstopplek terecht.',
    `Daarna heeft de zoeker ${SEEK_TIME / 60} minuten. Pik vlak bij een dier om het te vinden. Door een muur heen lukt dat niet.`,
    `Verstoppers mogen van plek wisselen, maar blijven binnen. Wie langer dan ${OUTSIDE_TIME} seconden buiten is, ligt eruit.`,
    `Rennen kan de zoeker ${SEEKER_RUN_TIME} seconden achter elkaar en een verstopper ${HIDER_RUN_TIME}; daarna moet je even op adem komen. Alleen jij ziet je balkje.`,
    'Is iedereen gevonden, dan wint de zoeker. Zit er na de tijd nog iemand verstopt, dan winnen de overgebleven verstoppers.',
    `Ben je alleen? Dan zoek jij in een oefenronde ${PRACTICE_ANIMALS} AI-dieren.`,
  ],
};
