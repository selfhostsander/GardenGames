# Garden Games

Een online 3D-spel in de browser waarin je als geheim agent vermomd bent als duif. Het ontwerp staat in [PLAN.md](PLAN.md).

**Speel het op <https://selfhostsander.github.io/GardenGames/>.** Dat kan op een computer en op een telefoon. Hoe je bestuurt en samen speelt, staat in [MEESPELEN.md](MEESPELEN.md).

Daar staat altijd de nieuwste versie van `main`: na elke push bouwt GitHub het spel en zet het online. De tests draaien daar niet, dus doe voor een push zelf `npm test`. Hoe dat gaat, staat in [.github/workflows/online.yml](.github/workflows/online.yml).

## Zelf draaien

Je hebt [Node.js](https://nodejs.org) nodig, het liefst versie 24.

```
npm install
npm run dev
```

Open daarna het adres dat in de terminal verschijnt, meestal http://localhost:5173.

Door de schuurtjestuin lopen kan op http://localhost:5173/tuin.html, door de Valkentuin op http://localhost:5173/valkentuin.html, door de Tarwetuin op http://localhost:5173/tarwetuin.html, door de Zeiltuin op http://localhost:5173/zeiltuin.html en door de Racetuin op http://localhost:5173/racetuin.html. Alle dieren bekijken kan op http://localhost:5173/dieren.html. Met de knoppen onderaan hoor je ook hoe elk dier klinkt. De kippen uit de kooien staan op http://localhost:5173/kippen.html. Met `?kip=race&stuk=heen` erachter kies je welke kip je ziet en wat ze doet; de stukken staan in [src/preview/hens.ts](src/preview/hens.ts). Hun geluiden hoor je op http://localhost:5173/geluiden.html. De RC-auto's staan op http://localhost:5173/autos.html. Die pagina's zijn alleen voor het bouwen en zitten niet in de versie voor spelers.

Een nieuw item voor de RC-race zet je in `src/sim/raceItems.ts`; daar staat ook waar je vertelt wat het doet. De race leest de baan uit de map, dus elke tuin met een baan werkt.

Parkour leest zijn baan ook uit de map. Maak van een andere tuin een parkourtuin met `parkourMap` uit `src/maps/course.ts`; de baan van de Zeiltuin in `src/maps/parkourCourse.ts` is het voorbeeld. Welke tuin het spel gebruikt, kies je in `src/maps/rounds.ts`.

## Andere opdrachten

| Opdracht | Wat het doet |
|---|---|
| `npm test` | Draait de automatische tests |
| `npm run check` | Controleert de TypeScript-code |
| `npm run build` | Maakt een versie om online te zetten |
| `npm run foto` | Maakt foto's van vaste plekken in alle tuinen, om het beeld te vergelijken. Heeft Chrome nodig |
| `npm run kippen -- race:heen` | Maakt een strook beelden van een kip uit de kooien, om haar beweging te bekijken. Heeft Chrome nodig |

## Hoe het beeld werkt

Alles staat in [src/render](src/render). Een materiaal vraag je met `surface('baksteenRood')` uit [surface.ts](src/render/surface.ts); de namen staan in [surfaces](src/render/surfaces). Vormen uit [metric.ts](src/render/metric.ts) hebben al de goede maat voor zo'n materiaal. Wat stilstaat, voeg je aan het eind samen met `bakeGarden`, anders wordt het traag.

Binnen valt er geen licht door de muren. [rooms.ts](src/render/rooms.ts) rekent één keer uit hoeveel licht er in elke kamer komt; waar de ramen en lampen zitten staat in [houseRooms.ts](src/render/houseRooms.ts). De bouwdelen voor meubels staan in [interior.ts](src/render/interior.ts).

Met `npm run foto -- --meet tuin-start` maak je een foto en zie je hoe lang één beeld duurt. Zet er `--vraag "beeld=laag"` bij om te zien wat een telefoon krijgt, of `--maat 1728x1117 --dichtheid 2` voor elk beeldpunt van een MacBook Pro van 16 inch.

## Een voorwerp toevoegen

Zet het in [src/maps/gardenThings.ts](src/maps/gardenThings.ts) (of voor de keuken in [src/maps/houseThings.ts](src/maps/houseThings.ts)). De botsvorm komt uit die beschrijving, dus het is vanzelf solide. Hoe het eruitziet, teken je zelf: in [garden.ts](src/render/garden.ts), of voor in huis in [kitchen.ts](src/render/kitchen.ts) en [hideHouse.ts](src/render/hideHouse.ts).

```ts
const crate: Thing<GardenLook> = {
  name: 'krat',
  x: 2,
  z: 3.5,
  parts: [block('wood', [0.5, 0.4, 0.5], [0, 0, 0])], // breedte, hoogte, diepte en dan de plek
};
```

Zet `crate` daarna in de lijst `gardenThings`. Is het iets eenvoudigs, dan kun je het precies zo laten tekenen met `buildThing`, zoals de lantaarns in [garden.ts](src/render/garden.ts). Moet je ergens wél doorheen kunnen, geef dat stuk dan `loose` met een reden uit [src/maps/loose.ts](src/maps/loose.ts). Vergeet je een botsvorm bij iets dat je zelf tekent, dan zegt `npm test` welk voorwerp het is en waar het staat.
